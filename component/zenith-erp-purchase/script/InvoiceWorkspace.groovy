import groovy.json.JsonSlurper
import org.moqui.entity.EntityCondition as EC
import java.sql.Timestamp
import java.time.LocalDate

// A UI adapter only: canonical Purchase services own GST, totals, status changes and payment promises.
result=[:]
def call={ String name, Map args=[:] -> ec.service.sync().name(name).parameters(args).call() }
def org=call('zenith.purchase.OperationsServices.get#PurchaseOrganization').organizationPartyId
if(!org){ec.message.addError('Select an authorized buying organization first.');return}
def writeAccess=call('zenith.base.SecurityServices.check#ModuleWriteAccess',[moduleId:'purchase']).canWrite == true
def parse={ String raw ->
    if(!raw) return [:]
    if(raw.length()>350000) throw new IllegalArgumentException('The invoice request is too large.')
    def value=new JsonSlurper().parseText(raw)
    if(!(value instanceof Map)) throw new IllegalArgumentException('Use a valid invoice request.')
    value
}
def data
try {data=parse(workspaceWrite ? payloadJson : queryJson)}
catch(Exception ignored){ec.message.addError('The invoice request is invalid or too large.');return}
def text={ Object v, int max -> (v ?: '').toString().trim().take(max) }
def partyName={ p -> p?.organizationName ?: [p?.firstName,p?.lastName].findAll{it}.join(' ') ?: p?.partyId ?: 'Supplier' }
def supplierDetails={ id ->
    def p=ec.entity.find('mantle.party.PartyDetail').condition('partyId',id).condition('ownerPartyId',org).one()
    if(!p) return [:]
    def contact=call('mantle.party.ContactServices.get#PartyContactInfo',[partyId:id,postalContactMechPurposeId:'PostalPrimary',telecomContactMechPurposeId:'PhonePrimary',emailContactMechPurposeId:'EmailPrimary'])
    def tax=call('zenith.tax.TaxServices.get#PartyTaxRegistration',[partyId:id,registrationTypeEnumId:'TrtGstin'])
    def address=contact.postalAddress, phone=contact.telecomNumber
    def region=tax?.regionGeoId ?: call('zenith.tax.TaxServices.get#PartyTaxRegistration',[partyId:id,countryGeoId:'IND']).regionGeoId
    def state=region ? ec.entity.find('zenith.erp.india.IndiaState').condition('stateCode',region).one()?.stateName : null
    [id:id,name:partyName(p),gstin:tax?.registrationNumber ?: '',
     phone:[phone?.countryCode,phone?.contactNumber].findAll{it}.join(' '),email:contact.emailAddress ?: '',
     address:[address?.address1,address?.address2,address?.city,address?.postalCode].findAll{it}.join(', '),
     state:state ?: contact.postalAddressStateGeo?.geoName ?: '']
}

def dateText={ v -> v ? ec.l10n.format(v,'yyyy-MM-dd') : '' }
def money={ v -> v == null ? 0G : v as BigDecimal }
def version={ row -> row?.lastUpdatedStamp?.time?.toString() ?: '' }
def billId=workspaceWrite ? text(data.invoiceId,60) : text(invoiceId,60)
// Serialize writes of one company and vendor. lock#PurchaseOrganization sets the order of the rows.
if(workspaceWrite){
    if(!writeAccess){ec.message.addError('You have view-only access to Purchase.');return}
    def vendorPartyId=billId ? ec.entity.find('mantle.account.invoice.Invoice').condition('invoiceId',billId).disableAuthz().useCache(false).one()?.fromPartyId :
        data.header instanceof Map ? text(data.header.vendorPartyId,60) : null
    call('zenith.purchase.OperationsServices.lock#PurchaseOrganization',[organizationPartyId:org,vendorPartyId:vendorPartyId]);if(ec.message.hasError())return
}

def bill=billId ? ec.entity.find('mantle.account.invoice.Invoice').condition('invoiceId',billId).disableAuthz().forUpdate(workspaceWrite).one() : null
// Even platform administrators must stay in the selected organization on this workspace.
if(billId && (!bill || bill.invoiceTypeEnumId!='InvoicePurchase' || bill.toPartyId!=org)){
    ec.message.addError('Purchase invoice not found in your active organization.');return
}
def inspectLines=workspaceWrite || !data.mode || data.mode=='invoice'
def lines=bill && inspectLines ? ec.entity.find('mantle.account.invoice.InvoiceItem').condition('invoiceId',billId).orderBy('invoiceItemSeqId').limit(501).list() : []
def workflow=bill && inspectLines ? call('zenith.purchase.PurchaseInvoiceServices.get#VendorBillWorkflow',[invoiceId:billId]) : [:]
def receiptFlow=workflow.receiptFlow ?: 'DIRECT'
def hasReceipts=workflow.hasReceipts==true

def directReceiptOnly=false
def editReason=''
if(bill && !(bill.statusId in ['InvoiceIncoming','InvoiceInProcess','InvoiceReceived'])) editReason='This invoice is closed for editing.'
if(lines.size()>250) editReason='Use the original invoice workflow for invoices with more than 250 lines.'
if(bill?.isImportPurchase=='Y') editReason='Use the original workflow for import invoices and customs details.'
def otherLinks=workflow.hasOtherLinks==true
if(otherLinks || hasReceipts || bill?.directPurchaseReceivedDate)editReason='This invoice has receipt, order, adjustment or payment links. Use the original workflow / purchase returns for corrections.'
directReceiptOnly=(hasReceipts || bill?.directPurchaseReceivedDate) && !otherLinks && receiptFlow=='DIRECT' && bill.isImportPurchase!='Y' && bill.statusId=='InvoiceReceived'
def transitions={ row ->
    if(!row || (editReason && !directReceiptOnly)) return []
    ec.entity.find('moqui.basic.StatusFlowTransition').condition('statusFlowId',row.statusId=='InvoiceInProcess' ? 'Default' : 'InvoicePayable')
        .condition('statusId',row.statusId).list().findAll{it.toStatusId in (directReceiptOnly ? ['InvoiceApproved']:['InvoiceReceived','InvoiceApproved','InvoiceCancelled']) && (!it.userPermissionId || ec.user.hasPermission(it.userPermissionId))}*.toStatusId
}
def parseDate={ v, boolean optional=false ->
    if(!v && optional) return null
    Timestamp.from(LocalDate.parse(v.toString()).atStartOfDay(ec.user.timeZone.toZoneId()).toInstant())
}

