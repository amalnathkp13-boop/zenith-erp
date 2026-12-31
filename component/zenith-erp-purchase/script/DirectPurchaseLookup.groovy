import org.moqui.entity.EntityCondition as EC
import java.time.LocalDate

// Read-only lookups for Direct Purchase. Every query is limited to the selected company.
def call = { String name, Map args=[:] -> ec.service.sync().name(name).parameters(args).call() }
def org = call('zenith.purchase.OperationsServices.get#PurchaseOrganization').organizationPartyId
def params = ec.web.requestParameters, cf = ec.entity.conditionFactory
if (!org) { ec.web.sendJsonResponse(lookupMode=='bill' ? [:] : []); return }

if (lookupMode=='bill') {
    def day
    try { day = LocalDate.parse((params.invoiceDate ?: '').toString()) } catch(Exception ignored) { ec.web.sendJsonResponse([:]); return }
    def found = call('zenith.purchase.DirectPurchaseServices.find#DirectPurchaseBill', [organizationPartyId:org, vendorPartyId:params.vendorPartyId,
            vendorInvoiceNumber:params.vendorInvoiceNumber, invoiceDate:java.sql.Date.valueOf(day)])
    ec.message.clearErrors()
    ec.web.sendJsonResponse([directPurchaseId:found?.directPurchaseId]); return
}

def term = (params.term ?: '').toString().trim().replaceAll(/\s+/,' ').take(100)
if (!term) { ec.web.sendJsonResponse([]); return }
def like = { String word -> '%'+word.replace('\\','\\\\').replace('%','\\%').replace('_','\\_')+'%' }
// Every typed word must appear in one of the fields, so "ravi kumar" finds first name + last name.
def matches = { List fields -> cf.makeCondition(term.split(' ').toList().take(6).collect { word ->
    cf.makeCondition(fields.collect { cf.makeCondition(it,EC.LIKE,like(word)).ignoreCase() }, EC.OR) }, EC.AND) }

if (lookupMode=='vendors') {
    def vendors = ec.entity.find('mantle.party.PartyDetailAndRole').condition('ownerPartyId',org).condition('roleTypeId','in',['Vendor','Supplier'])
        .condition(cf.makeCondition([cf.makeCondition('disabled',EC.EQUALS,null),cf.makeCondition('disabled',EC.NOT_EQUAL,'Y')],EC.OR))
        .condition(matches(['organizationName','firstName','lastName','pseudoId','partyId']))
        .orderBy('organizationName,firstName,lastName,partyId').limit(50).list().toList().unique { it.partyId }.take(25)
    def ids = vendors*.partyId, links = ids ? ec.entity.find('mantle.party.contact.PartyContactMech').condition('partyId','in',ids)
        .condition('contactMechPurposeId','in',['PostalPrimary','PhonePrimary']).conditionDate('fromDate','thruDate',ec.user.nowTimestamp).orderBy('-fromDate').list() : []
    def mechIds = links*.contactMechId.unique()
    def towns = mechIds ? ec.entity.find('mantle.party.contact.PostalAddress').condition('contactMechId','in',mechIds).list().collectEntries { [(it.contactMechId):it.city] } : [:]
    def phones = mechIds ? ec.entity.find('mantle.party.contact.TelecomNumber').condition('contactMechId','in',mechIds).list().collectEntries { [(it.contactMechId):it.contactNumber] } : [:]
    def rows = vendors.collect { v ->
        def mine = links.findAll { it.partyId==v.partyId }
        def last = ec.entity.find('zenith.erp.purchase.DirectPurchase').condition('organizationPartyId',org).condition('vendorPartyId',v.partyId)
            .orderBy('-receivedDate,-directPurchaseId').limit(1).list()[0]
        [value:v.partyId, name:v.organizationName ?: [v.firstName,v.lastName].findAll().join(' ') ?: 'Vendor '+(v.pseudoId ?: v.partyId), number:v.pseudoId ?: v.partyId,
         detail:mine.collect { towns[it.contactMechId] }.find { it } ?: mine.collect { phones[it.contactMechId] }.find { it } ?: '',
         lastGst:last?.pricesIncludeGst ?: '', lastDate:last ? ec.l10n.format(last.deliveryDate ?: last.receivedDate,'dd MMM yyyy') : '']
    }
    // The vendor number is shown only when the town or phone cannot tell two same-named vendors apart.
    rows.groupBy { it.name.toLowerCase() }.values().findAll { it.size()>1 }.each { twins ->
        def details = twins.countBy { it.detail.toLowerCase() }
        twins.findAll { !it.detail || details[it.detail.toLowerCase()]>1 }.each { it.detail = [it.detail,'Vendor '+it.number].findAll().join(', ') }
    }
    ec.web.sendJsonResponse(rows.collect { it.subMap(['value','name','detail','lastGst','lastDate']) }); return
}

// Products: name, item code or barcode. An exact barcode or item code comes first so a scan can add it directly.
def codeFind = { cond -> def f = ec.entity.find('mantle.product.ProductIdentification')
    f.makeEntityDynamicView().addMemberEntity('I','mantle.product.ProductIdentification',null,null,null)
        .addMemberEntity('P','mantle.product.Product','I',false,[productId:'productId'])
        .addAlias('I','productId').addAlias('I','idValue').addAlias('P','ownerPartyId')
    f.condition('ownerPartyId',org).condition(cond).selectField('productId').distinct(true).limit(200).list()*.productId }
