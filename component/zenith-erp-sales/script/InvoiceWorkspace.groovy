import org.moqui.entity.EntityCondition
import groovy.json.JsonOutput
import groovy.json.JsonSlurper
import java.math.RoundingMode
import java.sql.Timestamp

// All reads and writes stay in the authorized organization, including administrator previews.
def call = { String name, Map args -> ec.service.sync().name(name).parameters(args).call() }
def scope = call('zenith.sales.SalesAccessServices.get#AuthorizedActiveOrganization', [:])
def orgId = scope.activeOrgId
if (!orgId) { ec.message.addError('Select an organization before opening Sales invoices.'); return }
def permission = call('zenith.base.SecurityServices.check#ModuleWriteAccess', [moduleId:'sales'])
def readJson = { String value -> value ? new JsonSlurper().parseText(value) : [:] }
def r = { value -> ((value ?: 0) as BigDecimal).setScale(2, RoundingMode.HALF_UP) }
def date = { value -> value ? ec.l10n.format(value, 'yyyy-MM-dd') : '' }
def partyName = { p -> p?.organizationName ?: ([p?.firstName,p?.lastName].findAll { it }.join(' ') ?: p?.partyId ?: '') }
def contactDetails = { ids ->
    def rows=[:]
    if(!ids)return rows
    def emails=ec.entity.find('mantle.party.contact.PartyContactMechInfo').condition('partyId','in',ids).condition('contactMechTypeEnumId','CmtEmailAddress').conditionDate('fromDate','thruDate',ec.user.nowTimestamp).orderBy('-fromDate').limit(1000).list().groupBy { it.partyId }
    def phones=ec.entity.find('mantle.party.contact.PartyContactMechTelecomNumber').condition('partyId','in',ids).conditionDate('fromDate','thruDate',ec.user.nowTimestamp).orderBy('-fromDate').limit(1000).list().groupBy { it.partyId }
    def addresses=ec.entity.find('mantle.party.contact.PartyContactMechPostalAddress').condition('partyId','in',ids).conditionDate('fromDate','thruDate',ec.user.nowTimestamp).orderBy('-fromDate').limit(1000).list().groupBy { it.partyId }
    ids.each { id ->
        def address=addresses[id]?.first()
        rows[id]=[email:emails[id]?.first()?.infoString ?: '',phone:phones[id]?.first()?.contactNumber ?: '',address:address ? [address.address1,address.address2,address.city,address.postalCode].findAll { it }.join(', ') : '']
    }
    rows
}

def org = ec.entity.find('mantle.party.PartyDetail').condition('partyId',orgId).one()
def taxReg = call('zenith.tax.TaxServices.get#PartyTaxRegistration',[partyId:orgId])
def gstin = { v -> def text=v?.toString()?.trim(); text ==~ /[0-9]{2}[A-Z0-9]{13}/ ? text : '' }
def stateCode = { v -> def text=v?.toString()?.trim(); text ==~ /[0-9]{2}/ ? text : '' }
def supplierGstin = gstin(taxReg?.registrationNumber)
def supplierState = supplierGstin?.take(2) ?: stateCode(taxReg?.regionGeoId)
// Lookup failure must not disable the editor or turn an unknown price into a free item.
// Isolate optional read errors from the caller's transaction; writes always fail normally.
def optionalLookup = { String name, Map args ->
    ec.message.pushErrors()
    try {
        def value=ec.service.sync().name(name).parameters(args).requireNewTransaction(true).call()
        ec.message.hasError() ? [:] : value
    } catch (org.moqui.service.ServiceException ignored) { [:] }
    finally { ec.message.clearErrors();ec.message.popErrors() }
}
def lineEditReason = { invoice ->
    if(ec.entity.find('mantle.order.OrderItemBilling').condition('invoiceId',invoice.invoiceId).limit(1).count())
        return 'This invoice is linked to an order. Continue in its original Sales order invoice workflow to preserve billing links.'
    def items=ec.entity.find('mantle.account.invoice.InvoiceItem').condition('invoiceId',invoice.invoiceId).limit(5001).list()
    if(items.any { it.itemTypeEnumId!='ItemProduct' || it.parentItemSeqId || it.parentInvoiceId || it.parentInvoiceItemSeqId })
        return 'This invoice contains linked or adjustment lines. Continue in its original invoice workflow.'
    ''
}
def paymentsFor = { inv -> ec.entity.find('mantle.account.payment.Payment').condition('forInvoiceId',inv.invoiceId).condition('toPartyId',orgId).condition('statusId','not-in',['PmntCancelled','PmntVoid','PmntDeclined']).limit(500).list() }
def customerMap=[:],posMap=[:],shopMap=[:]
def prepareRecords = { invoices ->
    def ids=invoices.collect { it.invoiceId },buyers=invoices.collect { it.toPartyId }.findAll { it } as Set,shops=invoices.collect { it.facilityId }.findAll { it } as Set
    customerMap=buyers ? ec.entity.find('mantle.party.PartyDetail').condition('partyId','in',buyers).limit(buyers.size()).list().collectEntries { [(it.partyId):it] } : [:]
    posMap=ids ? ec.entity.find('zenith.erp.pos.PosTransaction').condition('organizationPartyId',orgId).condition('linkedInvoiceId','in',ids).limit(ids.size()).list().collectEntries { [(it.linkedInvoiceId):it] } : [:]
    shopMap=shops ? ec.entity.find('mantle.facility.Facility').condition('ownerPartyId',orgId).condition('facilityId','in',shops).limit(shops.size()).list().collectEntries { [(it.facilityId):it] } : [:]
}