if(workspaceWrite){
    if(!writeAccess){ec.message.addError('You have view-only access to Purchase.');return}
    call('zenith.purchase.OperationsServices.assert#PurchaseWrite')
    if(ec.message.hasError()) return
    if(!(workspaceAction in ['save','create','receive','approve','cancel','promise'])){ec.message.addError('Choose a valid purchase invoice action.');return}
    if(bill && version(bill)!=text(data.version,40)){ec.message.addError('This invoice changed in another session. Reload it before saving.');return}
    if(!(workspaceAction in ['save','create']) && !bill){ec.message.addError('Save the invoice first.');return}
    if(workspaceAction=='promise'){
        def amount
        try {amount=new BigDecimal(data.amount.toString())} catch(Exception ignored){ec.message.addError('Enter a valid payment promise amount.');return}
        def instrument=ec.entity.find('moqui.basic.Enumeration').condition('enumId',text(data.method,60)).one()
        if(instrument?.enumTypeId!='PaymentInstrument'){ec.message.addError('Select a valid payment instrument.');return}
        def promised=call('zenith.purchase.PaymentServices.create#PurchasePayment',[invoiceId:billId,amount:amount])
        // Payment stores paymentInstrumentEnumId, not the legacy method-type parameter.
        if(!ec.message.hasError()) call('update#mantle.account.payment.Payment',[paymentId:promised.paymentId,paymentInstrumentEnumId:instrument.enumId])
        if(!ec.message.hasError()) result=[invoiceId:billId,paymentId:promised.paymentId]
        return
    }
    if(editReason && !(workspaceAction=='approve' && directReceiptOnly)){ec.message.addError(editReason);return}
    if(!(workspaceAction in ['save','create'])){
        def status=[receive:'InvoiceReceived',approve:'InvoiceApproved',cancel:'InvoiceCancelled'][workspaceAction]
        if(!transitions(bill).contains(status)){ec.message.addError('This workflow action is not available to your account.');return}
        if(workspaceAction!='cancel' && !lines){ec.message.addError('Add and save at least one invoice item first.');return}
        if(workspaceAction=='cancel'){
            def reason=text(data.reason,1000)
            if(!reason){ec.message.addError('Enter the reason for cancellation.');return}
            // Retain the bill and its amounts. Never delete it or fabricate a payment/reversal.
            call('update#mantle.account.invoice.Invoice',[invoiceId:billId,invoiceMessage:((bill.invoiceMessage ?: '')+'\nCancellation reason: '+reason).trim()])
        }
        call('zenith.purchase.PurchaseInvoiceServices.update#VendorBill',[invoiceId:billId,updates:[statusId:status]])
        if(!ec.message.hasError()) result=[invoiceId:billId]
        return
    }
    def incoming=data.lines
    if(!(incoming instanceof List) || incoming.size()>250){ec.message.addError('Use at most 250 invoice items in the compact editor.');return}
    def requestedIds=incoming.findAll{it instanceof Map}.collect{text(it.productId,60)}.findAll{it} as Set
    def ownedProducts=requestedIds ? ec.entity.find('mantle.product.Product').condition('productId','in',requestedIds)
        .condition('ownerPartyId',org).limit(251).list().collectEntries{[(it.productId):it]} : [:]
    def requestedSlabs=ownedProducts.values().collect{it.gstSlabId}.findAll{it} as Set
    def taxSlabs=requestedSlabs ? ec.entity.find('zenith.erp.india.IndiaGstSlab').condition('gstSlabId','in',requestedSlabs)
        .limit(251).list().collectEntries{[(it.gstSlabId):it]} : [:]
    def gstRates=call('zenith.purchase.PurchaseInvoiceServices.get#GstRates').rates
    def normalized=[]
    try {
        incoming.each { item ->
            if(!(item instanceof Map)) throw new IllegalArgumentException()
            def line=[invoiceItemSeqId:text(item.invoiceItemSeqId,60),productId:text(item.productId,60) ?: null,
                description:text(item.description,255),hsnSacCode:text(item.hsnSacCode,60),
                quantity:new BigDecimal(item.quantity.toString()),amount:new BigDecimal(item.amount.toString()),
                discountPercent:new BigDecimal((item.discountPercent ?: 0).toString()),taxPercentage:new BigDecimal((item.taxPercentage ?: 0).toString())]
            if(![line.quantity,line.amount,line.discountPercent,line.taxPercentage].every{it.scale()>=-12 && it.scale()<=6 && it.precision()<=24} ||
                !line.description || line.quantity<=0 || line.quantity>1000000000G || line.amount<0 || line.amount>1000000000000G ||
                line.discountPercent<0 || line.discountPercent>100 || !gstRates.any{it==line.taxPercentage}) throw new IllegalArgumentException()
            if(line.invoiceItemSeqId && !lines.any{it.invoiceItemSeqId==line.invoiceItemSeqId}) throw new IllegalArgumentException()
            if(line.productId){
                def product=ownedProducts[line.productId]
                if(!product || product.ownerPartyId!=org || product.salesDiscontinuationDate?.before(ec.user.nowTimestamp)) throw new IllegalArgumentException()
            }
            if(item.priceBasis=='inclusive'){
                def inclusive=new BigDecimal(item.amountWithTax.toString())
                if(inclusive<0 || inclusive.scale() < -12 || inclusive.scale()>6 || inclusive.precision()>24)throw new IllegalArgumentException()
                def nature=bill ? (bill.isReverseCharge=='Y'?'RCM':bill.isCompositionDealer=='Y'?'COMPOSITION':'REGULAR') : data.header?.supplyNature
                def product=ownedProducts[line.productId]
                def slab=taxSlabs[product?.gstSlabId]
                def cess=slab?.isActive=='Y' && slab.igstRate==line.taxPercentage ? money(slab.cessRate):0G
                line.amount=call('zenith.india.GstServices.calculate#TaxInclusive',[inclusiveAmount:inclusive,gstRate:nature=='REGULAR' ? line.taxPercentage+cess:0G,scale:6]).taxableAmount
                if(line.amount==null || line.amount>1000000000000G)throw new IllegalArgumentException()
            }
            normalized.add(line)
        }
        if(normalized.findAll{it.invoiceItemSeqId}.groupBy{it.invoiceItemSeqId}.any{k,v -> v.size()>1}) throw new IllegalArgumentException()
    } catch(Exception ignored){ec.message.addError('Check each item: owned product, description, positive quantity, nonnegative rate, discount 0–100 and an available GST rate.');return}
    def header=data.header instanceof Map ? data.header : [:]
    def ref=(header.vendorInvoiceNumber ?: '').toString().trim(), due, invoiceDate
    try {due=parseDate(header.dueDate,true);invoiceDate=bill?.invoiceDate ?: parseDate(header.invoiceDate)}
    catch(Exception ignored){ec.message.addError('Enter valid invoice and due dates.');return}
    if(!ref || ref.length()>50){ec.message.addError('Enter a supplier invoice number of up to 50 characters.');return}
    if(due && invoiceDate && dateText(due)<dateText(invoiceDate)){ec.message.addError('The due date cannot precede the invoice date.');return}
    def supplier=bill?.fromPartyId ?: text(header.vendorPartyId,60)
    call('zenith.purchase.OperationsServices.assert#PurchaseVendor',[vendorPartyId:supplier,organizationPartyId:org])
    if(ec.message.hasError()) return
    // Native create/update services remain authoritative for supplier-reference policy.
    if(!bill){
        def nature=text(header.supplyNature,20)
        if(!(nature in ['REGULAR','RCM','COMPOSITION'])){ec.message.addError('Choose a valid supply nature.');return}
        def created=call('zenith.purchase.PurchaseServices.create#PurchaseInvoice',[organizationPartyId:org,vendorPartyId:supplier,
            vendorInvoiceNumber:ref,invoiceDate:invoiceDate,vendorInvoiceDate:java.sql.Date.valueOf(header.invoiceDate.toString()),
            currencyUomId:text(header.currencyUomId,20),purchaseOrderNumber:text(header.purchaseOrderNumber,60) ?: null,
            isReverseCharge:nature=='RCM' ? 'Y':'N',isCompositionDealer:nature=='COMPOSITION' ? 'Y':'N',itcEligible:nature=='COMPOSITION' ? 'N':text(header.itcEligible,1)])
        if(ec.message.hasError()) return
        billId=created.invoiceId
        bill=ec.entity.find('mantle.account.invoice.Invoice').condition('invoiceId',billId).one()
    }
    def patch=[vendorInvoiceNumber:ref,supplierGstin:text(header.supplierGstin,20),dueDate:due,itcEligible:bill.isCompositionDealer=='Y' ? 'N':text(header.itcEligible,1)]
    // Only a tax invoice in rupees shows GST one way or the other. A bill saved without the choice keeps working without it.
    def gstChoice=bill.currencyUomId=='INR' && bill.isReverseCharge!='Y' && bill.isCompositionDealer!='Y' ? (text(header.pricesIncludeGst,5) ?: bill.pricesIncludeGst) : bill.pricesIncludeGst
    def choiceChanged=gstChoice!=bill.pricesIncludeGst
    if(choiceChanged) patch.pricesIncludeGst=gstChoice
    call('zenith.purchase.PurchaseInvoiceServices.update#VendorBill',[invoiceId:billId,updates:patch])
    if(ec.message.hasError()) return
    // Unchanged lines retain their IDs and tax details. Changed draft lines use the canonical typed services.
    def same={ stored, row ->
        stored.productId==row.productId && (stored.description ?: '')==row.description && (stored.hsnSacCode ?: stored.productTaxCode ?: '')==row.hsnSacCode &&
        money(stored.quantity)==row.quantity && (gstChoice=='Y' ? (money(stored.amount)-row.amount).abs()<0.00001G : money(stored.amount)==row.amount) && money(stored.discountPercent)==row.discountPercent &&
        (money(stored.igstRate)>0 ? money(stored.igstRate) : money(stored.cgstRate)+money(stored.sgstRate))==row.taxPercentage
    }
    def retained=[] as Set
    normalized.each { row -> def old=lines.find{it.invoiceItemSeqId==row.invoiceItemSeqId};if(old && !choiceChanged && same(old,row)) retained.add(old.invoiceItemSeqId) }
    for(def old:lines){
        if(!retained.contains(old.invoiceItemSeqId)) call('zenith.purchase.PurchaseInvoiceServices.delete#VendorBillLine',[invoiceId:billId,invoiceItemSeqId:old.invoiceItemSeqId])
        if(ec.message.hasError()) return
    }
    def receiptDetails=[:]
    normalized.eachWithIndex {row,index->
        def seq=row.invoiceItemSeqId
        if(!retained.contains(seq)) seq=call('zenith.purchase.PurchaseInvoiceServices.add#VendorBillLine',row.findAll{k,v -> k!='invoiceItemSeqId'}+[invoiceId:billId]).invoiceItemSeqId
        if(seq && data.receiptDetails instanceof Map)receiptDetails[seq]=data.receiptDetails[index.toString()] ?: [:]
    }
    if(ec.message.hasError())return
    call('update#mantle.account.invoice.Invoice',[invoiceId:billId,invoiceMessage:text(header.notes,4000)])
    if(!ec.message.hasError() && workspaceAction=='create')call('zenith.purchase.PurchaseInvoiceServices.receive#DirectPurchaseInvoice',[invoiceId:billId,facilityId:text(data.facilityId,60),receiptDetails:receiptDetails])
    if(!ec.message.hasError()) result=[invoiceId:billId]
    return
}