def voice = lookupMode == 'voiceProducts'
def voiceMatches = []
if (voice) {
    call('zenith.purchase.OperationsServices.assert#PurchaseWrite')
    if (ec.message.hasError() || !ec.resource.script('component://zenith-erp-base/script/GetVoiceBillingPolicy.groovy', null,
            [voiceOrganizationPartyId:org]).enabled) {
        ec.message.clearErrors()
        ec.web.response.setStatus(403)
        ec.web.sendJsonResponse([])
        return
    }
    voiceMatches = ec.resource.script('component://zenith-erp-base/script/SearchVoiceProducts.groovy', null,
        [voiceProductOrganization:org, voiceProductTerm:term, voicePurchaseProducts:true])
}
def scanned = codeFind(cf.makeCondition('idValue',EC.EQUALS,term)) as Set
def coded = (scanned + codeFind(cf.makeCondition('idValue',EC.LIKE,like(term)).ignoreCase())) as Set
def fieldMatch = matches(['productName','pseudoId','productId'])
def eligible = { cond, int max -> ec.entity.find('mantle.product.Product').condition('ownerPartyId',org).condition('productTypeEnumId','PtAsset').condition('inventoryTracked','Y')
    .condition(cf.makeCondition([cf.makeCondition('enableSerialTracking',EC.EQUALS,null),cf.makeCondition('enableSerialTracking',EC.NOT_EQUAL,'Y')],EC.OR))
    .condition(cond).orderBy('productName,productId').limit(max).list().toList() }
def first = eligible(cf.makeCondition([cf.makeCondition('pseudoId',EC.EQUALS,term).ignoreCase()] + (scanned ? [cf.makeCondition('productId',EC.IN,scanned)] : []),EC.OR), 25)
def typedMatches = eligible(coded ? cf.makeCondition([fieldMatch,cf.makeCondition('productId',EC.IN,coded)],EC.OR) : fieldMatch, 25)
def voiceOrder = voiceMatches*.productId
def eligibleVoice = voiceOrder ? eligible(cf.makeCondition('productId',EC.IN,voiceOrder), 12)
    .sort { voiceOrder.indexOf(it.productId) } : []
def products = (first + eligibleVoice + typedMatches).unique { it.productId }.take(25)
def scores = voiceMatches.collectEntries { [(it.productId):it.voiceScore] }
def ids = products*.productId, onHand = [:]
if (ids) {
    def stock = ec.entity.find('mantle.product.asset.Asset')
    stock.makeEntityDynamicView().addMemberEntity('A','mantle.product.asset.Asset',null,null,null).addAlias('A','productId').addAlias('A','ownerPartyId')
        .addAlias('A','assetTypeEnumId').addAlias('A','onHand','quantityOnHandTotal','sum')
    onHand = stock.condition('ownerPartyId',org).condition('assetTypeEnumId','AstTpInventory').condition('productId','in',ids)
        .selectFields(['productId','onHand']).list().collectEntries { [(it.productId):it.onHand] }
}
def rates = products ? call('zenith.purchase.DirectPurchaseServices.get#ProductGstRates',[products:products]).rates : [:]
ec.web.sendJsonResponse(products.collect { p ->
    def lastFind = ec.entity.find('zenith.erp.purchase.DirectPurchaseItem')
    def lastView = lastFind.makeEntityDynamicView().addMemberEntity('I','zenith.erp.purchase.DirectPurchaseItem',null,null,null)
        .addMemberEntity('D','zenith.erp.purchase.DirectPurchase','I',false,[directPurchaseId:'directPurchaseId'])
        .addAlias('D','organizationPartyId').addAlias('D','pricesIncludeGst')
    ['productId','directPurchaseId','itemSeqId','enteredPrice','unitPrice','unitCost','gstRate'].each { lastView.addAlias('I',it) }
    def last = lastFind.condition('organizationPartyId',org).condition('productId',p.productId).orderBy('-directPurchaseId,-itemSeqId').limit(1).list()[0]
    // Show the prior typed unit price before allocated charges. Mode A stores it after adding GST.
    def lastPrice = last?.enteredPrice != null ? last.enteredPrice : (last?.unitPrice != null ? last.unitPrice : last?.unitCost)
    def gstLabel = ''
    if (last?.gstRate != null && lastPrice != null) {
        if (last.pricesIncludeGst == 'A') {
            lastPrice = lastPrice.multiply(100G).divide(100G + last.gstRate, 6, java.math.RoundingMode.HALF_UP)
        } else if (last.pricesIncludeGst == 'Y' && last.enteredPrice == null) {
            lastPrice = lastPrice * (100G + last.gstRate) / 100G
        }
        gstLabel = last.pricesIncludeGst in ['A','N'] ? ' + GST' : (last.pricesIncludeGst == 'Y' ? ' with GST' : '')
    }
    [value:p.productId, name:p.productName ?: p.productId, code:p.pseudoId ?: p.productId, batchRequired:p.enableBatchTracking=='Y',
     scan:scanned.contains(p.productId), exact:scanned.contains(p.productId) || term.equalsIgnoreCase(p.pseudoId),
     gstRate:rates[p.productId], hsn:p.hsnCode ?: '',
     lastPrice:lastPrice != null ? ec.l10n.format(lastPrice,'#,##0.00') + gstLabel : '',
     stock:ec.l10n.format(onHand[p.productId] ?: 0G,'#,##0.######')] +
        (voice ? [unitId:p.amountUomId ?: 'OTH_ea', printName:p.printName, voiceScore:scores[p.productId]] : [:])
})