def posFor = { inv -> ec.entity.find('zenith.erp.pos.PosTransaction').condition('organizationPartyId',orgId).condition('linkedInvoiceId',inv.invoiceId).one() }
def record = { invoiceValue, boolean detail ->
    def inv=invoiceValue.getMap()
    def meta = readJson(inv.salesWorkspaceJson)
    def customer = customerMap[inv.toPartyId]
    def pos = posMap[inv.invoiceId]
    def total = r((inv.invoiceTotal ?: 0)+(inv.roundOffAmount ?: 0))
    def applied = r(inv.appliedPaymentsTotal)
    def eventRows = detail ? ec.entity.find('zenith.erp.sales.InvoiceWorkspaceEvent').condition('organizationPartyId',orgId).condition('invoiceId',inv.invoiceId).orderBy('-eventDate,-eventId').limit(500).list() : []
    def lineMetadata=(meta.lines ?: []).collectEntries { [(it.key):it] }
    def paymentMethods=eventRows.findAll { it.paymentId != null }.collectEntries { [(it.paymentId):it.paymentMethod] }
    def lines = detail ? ec.entity.find('mantle.account.invoice.InvoiceItem').condition('invoiceId',inv.invoiceId).orderBy('invoiceItemSeqId').limit(5000).list().collect { itemValue ->
        def item=itemValue.getMap()
        def extra = lineMetadata[item.invoiceItemSeqId] ?: [:]
        extra + [key:item.invoiceItemSeqId,product:item.productId ?: '',description:item.description ?: '',hsn:item.productTaxCode ?: item.hsnCode ?: '',
            qty:item.quantity ?: 1,rate:item.amount ?: 0,discount:item.discountPercent ?: 0,tax:(item.cgstRate ?: 0)+(item.sgstRate ?: 0)+(item.igstRate ?: 0),
            manualRate:true,manualBaseRate:((item.amount ?: 0)/(extra.unitFactor ?: 1)),unitId:extra.unitId ?: 'base',unitFactor:extra.unitFactor ?: 1,unitLabel:extra.unitLabel ?: 'Unit',salesMode:extra.salesMode ?: 'RETAIL',appliedMode:extra.salesMode ?: 'RETAIL',autoWholesale:false,
            savedTotal:r((item.taxableAmount != null ? item.taxableAmount : (item.quantity ?: 1)*(item.amount ?: 0))+(item.totalTaxAmount ?: 0))]
    } : []
    def ps = detail ? paymentsFor(inv).collect { payment -> [amount:payment.amount,method:paymentMethods[payment.paymentId] ?: [PiCash:'Cash',PiCreditCard:'Card',PiBankAccount:'Bank transfer',PiOther:'Other'][payment.paymentInstrumentEnumId] ?: 'Other',reference:payment.paymentRefNum ?: '',date:date(payment.effectiveDate)] } : []
    if (pos && detail) {
        def posPayments=ec.entity.find('zenith.erp.pos.PosPayment').condition('transactionId',pos.transactionId).limit(500).list()
        ps=posPayments.collect { [amount:it.amount,method:it.paymentMethod ?: '',reference:it.referenceNumber ?: it.digitalTransactionId ?: '',date:date(it.paymentDate)] }
        if (!applied) applied=r(posPayments.sum { it.amount ?: 0 } ?: 0)
    }
    def status = inv.statusId == 'InvoiceInProcess' ? 'OrderProposed' : inv.statusId == 'InvoiceCancelled' ? 'OrderCancelled' : 'OrderPlaced'
    def shop = shopMap[inv.facilityId]
    [id:inv.invoiceId,version:inv.lastUpdatedStamp?.time?.toString(),ref:inv.gstInvoiceNumber ?: inv.customInvoiceNumber ?: (detail && inv.statusId=='InvoiceInProcess' ? '' : inv.invoiceId),type:'INVOICE',status:status,actualStatus:inv.statusId,
        source:pos ? 'POS' : 'Sales',lineEditReason:detail ? lineEditReason(inv) : '',revision:1,customer:inv.toPartyId,customerSnapshot:(meta.customerSnapshot ?: [name:partyName(customer)]) + [gstin:gstin(inv.buyerGstin),state:stateCode(inv.placeOfSupplyStateCode) ?: gstin(inv.buyerGstin)?.take(2) ?: supplierState],
        currencyUomId:inv.currencyUomId,date:date(inv.invoiceDate),valid:date(inv.dueDate),docType:inv.documentType ?: 'Tax Invoice',facilityId:inv.facilityId ?: '',shop:shop?.facilityName ?: partyName(org),
        payment:meta.payment ?: '',freight:meta.freight ?: '',note:inv.invoiceMessage ?: '',meta:['supplier-gstin':gstin(inv.supplierGstin), 'place-supply':inv.placeOfSupplyStateCode ?: '', 'sez-supply':inv.isSezSupply=='Y','export-paid':inv.isWithPayment=='Y','lut-no':inv.lutBondNumber ?: '', 'shipping-no':inv.shippingBillNumber ?: '',irn:inv.einvoiceId ?: '',eway:inv.ewayBillId ?: '',transporter:inv.transporterId ?: '',vehicle:inv.vehicleNumber ?: '',docket:inv.lrNumber ?: ''],
        taxEnabled:meta.taxEnabled != false,rcm:inv.isReverseCharge=='Y',export:inv.isExport=='Y',printFormat:meta.printFormat ?: 'pdf',lines:lines,payments:ps,paidAmount:applied,
        cancellation:meta.cancellation,activity:eventRows.collect { [text:it.detail,time:it.eventDate?.toInstant()?.toString()] },loaded:detail,
        serverTotals:[gross:r((inv.totalTaxableAmount ?: total-(inv.totalTaxAmount ?: 0))+(detail ? lines.sum { r(it.qty*it.rate*it.discount/100) } ?: 0 : 0)),discount:detail ? lines.sum { r(it.qty*it.rate*it.discount/100) } ?: 0 : 0,taxable:r(inv.totalTaxableAmount ?: total-(inv.totalTaxAmount ?: 0)),cgst:r(inv.totalCgst),sgst:r(inv.totalSgst),igst:r(inv.totalIgst),total:total,units:detail ? lines.sum { it.qty } ?: 0 : 0,zero:!(inv.totalTaxAmount ?: 0),interstate:(inv.totalIgst ?: 0)>0,lines:lines.collect { [total:it.savedTotal] }]]
}
def ownedInvoice = { id, boolean lock ->
    def access=call('zenith.sales.SalesAccessServices.assert#RecordOrgAccess',[entityName:'mantle.account.invoice.Invoice',idField:'invoiceId',idValue:id ?: '__NONE__',orgField:'fromPartyId'])
    if (!access.allowed) return null
    def find=ec.entity.find('mantle.account.invoice.Invoice').condition('invoiceId',id ?: '__NONE__').condition('fromPartyId',orgId).condition('invoiceTypeEnumId','InvoiceSales')
    if (lock) find.forUpdate(true)
    // PK lookups may use a cached record: verify the returned owner and type as well.
    def value=find.one()
    value?.fromPartyId==orgId && value.invoiceTypeEnumId=='InvoiceSales' ? value : null
}
def event = { inv, String type, String text, String requestId, Map receipt=[:] ->
    call('create#zenith.erp.sales.InvoiceWorkspaceEvent',[organizationPartyId:orgId,invoiceId:inv.invoiceId,eventType:type,detail:text,eventDate:ec.user.nowTimestamp,operatorUserId:ec.user.userId,requestId:requestId]+receipt)
}
if (workspaceAction == 'read') {
    if (invoiceId) {
        def inv=ownedInvoice(invoiceId,false)
        if (!inv) { ec.message.addError('Invoice not found for your organization.'); return }
        prepareRecords([inv]);result=[record:record(inv,true)]; return
    }
    Map query=[:]
    try { query=queryJson ? readJson(queryJson) as Map : [:] } catch(Exception ignored) { query=[:] }
    def resource=query.resource ?: 'boot'
    if(!(resource in ['boot','register','products','customer'])){ec.message.addError('Unknown invoice lookup.');return}
    if(resource=='register' || resource=='boot') {
        def find=ec.entity.find('mantle.account.invoice.Invoice')
        find.makeEntityDynamicView().addMemberEntity('INV','mantle.account.invoice.Invoice',null,null,null).addAliasAll('INV',null).addAlias('INV','lastUpdatedStamp')
            .addMemberEntity('BUY','mantle.party.Organization','INV',true,[toPartyId:'partyId'])
            .addAlias('BUY','buyerOrgName','organizationName',null)
            .addMemberEntity('PERSON','mantle.party.Person','INV',true,[toPartyId:'partyId']).addAlias('PERSON','buyerFirstName','firstName',null).addAlias('PERSON','buyerLastName','lastName',null)
            .addMemberEntity('POS','zenith.erp.pos.PosTransaction','INV',true,[invoiceId:'linkedInvoiceId',fromPartyId:'organizationPartyId'])
            .addAlias('POS','posTransactionId','transactionId',null)
        find.condition('fromPartyId',orgId).condition('invoiceTypeEnumId','InvoiceSales')
        def cf=ec.entity.conditionFactory
        def like={field,value -> cf.makeCondition(field,EntityCondition.LIKE,'%'+value+'%').ignoreCase()}
        if(query.search) find.condition(cf.makeCondition(['gstInvoiceNumber','customInvoiceNumber','buyerOrgName','buyerFirstName','buyerLastName','buyerGstin'].collect { like(it,query.search.toString().take(100)) },EntityCondition.OR))
        if(query.ref)find.condition(like('gstInvoiceNumber',query.ref.toString().take(100)))
        if(query.customer)find.condition('toPartyId',query.customer)
        if(query.status=='OrderProposed')find.condition('statusId','InvoiceInProcess')
        if(query.status=='OrderCancelled')find.condition('statusId','InvoiceCancelled')
        if(query.status=='OrderPlaced')find.condition('statusId','not-in',['InvoiceInProcess','InvoiceCancelled'])
        if(query.source=='POS')find.condition('posTransactionId','not-equals',null)
        if(query.source=='Sales')find.condition('posTransactionId',null)
        ['from','to'].each { key ->
            if(query[key]) {
                def day
                try {day=java.time.LocalDate.parse(query[key].toString())}catch(Exception ignored){day=java.time.LocalDate.now()}
                find.condition('invoiceDate',key=='from' ? 'greater-equals':'less',Timestamp.valueOf((key=='to' ? day.plusDays(1):day).toString()+' 00:00:00'))
            }
        }
        def count=find.count()
        def requestedLimit
        try{requestedLimit=query.pageSize as Integer}catch(Exception ignored){requestedLimit=10}
        def limit=[10,20,50,100].contains(requestedLimit) ? requestedLimit : 10
        def page
        try {page=Math.max(1,Math.min((query.page ?: 1) as int,Math.max(1,Math.ceil(count/(double)limit) as int)))}catch(Exception ignored){page=1}
        def sort=[ref:'gstInvoiceNumber',date:'invoiceDate',total:'invoiceTotal'][query.sort] ?: 'invoiceDate'
        def rows=find.orderBy((query.direction==1 ? '':'-')+sort+',-lastUpdatedStamp,-invoiceId').offset((page-1)*limit).limit(limit).list()
        prepareRecords(rows)
        result=[records:rows.collect {record(it,false)},recordCount:count,page:page,pageSize:limit]
        if(resource=='register')return
    }
    def customerFind=ec.entity.find('mantle.party.PartyDetailAndRole').condition('ownerPartyId',orgId).condition('roleTypeId','Customer').distinct(true)
    if(query.customerId)customerFind.condition('partyId',query.customerId)
    def customerRows=resource in ['boot','customer'] ? customerFind.orderBy('organizationName,firstName,partyId').limit(100).list() : []
    def contacts=contactDetails(customerRows.collect {it.partyId})
    def customers=customerRows.collectEntries { p ->
        def reg=optionalLookup('zenith.tax.TaxServices.get#PartyTaxRegistration',[partyId:p.partyId,countryGeoId:'IND',registrationTypeEnumId:'TrtGstin'])
        [(p.partyId):([name:partyName(p),gstin:gstin(reg?.registrationNumber),state:gstin(reg?.registrationNumber)?.take(2) ?: stateCode(reg?.regionGeoId) ?: supplierState]+(contacts[p.partyId] ?: [:]))]
    }
    if(resource=='customer'){result=[customers:customers];return}
    def products=ec.entity.find('mantle.product.Product').condition('ownerPartyId',orgId)
    if(query.productIds instanceof List)products.condition('productId','in',query.productIds.take(500) ?: ['__NONE__'])
    if(query.term){def cf=ec.entity.conditionFactory;products.condition(cf.makeCondition(['productName','pseudoId','barcode'].collect {cf.makeCondition(it,EntityCondition.LIKE,'%'+query.term.toString().take(100)+'%').ignoreCase()},EntityCondition.OR))}
    def productRows=products.orderBy('productName,productId').limit(query.productIds instanceof List ? 500 : 25).list().collect { it.getMap() }
    def ids=productRows.collect {it.productId},slabIds=productRows.collect {it.gstSlabId}.findAll {it} as Set,uomIds=productRows.collect {it.amountUomId}.findAll {it} as Set
    def slabs=slabIds ? ec.entity.find('zenith.erp.india.IndiaGstSlab').condition('gstSlabId','in',slabIds).limit(slabIds.size()).list().collectEntries {[(it.gstSlabId):it]} : [:]
    def uoms=uomIds ? ec.entity.find('moqui.basic.Uom').condition('uomId','in',uomIds).limit(uomIds.size()).list().collectEntries {[(it.uomId):it]} : [:]
    def modeRows=ec.entity.find('zenith.erp.pos.PosSalesMode').condition('organizationPartyId',orgId).condition('isActive','Y').limit(100).list()
    def modeIds=modeRows.collectEntries {[(it.salesModeId):((it.modeCode ?: it.modeName ?: '').toUpperCase())]}
    def priceRows=ids ? ec.entity.find('zenith.erp.pos.PosProductModePrice').condition('organizationPartyId',orgId).condition('productId','in',ids).limit(2500).list().groupBy {it.productId} : [:]
    def memberships=ids ? ec.entity.find('mantle.product.category.ProductCategoryMember').condition('productId','in',ids).conditionDate('fromDate','thruDate',ec.user.nowTimestamp).orderBy('productCategoryId').limit(2500).list().groupBy {it.productId} : [:]
    def categoryIds=memberships.values().flatten().collect {it.productCategoryId} as Set
    def categories=categoryIds ? ec.entity.find('mantle.product.category.ProductCategory').condition('productCategoryId','in',categoryIds).limit(categoryIds.size()).list().collectEntries {[(it.productCategoryId):it]} : [:]
    def assets=ids ? ec.entity.find('mantle.product.asset.Asset').condition('ownerPartyId',orgId).condition('productId','in',ids).limit(10001).list() : []
    boolean stockComplete=assets.size()<=10000
    def assetsByProduct=stockComplete ? assets.groupBy {it.productId} : [:]
    def lotIds=assets.collect {it.lotId}.findAll {it} as Set
    def lots=lotIds ? ec.entity.find('mantle.product.asset.Lot').condition('lotId','in',lotIds).limit(lotIds.size()).list().collectEntries {[(it.lotId):it]} : [:]
    def groups=[['all','All products']]+categories.values().collect { [it.productCategoryId,it.categoryName ?: it.productCategoryId] }
    def catalog=productRows.collect { p ->
        def prices=optionalLookup('zenith.pricing.PricingServices.calculate#Price',[organizationPartyId:orgId,productId:p.productId,quantity:1,currencyUomId:'INR'])
        def uom=uoms[p.amountUomId],slab=slabs[p.gstSlabId],stocks=[:],serials=[],batches=[:]
        (assetsByProduct[p.productId] ?: []).each { asset ->
            def id=asset.facilityId ?: 'unassigned',values=stocks[id] ?: [free:0,onHand:0,reserved:0]
            values.free+=(asset.availableToPromiseTotal ?: 0);values.onHand+=(asset.quantityOnHandTotal ?: 0);stocks[id]=values
            if(asset.serialNumber)serials.add([number:asset.serialNumber,location:id,status:(asset.availableToPromiseTotal ?: 0)>0 ? 'Available':'Unavailable'])
            if(asset.lotId){def lot=lots[asset.lotId],batch=batches[asset.lotId] ?: [id:asset.lotId,code:lot?.getMap()?.lotNumber ?: asset.lotId,location:id,qty:0,expiry:date(lot?.getMap()?.expireDate)];batch.qty+=(asset.availableToPromiseTotal ?: 0);batches[asset.lotId]=batch}
        }
        def modePrices=(priceRows[p.productId] ?: []).collectEntries {[(modeIds[it.salesModeId]):it]}
        def retail=modePrices.RETAIL ?: modePrices.RTL,wholesale=modePrices.WHOLESALE ?: modePrices.WSL,custom=modePrices.CUSTOM ?: modePrices.EMPLOYEE
        def membership=memberships[p.productId]?.first(),category=membership ? categories[membership.productCategoryId] : null
        [id:p.productId,name:p.productName ?: p.productId,description:p.description ?: '',code:p.pseudoId ?: p.productId,barcode:p.barcode ?: '',group:category?.productCategoryId ?: 'all',type:p.productTypeEnumId ?: '',brand:'',price:prices.unitPrice,mrp:retail?.price != null ? retail.price : prices.unitPrice,wholesale:wholesale?.price,custom:custom?.price,threshold:wholesale?.thresholdQty ?: 0,tax:slab?.gstRate ?: 0,hsn:p.hsnCode ?: p.sacCode ?: '',baseUnit:uom?.abbreviation ?: 'Unit',units:[[id:'base',label:uom?.abbreviation ?: 'Unit',factor:1]],reorder:p.minimumStockLevel ?: 0,stock:stocks ?: null,batches:batches.values().toList(),serials:serials,stockComplete:stockComplete]
    }
    if(resource=='products'){result=[catalog:catalog,groups:groups];return}
    def shops=ec.entity.find('mantle.facility.Facility').condition('ownerPartyId',orgId).condition('facilityTypeEnumId','FcTpRetailStore').orderBy('facilityName,facilityId').limit(500).list().collect { [id:it.facilityId,name:it.facilityName] }
    result+=( [organizationId:orgId,userId:ec.user.userId,companyName:partyName(org),supplierState:supplierState,supplierGstin:supplierGstin,canWrite:permission.canWrite==true,customers:customers,catalog:catalog,groups:groups,shops:shops,activeShopId:ec.user.getPreference('ACTIVE_SHOP') ?: ''] )
    return
}
if (!permission.canWrite) { ec.message.addError('You have read-only access to Sales invoices.'); return }
if (!(workspaceAction in ['save','finalize','cancel','payment'])) { ec.message.addError('Unknown invoice action.'); return }
Map data
try { data=readJson(payloadJson) as Map } catch (Exception ignored) { ec.message.addError('Invalid invoice request.'); return }
def inv=data.id ? ownedInvoice(data.id,true) : null
if (data.id && !inv) { ec.message.addError('Invoice not found for your organization.'); return }
if (inv && data.version != inv.lastUpdatedStamp?.time?.toString()) { ec.message.addError('This invoice changed in another window. Reload it before continuing.'); return }
if (inv && posFor(inv)) { ec.message.addError('Use the original POS void, return or payment workflow for this invoice.'); return }
if (workspaceAction in ['save','finalize']) {
    if (inv && inv.statusId!='InvoiceInProcess') { ec.message.addError('Issued or cancelled invoices are read-only. Use a credit or debit note.'); return }
    if(inv) {def reason=lineEditReason(inv);if(reason){ec.message.addError(reason);return}}
    def customer=ec.entity.find('mantle.party.Party').condition('partyId',data.customer ?: '__NONE__').condition('ownerPartyId',orgId).one()
    if (!customer || customer.ownerPartyId!=orgId || !ec.entity.find('mantle.party.PartyRole').condition('partyId',data.customer).condition('roleTypeId','Customer').one()) { ec.message.addError('Choose a customer from your organization.'); return }
    if (!(data.docType in ['Tax Invoice','Bill of Supply','Export Invoice'])) { ec.message.addError('Choose a valid invoice type.'); return }
    Timestamp invoiceDate, dueDate
    try { invoiceDate=Timestamp.valueOf(data.date+' 00:00:00');dueDate=data.valid ? Timestamp.valueOf(data.valid+' 00:00:00') : null } catch (Exception ignored) { ec.message.addError('Choose valid invoice and due dates.'); return }
    if (dueDate && dueDate.before(invoiceDate)) { ec.message.addError('Due date must be on or after the invoice date.'); return }
    def shop=data.facilityId ? ec.entity.find('mantle.facility.Facility').condition('facilityId',data.facilityId).condition('ownerPartyId',orgId).condition('facilityTypeEnumId','FcTpRetailStore').one() : null
    if (data.facilityId && (!shop || shop.ownerPartyId!=orgId || shop.facilityTypeEnumId!='FcTpRetailStore')) { ec.message.addError('Choose a shop from your organization.'); return }
    if (!(data.lines instanceof List) || data.lines.size()>500) { ec.message.addError('An invoice supports up to 500 lines.'); return }
    if (workspaceAction=='finalize' && !data.lines) { ec.message.addError('Add an item before finalizing.'); return }
    def productIds=data.lines.collect {it.product}.findAll {it} as Set
    def productsById=productIds ? ec.entity.find('mantle.product.Product').condition('ownerPartyId',orgId).condition('productId','in',productIds).limit(productIds.size()).list().collectEntries {[(it.productId):it]} : [:]
    def checked=[]
    for (line in data.lines) {
        def p=productsById[line.product]
        if (line.product && !p) { ec.message.addError('Choose products from your organization.'); return }
        if (!line.product && !line.description?.trim()) { ec.message.addError('Enter a description for custom items.'); return }
        def values=call('zenith.sales.SalesLineServices.validate#LineInput',[quantity:line.qty,unitAmount:line.rate,discountPercent:line.discount,taxPercentage:line.tax])
        if (!values.valid || ec.message.hasError()) return
        if (![0,5,12,18,28].any { values.taxPercentageValue.compareTo(new BigDecimal(it))==0 }) { ec.message.addError('Choose a supported GST rate.'); return }
        checked.add([input:line,values:values,product:p])
    }
    // Serialize document-number checks in this organization, then save all lines atomically.
    ec.entity.find('mantle.party.Party').condition('partyId',orgId).forUpdate(true).one()
    def ref=data.ref?.trim()
    def cf=ec.entity.conditionFactory
    def duplicateFind=ec.entity.find('mantle.account.invoice.Invoice').condition('fromPartyId',orgId).condition(cf.makeCondition([cf.makeCondition('gstInvoiceNumber',EntityCondition.EQUALS,ref),cf.makeCondition('customInvoiceNumber',EntityCondition.EQUALS,ref)],EntityCondition.OR))
    if(inv)duplicateFind.condition('invoiceId','not-equals',inv.invoiceId)
    def duplicates=ref ? duplicateFind.limit(1).list() : []
    if (duplicates) { ec.message.addError('Invoice number already exists in your organization.'); return }
    if (!inv) {
        def created=call('create#mantle.account.invoice.Invoice',[fromPartyId:orgId,toPartyId:data.customer,invoiceDate:invoiceDate,currencyUomId:'INR',invoiceTypeEnumId:'InvoiceSales',statusId:'InvoiceInProcess'])
        if (ec.message.hasError()) return
        inv=ownedInvoice(created.invoiceId,true)
    }
    def fy=call('zenith.base.LocalizationServices.get#FinancialYearDates',[organizationPartyId:orgId,referenceDate:invoiceDate])
    if(ec.message.hasError())return
    def start=ec.l10n.format(fy.fyStartDate,'yy'),end=ec.l10n.format(fy.fyEndDate,'yy')
    def financialYearPrefix=start+(start!=end ? '-'+end : '')
    if(!ref)ref='INV/'+financialYearPrefix+'/'+inv.invoiceId
    if(workspaceAction=='finalize' && !ref?.trim()){ec.message.addError('Assign an invoice number before finalizing.');return}
    def meta=data.meta instanceof Map ? data.meta : [:]
    def buyerGstin=data.customerSnapshot?.gstin?.trim() ?: ''
    def typedSeller=meta['supplier-gstin']?.toString()?.trim() ?: ''
    if(typedSeller && !gstin(typedSeller) && typedSeller!=inv.supplierGstin){ec.message.addError('Enter a valid supplier GSTIN or leave it blank.');return}
    def sellerGstin=typedSeller ? gstin(typedSeller) : supplierGstin
    if(buyerGstin && !gstin(buyerGstin)){ec.message.addError('Enter a valid customer GSTIN or leave it blank.');return}
    def typedState=meta['place-supply']?.toString()?.trim()
    if(typedState && !stateCode(typedState)){ec.message.addError('Choose a valid place of supply state.');return}
    def state=typedState ?: buyerGstin.take(2) ?: stateCode(data.customerSnapshot?.state) ?: supplierState
    def origin=sellerGstin.take(2) ?: supplierState
        boolean taxOff=data.taxEnabled==false || data.docType=='Bill of Supply' || data.rcm==true || ((data.export==true || data.docType=='Export Invoice' || meta['sez-supply']==true) && meta['export-paid']!=true)
    def updates=[invoiceId:inv.invoiceId,toPartyId:data.customer,invoiceDate:invoiceDate,dueDate:dueDate,gstInvoiceNumber:ref,financialYearPrefix:financialYearPrefix,documentType:data.docType,facilityId:data.facilityId ?: null,invoiceMessage:data.note ?: '',buyerGstin:buyerGstin,supplierGstin:sellerGstin,supplierStateCode:origin,placeOfSupplyStateCode:state,isReverseCharge:data.rcm ? 'Y':'N',isExport:(data.export || data.docType=='Export Invoice') ? 'Y':'N',isSezSupply:meta['sez-supply'] ? 'Y':'N',isWithPayment:meta['export-paid'] ? 'Y':'N',lutBondNumber:meta['lut-no'],shippingBillNumber:meta['shipping-no'],einvoiceId:meta.irn,ewayBillId:meta.eway,transporterId:meta.transporter,vehicleNumber:meta.vehicle,lrNumber:meta.docket]
    call('update#mantle.account.invoice.Invoice',updates)
    ec.entity.find('zenith.erp.tax.TaxLineDetail').condition('referenceType','InvoiceItem').condition('referenceId',inv.invoiceId).list().each { it.delete() }
    ec.entity.find('mantle.account.invoice.InvoiceItem').condition('invoiceId',inv.invoiceId).list().each { it.delete() }
    def savedLines=[]
    checked.eachWithIndex { row, index ->
        def l=row.input,v=row.values
        def gross=r(v.quantityValue*v.unitAmountValue),discount=r(gross*v.discountPercentValue/100),taxable=r(gross-discount),gst=taxOff ? 0 : v.taxPercentageValue
        // Supply the selected rate; refresh#DraftInvoiceTaxes calculates the stored split below.
        def id=String.format('%05d',index+1)
        call('create#mantle.account.invoice.InvoiceItem',[invoiceId:inv.invoiceId,invoiceItemSeqId:id,itemTypeEnumId:'ItemProduct',productId:l.product ?: null,description:l.description ?: row.product?.productName,quantity:v.quantityValue,amount:v.unitAmountValue,productTaxCode:l.hsn ?: '',discountPercent:v.discountPercentValue,discountAmount:discount,taxableAmount:taxable,totalTaxAmount:0,cgstRate:0,sgstRate:0,igstRate:gst,cgstAmount:0,sgstAmount:0,igstAmount:0])
        savedLines.add([key:id,unitId:l.unitId ?: 'base',unitLabel:l.unitLabel ?: 'Unit',unitFactor:l.unitFactor ?: 1,salesMode:l.salesMode ?: 'RETAIL',tax:l.tax])
    }
    def stored=[payment:data.payment ?: '',freight:data.freight ?: '',taxEnabled:data.taxEnabled!=false,printFormat:data.printFormat=='thermal' ? 'thermal':'pdf',customerSnapshot:data.customerSnapshot,lines:savedLines]
    call('update#mantle.account.invoice.Invoice',[invoiceId:inv.invoiceId,salesWorkspaceJson:JsonOutput.toJson(stored)])
    call('zenith.sales.SalesLineServices.refresh#DraftInvoiceTaxes',[invoiceId:inv.invoiceId])
    if (ec.message.hasError()) return
    inv=ownedInvoice(inv.invoiceId,true)
    if (workspaceAction=='finalize') {
        if (r(inv.invoiceTotal)<=0) { ec.message.addError('Invoice total must be greater than zero before finalizing.'); return }
        call('update#mantle.account.invoice.Invoice',[invoiceId:inv.invoiceId,statusId:'InvoiceFinalized'])
    }
    event(inv,workspaceAction,workspaceAction=='finalize' ? 'Invoice finalized' : 'Invoice draft saved',null)
} else {
    if (!inv || inv.statusId=='InvoiceCancelled') { ec.message.addError('This invoice is already cancelled or unavailable.'); return }
    if (workspaceAction=='cancel') {
        if ((inv.appliedPaymentsTotal ?: 0)>0 || paymentsFor(inv)) { ec.message.addError('Payment recorded: use the credit note/refund workflow.'); return }
        if (!(inv.statusId in ['InvoiceInProcess','InvoiceFinalized'])) { ec.message.addError('This invoice cannot be cancelled in its current state.'); return }
        def reason=data.reason?.trim()
        if (!reason || reason.length()>500) { ec.message.addError('Enter a cancellation reason of up to 500 characters.'); return }
        def meta=readJson(inv.salesWorkspaceJson)
        meta.cancellation=[reason:reason,time:ec.user.nowTimestamp.toInstant().toString()]
        // Preserve the numbered financial record and original totals for audit.
        def statusInfo=call('mantle.account.InvoiceServices.get#InvoiceBasicInfo',[invoiceId:inv.invoiceId,activeOrgId:orgId])
        if(ec.message.hasError())return
        def flow=statusInfo.statusFlowId ?: 'Default'
        if(!ec.entity.find('moqui.basic.StatusFlowTransition').condition('statusFlowId',flow).condition('statusId',inv.statusId).condition('toStatusId','InvoiceCancelled').one()) {
            ec.message.addError('Cancellation is unavailable in this invoice status flow.');return
        }
        call('update#mantle.account.invoice.Invoice',[invoiceId:inv.invoiceId,statusId:'InvoiceCancelled',unpaidTotal:0,salesWorkspaceJson:JsonOutput.toJson(meta)])
        if(ec.message.hasError())return
        event(inv,'cancel','Invoice cancelled: '+reason,null)
    } else {
        if (!(inv.statusId in ['InvoiceFinalized','InvoiceSent','InvoiceAcked','InvoiceApproved'])) { ec.message.addError('Finalize this invoice before recording payment.'); return }
        def methods=[Cash:'PiCash',Card:'PiCreditCard',UPI:'PiOther','Bank transfer':'PiBankAccount',Other:'PiOther']
        if (!methods.containsKey(data.method) || !data.requestId) { ec.message.addError('Choose a payment method and retry from the payment dialog.'); return }
        if (ec.entity.find('zenith.erp.sales.InvoiceWorkspaceEvent').condition('organizationPartyId',orgId).condition('invoiceId',inv.invoiceId).condition('requestId',data.requestId).one()) { prepareRecords([inv]);result=[record:record(inv,true)];return }
        BigDecimal payment
        try { payment=r(new BigDecimal(data.amount.toString())) } catch (Exception ignored) { ec.message.addError('Enter a valid payment amount.'); return }
        def due=call('zenith.sales.SalesLineServices.get#InvoicePayable',[invoiceId:inv.invoiceId]).payableAmount
        if (payment<=0 || payment>due) { ec.message.addError('Payment must be positive and no greater than the outstanding balance.'); return }
        def receipt=call('create#mantle.account.payment.Payment',[fromPartyId:inv.toPartyId,toPartyId:orgId,forInvoiceId:inv.invoiceId,paymentTypeEnumId:'PtInvoicePayment',paymentInstrumentEnumId:methods[data.method],amount:payment,amountUomId:inv.currencyUomId,effectiveDate:ec.user.nowTimestamp,paymentRefNum:data.reference ?: '',statusId:'PmntPromised'])
        inv.appliedPaymentsTotal=r((inv.appliedPaymentsTotal ?: 0)+payment);inv.unpaidTotal=r(due-payment)
        if (inv.unpaidTotal==0) inv.statusId='InvoicePmtRecvd'
        inv.update();event(inv,'payment','Payment recorded: '+data.method+' '+payment,data.requestId,[paymentId:receipt.paymentId,paymentMethod:data.method])
    }
}
if (!ec.message.hasError()) {def saved=ownedInvoice(inv.invoiceId,false);prepareRecords([saved]);result=[record:record(saved,true)]}