def cfg=ec.entity.find('zenith.erp.base.CompanySettings').condition('organizationPartyId',org).condition('settingKey','CURRENCY_UOM_ID').one()
def currency=cfg?.settingValue ?: ''
def buyer=ec.entity.find('mantle.party.PartyDetail').condition('partyId',org).one()
result=[organizationPartyId:org,userId:ec.user.userId,organizationName:partyName(buyer),canWrite:writeAccess,currencyUomId:currency,today:dateText(ec.user.nowTimestamp),timeZone:ec.user.timeZone.ID,
    gstRates:call('zenith.purchase.PurchaseInvoiceServices.get#GstRates').rates]
def mode=text(data.mode,30) ?: (bill ? 'invoice':'register')
if(mode=='history'){
    if(!bill){ec.message.addError('Save the invoice before viewing its history.');return}
    result.changes=ec.entity.find('moqui.entity.EntityAuditLog').condition('changedEntityName','in',['mantle.account.invoice.Invoice','mantle.account.invoice.InvoiceItem'])
        .condition('pkPrimaryValue',billId).condition('changedFieldName','in',['statusId','invoiceDate','dueDate','referenceNumber','vendorInvoiceNumber','supplierGstin','itcEligible','pricesIncludeGst','invoiceMessage','description','quantity','amount','productId','discountPercent'])
        .orderBy('-changedDate,auditLogId').limit(100).disableAuthz().list().collect{
            [date:ec.l10n.format(it.changedDate,'dd MMM yyyy HH:mm'),field:it.changedFieldName,old:it.oldValueText ?: '',value:it.newValueText ?: '']
        }
    return
}
def cf=ec.entity.conditionFactory
def contains={ fields, q -> cf.makeCondition(fields.collect{cf.makeCondition(it,EC.LIKE,'%'+q+'%').ignoreCase()},EC.OR) }
if(mode=='suppliers'){
    def find=ec.entity.find('mantle.party.PartyDetailAndRole').condition('ownerPartyId',org).condition('roleTypeId','in',['Vendor','Supplier'])
        .condition(cf.makeCondition([cf.makeCondition('disabled',EC.EQUALS,null),cf.makeCondition('disabled',EC.NOT_EQUAL,'Y')],EC.OR))
    def q=text(data.search,80)
    if(q) find.condition(contains(['organizationName','firstName','lastName','partyId'],q))
    // A supplier can hold both roles; list it once.
    result.options=find.orderBy('organizationName,firstName,partyId').limit(100).list().unique{it.partyId}.take(50).collect{[id:it.partyId,name:partyName(it)]};return
}
if(mode=='supplier'){
    def id=text(data.supplierId,60)
    call('zenith.purchase.OperationsServices.assert#PurchaseVendor',[vendorPartyId:id,organizationPartyId:org])
    if(ec.message.hasError()) return
    result.supplier=supplierDetails(id)
    return
}
def unitNames={ ids -> ids ? ec.entity.find('moqui.basic.Uom').condition('uomId','in',ids).limit(251).list().collectEntries{[(it.uomId):it.description ?: it.uomId]} : [:] }
if(mode=='catalog'){
    result.groups=ec.entity.find('mantle.product.category.ProductCategory').condition('ownerPartyId','in',[org,'_NA_']).orderBy('categoryName,productCategoryId').limit(501).list().collect{[id:it.productCategoryId,name:it.categoryName ?: it.productCategoryId]}
    result.facilities=ec.entity.find('mantle.facility.Facility').condition('ownerPartyId',org).orderBy('facilityName,facilityId').limit(201).list().collect{[id:it.facilityId,name:it.facilityName ?: it.facilityId]}
    return
}
def productSearchMatch = { search ->
    if (!search) return null
    def codeFind=ec.entity.find('mantle.product.ProductIdentification')
    codeFind.makeEntityDynamicView().addMemberEntity('I','mantle.product.ProductIdentification',null,null,null)
        .addMemberEntity('P','mantle.product.Product','I',false,[productId:'productId'])
        .addAlias('I','productId').addAlias('I','idValue').addAlias('P','ownerPartyId')
    def codes=codeFind.condition('ownerPartyId',org).condition('idValue','like','%'+search+'%')
        .selectField('productId').distinct(true).limit(1001).list()*.productId
    if(codes.size()>1000){ec.message.addError('Refine the product name or barcode to narrow the results.');return null}
    def conditions=[contains(['productName','pseudoId','productId'],search)]
    if(codes)conditions.add(cf.makeCondition('productId',EC.IN,codes))
    cf.makeCondition(conditions,EC.OR)
}
if (mode == 'order-products') {
    def match = productSearchMatch(text(data.search,80))
    if (ec.message.hasError()) return
    def now = ec.user.nowTimestamp
    def products = ec.entity.find('mantle.product.Product').condition('ownerPartyId',org)
        .conditionDate('salesIntroductionDate','salesDiscontinuationDate',now)
        .selectFields(['productId','productName','pseudoId','purchasePrice'])
        .orderBy('productName,productId').limit(100)
    if (match) products.condition(match)
    def shown = [:]
    for (int offset = 0; shown.size() <= 30; offset += 100) {
        def page = products.offset(offset).list()
        if (!page) break
        def parentIds = ec.entity.find('zenith.erp.inventory.PosVariantFamilyMember').condition('ownerPartyId',org)
            .condition('productId','in',page*.productId).conditionDate('salesIntroductionDate','salesDiscontinuationDate',now)
            .selectFields(['productId','baseProductId']).distinct(true).orderBy('baseProductId').list()
            .findAll { it.productId != it.baseProductId }.groupBy { it.productId }
            .collectEntries { sku, parents -> [(sku):parents.first().baseProductId] }
        def parents = new LinkedHashSet(parentIds.values())
        def parentProducts = parents ? ec.entity.find('mantle.product.Product').condition('ownerPartyId',org)
            .condition('productId','in',parents).selectFields(['productId','productName','pseudoId','purchasePrice'])
            .list().collectEntries { [(it.productId):it] } : [:]
        page.each { sku ->
            def product = parentProducts[parentIds[sku.productId]] ?: sku
            shown.putIfAbsent(product.productId, product)
        }
        if (page.size() < 100) break
    }
    result.moreProducts = shown.size() > 30
    result.options = new ArrayList(shown.values()).take(30).collect { product ->
        [id:product.productId,name:product.productName,code:product.pseudoId ?: product.productId,amount:product.purchasePrice]
    }
    return
}
if(mode in ['products','product']){
    def selectedFacility=text(data.facilityId,60)
    def selectedWarehouse=selectedFacility ? ec.entity.find('mantle.facility.Facility').condition('facilityId',selectedFacility).useCache(false).one() : null
    if(selectedFacility && (!selectedWarehouse || selectedWarehouse.ownerPartyId!=org)){
        ec.message.addError('Choose a warehouse in your organization.');return
    }
    if(data.stock && !(data.stock in ['service','available','low','out'])){ec.message.addError('Choose a valid stock filter.');return}
    def eligibleFacilities=selectedFacility ? [selectedFacility] : ec.entity.find('mantle.facility.Facility').condition('ownerPartyId',org)
        .selectField('facilityId').limit(1001).list()*.facilityId
    if(eligibleFacilities.size()>1000){ec.message.addError('Choose a warehouse to narrow the stock reference.');return}
    def find=ec.entity.find('mantle.product.Product')
    def view=find.makeEntityDynamicView().addMemberEntity('P','mantle.product.Product',null,null,null)
        .addMemberEntity('A','mantle.product.asset.Asset','P',true,[productId:'productId'])
    def productFields=['productId','ownerPartyId','productName','pseudoId','description','amountUomId','productTypeEnumId',
        'productTaxCode','gstSlabId','reorderPoint','enableBatchTracking','enableSerialTracking','purchasePrice','salesDiscontinuationDate']
    productFields.each{view.addAlias('P',it)}
    view.addAlias('A','available','availableToPromiseTotal','sum').addAlias('A','onHand','quantityOnHandTotal','sum')
    // Filter the optional asset member in its JOIN, preserving products with no eligible stock.
    def join=view.memberEntityNodes.find{it.attribute('entity-alias')=='A'}.append('entity-condition',[:]).append('econditions',[:])
    join.append('econdition',['field-name':'assetTypeEnumId','value':'AstTpInventory'])
    def owners=join.append('econditions',['combine':'or'])
    owners.append('econdition',['field-name':'ownerPartyId','value':org])
    owners.append('econdition',['field-name':'ownerPartyId','operator':'is-null'])
    if(selectedFacility)join.append('econdition',['field-name':'facilityId','value':selectedFacility])
    else {
        def locations=join.append('econditions',['combine':'or'])
        locations.append('econdition',['field-name':'facilityId','operator':'is-null'])
        locations.append('econdition',['field-name':'facilityId','operator':'in','value':(eligibleFacilities ?: ['__NONE__']).join(',')])
    }
    find.condition('ownerPartyId',org)
    if(mode=='product')find.condition('productId',text(data.productId,60))
    else {
        find.condition(cf.makeCondition([cf.makeCondition('salesDiscontinuationDate',EC.EQUALS,null),cf.makeCondition('salesDiscontinuationDate',EC.GREATER_THAN,ec.user.nowTimestamp)],EC.OR))
        def match = productSearchMatch(text(data.search,80))
        if (ec.message.hasError()) return
        if (match) find.condition(match)
        if(data.categoryId){
            def category=ec.entity.find('mantle.product.category.ProductCategory').condition('productCategoryId',text(data.categoryId,60)).useCache(false).one()
            if(!category || !(category.ownerPartyId in [org,'_NA_'])){ec.message.addError('Choose a valid product group.');return}
            def memberFind=ec.entity.find('mantle.product.category.ProductCategoryMember')
            memberFind.makeEntityDynamicView().addMemberEntity('M','mantle.product.category.ProductCategoryMember',null,null,null)
                .addMemberEntity('P','mantle.product.Product','M',false,[productId:'productId'])
                .addAlias('M','productCategoryId').addAlias('M','productId').addAlias('M','fromDate').addAlias('M','thruDate')
                .addAlias('P','ownerPartyId').addAlias('P','productName').addAlias('P','pseudoId')
            memberFind.condition('ownerPartyId',org).condition('productCategoryId',category.productCategoryId).conditionDate('fromDate','thruDate',ec.user.nowTimestamp)
            if(match)memberFind.condition(match)
            def members=memberFind.selectField('productId').distinct(true).limit(10001).list()*.productId
            if(members.size()>10000){ec.message.addError('Refine the product search within this group.');return}
            find.condition('productId','in',members ?: ['__NONE__'])
        }
        if(data.stock=='service')find.condition('productTypeEnumId','PtService')
        else if(data.stock){
            find.condition('productTypeEnumId','not-equals','PtService')
            if(data.stock in ['available','low'])find.havingCondition(cf.makeCondition('available',EC.GREATER_THAN,0G))
            if(data.stock=='low')find.havingCondition(cf.makeConditionToField('available',EC.LESS_THAN_EQUAL_TO,'reorderPoint'))
            if(data.stock=='out')find.havingCondition(cf.makeCondition([cf.makeCondition('available',EC.LESS_THAN_EQUAL_TO,0G),cf.makeCondition('available',EC.EQUALS,null)],EC.OR))
        }
    }
    def products=find.orderBy('productName,productId').limit(mode=='product' ? 1:31).list()
    result.moreProducts=products.size()>30;products=products.take(30)
    def ids=products*.productId, slabIds=products*.gstSlabId.findAll{it} as Set
    def slabs=slabIds ? ec.entity.find('zenith.erp.india.IndiaGstSlab').condition('gstSlabId','in',slabIds).limit(31).list().collectEntries{[(it.gstSlabId):it]} : [:]
    def units=unitNames(products*.amountUomId.findAll{it} as Set)
    def memberships=ids ? ec.entity.find('mantle.product.category.ProductCategoryMember').condition('productId','in',ids)
        .conditionDate('fromDate','thruDate',ec.user.nowTimestamp).limit(1001).list() : []
    def categoryIds=memberships*.productCategoryId as Set
    def categories=categoryIds ? ec.entity.find('mantle.product.category.ProductCategory').condition('ownerPartyId','in',[org,'_NA_'])
        .condition('productCategoryId','in',categoryIds).limit(1001).list().collectEntries{[(it.productCategoryId):it.categoryName]} : [:]
    def groups=memberships.groupBy{it.productId}
    result.options=products.collect { p ->
        def slab=slabs[p.gstSlabId]
        [id:p.productId,name:p.productName,code:p.pseudoId ?: p.productId,description:p.description ?: '',
            group:(groups[p.productId] ?: []).collect{categories[it.productCategoryId]}.findAll{it}.toSet().join(' · '),
            hsnSacCode:p.productTaxCode ?: '',unitId:p.amountUomId ?: '',unit:units[p.amountUomId] ?: '',service:p.productTypeEnumId=='PtService',
            amount:(!bill || bill.currencyUomId==currency) ? p.purchasePrice : null,
            taxPercentage:slab?.isActive=='Y' ? slab.igstRate : 0,cessRate:slab?.isActive=='Y' ? money(slab.cessRate):0G,
            available:money(p.available),reorderPoint:money(p.reorderPoint),stockProduct:p.productTypeEnumId=='PtAsset',
            batchTracking:p.enableBatchTracking=='Y',serialTracking:p.enableSerialTracking=='Y',stock:[],batches:[]]
    }
    if(mode=='product' && products){
        def id=products[0].productId
        // The product keeps its buying rate in whole paise. The buying price list holds the exact rate behind it, which a price including GST needs.
        def paid=result.options[0].amount
        def buyingLists=paid==null ? [] : ec.entity.find('zenith.erp.pricing.PriceList').condition('organizationPartyId',org).condition('priceListTypeEnumId','PltBuying')
            .condition('isActive','Y').condition('currencyUomId',currency).limit(50).list()*.priceListId
        def listed=buyingLists ? ec.entity.find('zenith.erp.pricing.PriceListItem').condition('priceListId','in',buyingLists).condition('productId',id)
            .conditionDate('validFromDate','validThruDate',ec.user.nowTimestamp).orderBy('-validFromDate,-lastUpdatedStamp').limit(50).list() : []
        result.options[0].buyingRate=listed.find{it.unitPrice!=null && it.unitPrice.setScale(2,java.math.RoundingMode.HALF_UP)==paid}?.unitPrice ?: paid
        def stockFind=ec.entity.find('mantle.product.asset.Asset')
        stockFind.makeEntityDynamicView().addMemberEntity('A','mantle.product.asset.Asset',null,null,null)
            .addMemberEntity('F','mantle.facility.Facility','A',true,[facilityId:'facilityId'])
            .addAlias('A','productId').addAlias('A','ownerPartyId').addAlias('A','assetTypeEnumId').addAlias('A','facilityId')
            .addAlias('F','facilityOwner','ownerPartyId',null).addAlias('F','facilityName')
            .addAlias('A','onHand','quantityOnHandTotal','sum').addAlias('A','available','availableToPromiseTotal','sum')
        def stock=stockFind.condition('productId',id).condition('assetTypeEnumId','AstTpInventory')
            .condition(cf.makeCondition([cf.makeCondition('ownerPartyId',EC.EQUALS,org),cf.makeCondition('ownerPartyId',EC.EQUALS,null)],EC.OR))
            .condition(cf.makeCondition([cf.makeCondition('facilityOwner',EC.EQUALS,org),cf.makeCondition('facilityId',EC.EQUALS,null)],EC.OR))
        if(selectedFacility)stock.condition('facilityId',selectedFacility)
        def stockRows=stock.orderBy('facilityName,facilityId').limit(201).list()
        result.options[0].stock=stockRows.collect{[warehouse:it.facilityName ?: 'Unassigned',onHand:money(it.onHand),available:money(it.available)]}
        def batches=ec.entity.find('mantle.product.asset.Asset').condition('productId',id).condition('assetTypeEnumId','AstTpInventory')
            .condition(cf.makeCondition([cf.makeCondition('ownerPartyId',EC.EQUALS,org),cf.makeCondition('ownerPartyId',EC.EQUALS,null)],EC.OR))
            .condition(cf.makeCondition([cf.makeCondition('facilityId',EC.IN,eligibleFacilities ?: ['__NONE__']),cf.makeCondition('facilityId',EC.EQUALS,null)],EC.OR))
            .condition('batchNumber','not-equals',null)
        if(selectedFacility)batches.condition('facilityId',selectedFacility)
        def lots=batches.orderBy('expiryDate,assetId').limit(31).list()
        result.options[0].batches=lots.take(30).collect{[number:it.batchNumber,available:money(it.availableToPromiseTotal),expiry:dateText(it.expiryDate)]}
        result.options[0].moreBatches=lots.size()>30
        result.options[0].barcodes=ec.entity.find('mantle.product.ProductIdentification').condition('productId',id).limit(10).list()*.idValue
        result.options[0].serials=ec.entity.find('zenith.erp.inventory.ProductSerialNumber').condition('productId',id).condition('statusId','SnInStock')
            .condition('facilityId','in',stockRows*.facilityId.findAll{it} ?: ['__NONE__']).orderBy('serialNumber').limit(30).list()*.serialNumber
    }
    return
}
if(mode=='invoice'){
    result.salesWithGst=ec.entity.find('zenith.erp.base.CompanySettings').condition('organizationPartyId',org).condition('settingKey','SALES_WITH_GST').one()?.settingValue=='Y'
    result.canReceive=call('zenith.base.SecurityServices.check#ModuleWriteAccess',[moduleId:'inventory']).canWrite
    result.canUpdatePurchasePrices=result.canReceive && call('zenith.base.SecurityServices.check#ModuleWriteAccess',[moduleId:'pricing']).canWrite
    result.receivingFacilities=ec.entity.find('mantle.facility.Facility').condition('ownerPartyId',org).orderBy('facilityName,facilityId').limit(200).list().collect{[id:it.facilityId,name:it.facilityName ?: it.facilityId]}

    if(!bill){result.invoice=null;result.buyerComposition=call('zenith.purchase.PurchaseInvoiceServices.get#BuyerCompositionScheme',[organizationPartyId:org]).isCompositionBuyer;return}
    def supplier=ec.entity.find('mantle.party.PartyDetail').condition('partyId',bill.fromPartyId).one()
    def payments=ec.entity.find('mantle.account.payment.Payment').condition('forInvoiceId',billId).orderBy('-effectiveDate,paymentId').limit(51).disableAuthz().list()
    def pendingFind=ec.entity.find('mantle.account.payment.Payment')
    pendingFind.makeEntityDynamicView().addMemberEntity('P','mantle.account.payment.Payment',null,null,null)
        .addAlias('P','forInvoiceId').addAlias('P','statusId').addAlias('P','reserved','amount','sum')
    def pendingRows=pendingFind.condition('forInvoiceId',billId).condition('statusId','in',['PmntProposed','PmntPromised'])
        .selectField('reserved').limit(1).disableAuthz().list()
    def pending=pendingRows ? money(pendingRows[0].reserved) : 0G
    def status=ec.entity.find('moqui.basic.StatusItem').condition('statusId',bill.statusId).one()
    def itemProducts=lines*.productId.findAll{it}.unique()
    def productNames=itemProducts ? ec.entity.find('mantle.product.Product').condition('productId','in',itemProducts).condition('ownerPartyId',org).list().collectEntries{[(it.productId):it]} : [:]
    // On a bill without GST each line still knows its product's rate, for when the answer changes to Yes.
    def lineSlabs=bill.pricesIncludeGst=='X' ? productNames.values()*.gstSlabId.findAll{it} as Set : []
    def lineRates=lineSlabs ? ec.entity.find('zenith.erp.india.IndiaGstSlab').condition('gstSlabId','in',lineSlabs).condition('isActive','Y').limit(251).list().collectEntries{[(it.gstSlabId):it]} : [:]
    def invoiceUnits=unitNames(productNames.values().collect{it.amountUomId}.findAll{it} as Set)
    def allowed=writeAccess ? transitions(bill) : []
    def discountTotal=lines.sum{money(it.discountAmount)} ?: 0G
    def grossSubtotal=money(bill.totalTaxableAmount)+discountTotal
    def reconciliation=call('zenith.purchase.LinkedReturnServices.get#Reconciliation',[invoiceId:billId])
    if(ec.message.hasError()) return
    result.supplier=supplierDetails(bill.fromPartyId)
    result.invoice=[invoiceId:billId,version:version(bill),vendorInvoiceNumber:bill.vendorInvoiceNumber ?: '',
        supplierId:bill.fromPartyId,supplierName:partyName(supplier),supplierGstin:bill.supplierGstin ?: '',invoiceDate:dateText(bill.invoiceDate),dueDate:dateText(bill.dueDate),
        currencyUomId:bill.currencyUomId,receiptFlow:receiptFlow,purchaseOrderNumber:bill.purchaseOrderNumber ?: '',itcEligible:bill.itcEligible ?: 'N',
        supplyNature:bill.isCompositionDealer=='Y' ? 'COMPOSITION':bill.isReverseCharge=='Y' ? 'RCM':'REGULAR',notes:bill.invoiceMessage ?: '',pricesIncludeGst:bill.pricesIncludeGst ?: '',
        receivedIntoStock:hasReceipts,statusId:bill.statusId,status:status?.description ?: bill.statusId,editable:writeAccess && !editReason,editReason:editReason,allowed:allowed,
        totals:[subtotal:money(bill.totalTaxableAmount),grossSubtotal:grossSubtotal,discount:discountTotal,cgst:money(bill.totalCgst),sgst:money(bill.totalSgst),igst:money(bill.totalIgst),cess:money(bill.totalCess),
            tax:money(bill.totalTaxAmount),roundOff:money(bill.roundOffAmount),total:money(bill.invoiceTotal)+money(bill.roundOffAmount),paid:money(bill.appliedPaymentsTotal),
            returnCredit:money(reconciliation.creditTotal),balance:bill.statusId=='InvoiceCancelled' ? 0G:reconciliation.netPayable,promised:pending],
        lines:lines.collect{ l -> [invoiceItemSeqId:l.invoiceItemSeqId,productId:l.productId,description:l.description ?: productNames[l.productId]?.productName ?: '',
            hsnSacCode:l.hsnSacCode ?: l.productTaxCode ?: '',quantity:money(l.quantity),amount:money(l.amount),discountPercent:money(l.discountPercent),
            taxPercentage:money(l.igstRate)>0 ? money(l.igstRate):money(l.cgstRate)+money(l.sgstRate),cessRate:money(lineRates[productNames[l.productId]?.gstSlabId]?.cessRate ?: l.cessRate),cessGstRate:lineRates[productNames[l.productId]?.gstSlabId]?.igstRate,stockProduct:productNames[l.productId]?.productTypeEnumId=='PtAsset',batchTracking:productNames[l.productId]?.enableBatchTracking=='Y',serialTracking:productNames[l.productId]?.enableSerialTracking=='Y',
            gstRate:lineRates[productNames[l.productId]?.gstSlabId]?.igstRate ?: 0,total:money(l.taxableAmount)+money(l.totalTaxAmount),unit:invoiceUnits[productNames[l.productId]?.amountUomId] ?: '']},
        payments:payments.take(50).collect{[id:it.paymentId,date:dateText(it.effectiveDate),amount:it.amount,method:it.paymentInstrumentEnumId,status:it.statusId]},morePayments:payments.size()>50]
    result.paymentMethods=ec.entity.find('moqui.basic.Enumeration').condition('enumTypeId','PaymentInstrument').orderBy('sequenceNum,description').list().collect{[id:it.enumId,name:it.description]}
    result.buyerComposition=call('zenith.purchase.PurchaseInvoiceServices.get#BuyerCompositionScheme',[organizationPartyId:org]).isCompositionBuyer
    return
}
if(mode!='register'){ec.message.addError('Choose a valid workspace view.');return}
def find=ec.entity.find('zenith.erp.purchase.PurchaseWorkspaceInvoice').condition('invoiceTypeEnumId','InvoicePurchase').condition('toPartyId',org)
def query=text(data.search,100)
if(query) find.condition(contains(['invoiceId','vendorInvoiceNumber','supplierName','supplierFirstName','supplierLastName','supplierGstin'],query))
if(data.status) find.condition('statusId',text(data.status,60))
if(data.reference) find.condition(contains(['vendorInvoiceNumber'],text(data.reference,60)))
if(data.supplyNature=='COMPOSITION')find.condition('isCompositionDealer','Y')
else if(data.supplyNature=='RCM')find.condition('isReverseCharge','Y')
else if(data.supplyNature=='REGULAR'){
    ['isCompositionDealer','isReverseCharge'].each{ field -> find.condition(cf.makeCondition([cf.makeCondition(field,EC.NOT_EQUAL,'Y'),cf.makeCondition(field,EC.EQUALS,null)],EC.OR)) }
}
if(data.itc in ['Y','N']) find.condition('itcEligible',data.itc)
if(data.supplierId) find.condition('fromPartyId',text(data.supplierId,60))
try {
    if(data.fromDate) find.condition('invoiceDate','greater-than-equal-to',parseDate(data.fromDate))
    if(data.toDate) find.condition('invoiceDate','less-than',parseDate(LocalDate.parse(data.toDate.toString()).plusDays(1).toString()))
} catch(Exception ignored){ec.message.addError('Enter a valid date range.');return}
def count=find.count(), export=data.export==true
if(export && count>10000){ec.message.addError('Narrow the filters to export at most 10,000 invoices.');return}
int size=data.pageSize?.toString() in ['10','20','50'] ? data.pageSize as int : 10
int page
try {page=Math.max(0,Math.min((data.page ?: 0) as int,Math.max(0,((count-1)/size).intValue())))} catch(Exception ignored){page=0}
def sorts=[date:'invoiceDate',number:'vendorInvoiceNumber',total:'invoiceTotal']
def sort=sorts[data.sort] ?: 'invoiceDate'
find.orderBy((data.direction=='asc' ? '':'-')+sort+',-lastUpdatedStamp,invoiceId').offset(export ? 0:page*size).limit(export ? 10000:size)
def rows=find.list()
def statusIds=rows*.statusId.findAll{it}.unique()
def statuses=statusIds ? ec.entity.find('moqui.basic.StatusItem').condition('statusId','in',statusIds).list().collectEntries{[(it.statusId):it.description]} : [:]
result.rows=rows.collect{ r -> [id:r.invoiceId,number:r.vendorInvoiceNumber ?: r.invoiceId,date:dateText(r.invoiceDate),supplier:partyName([organizationName:r.supplierName,firstName:r.supplierFirstName,lastName:r.supplierLastName,partyId:r.fromPartyId]),gstin:r.supplierGstin ?: '',currency:r.currencyUomId,total:money(r.invoiceTotal)+money(r.roundOffAmount),statusId:r.statusId,status:statuses[r.statusId] ?: r.statusId,itc:r.itcEligible,rcm:r.isReverseCharge] }
result.count=count;result.page=page;result.pageSize=size
result.statuses=ec.entity.find('moqui.basic.StatusItem').condition('statusId','in',['InvoiceIncoming','InvoiceInProcess','InvoiceReceived','InvoiceApproved','InvoicePmtSent','InvoiceFinalized','InvoiceCancelled','InvoiceWriteOff']).orderBy('sequenceNum,statusId').list().collect{[id:it.statusId,name:it.description]}
