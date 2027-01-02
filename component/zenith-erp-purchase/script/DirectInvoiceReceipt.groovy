import java.math.RoundingMode
import java.time.LocalDate

// One transaction owns invoice receipt, stock ledgers and the existing buying-price audit trail.
def call={ String name, Map args=[:] -> ec.service.sync().name(name).parameters(args).call() }
call('zenith.purchase.OperationsServices.assert#PurchaseWrite')
def org=call('zenith.purchase.OperationsServices.get#PurchaseOrganization').organizationPartyId
if(ec.message.hasError() || !org){ec.message.addError('Select an authorized buying organization.');return}
def vendorPartyId=ec.entity.find('mantle.account.invoice.Invoice').condition('invoiceId',invoiceId).useCache(false).one()?.fromPartyId
call('zenith.purchase.OperationsServices.lock#PurchaseOrganization',[organizationPartyId:org,vendorPartyId:vendorPartyId])
if(ec.message.hasError())return

def bill=ec.entity.find('mantle.account.invoice.Invoice').condition('invoiceId',invoiceId).forUpdate(true).useCache(false).one()
if(!bill || bill.invoiceTypeEnumId!='InvoicePurchase' || bill.toPartyId!=org){ec.message.addError('Purchase invoice not found in your organization.');return}
// This marker is committed atomically with every receipt/price write, including service-only invoices.
// Later payments, returns, product edits or approvals cannot turn a retry into another stock receipt.
if(bill.directPurchaseReceivedDate){
    receiptCount=ec.entity.find('mantle.product.receipt.AssetReceipt').condition('invoiceId',invoiceId).count() as int
    alreadyReceived=true;return
}

def workflow=call('zenith.purchase.PurchaseInvoiceServices.get#VendorBillWorkflow',[invoiceId:invoiceId])
if(ec.message.hasError())return
if(workflow.receiptFlow!='DIRECT' || workflow.hasOtherLinks){
    ec.message.addError('Use the existing PO / GRN / import or linked-invoice workflow for this invoice.');return
}

def lines=ec.entity.find('mantle.account.invoice.InvoiceItem').condition('invoiceId',invoiceId).orderBy('invoiceItemSeqId').limit(251).list()
if(!lines || lines.size()>250 || lines.any{it.itemTypeEnumId!='ItemInventory' || it.isAdjustment=='Y' || it.parentInvoiceItemSeqId || it.parentItemSeqId || it.assetId || it.overrideGlAccountId ||
        it.quantity==null || it.quantity<=0 || it.quantity>1000000000G || it.quantity.scale()>6 || it.amount==null || it.amount<0 || it.taxableAmount==null || it.taxableAmount<0}){
    ec.message.addError('Receive a direct invoice with 1–250 ordinary purchase lines.');return
}
def productIds=lines*.productId.findAll{it} as Set
// Lock products in a stable order so concurrent receipts cannot race serial numbers or price versions.
def products=productIds ? ec.entity.find('mantle.product.Product').condition('productId','in',productIds).condition('ownerPartyId',org)
    .orderBy('productId').forUpdate(true).useCache(false).limit(251).list().collectEntries{[(it.productId):it]} : [:]
if(products.size()!=productIds.size()){ec.message.addError('Every product must belong to the buying organization.');return}
def stockLines=lines.findAll{products[it.productId]?.productTypeEnumId=='PtAsset'}
def prior=ec.entity.find('mantle.product.receipt.AssetReceipt').condition('invoiceId',invoiceId).limit(1001).list()
if(prior.size()>1000){ec.message.addError('Use the original receipt workflow for this invoice.');return}
if(!(bill.statusId in ['InvoiceIncoming','InvoiceInProcess'])){
    ec.message.addError('This invoice is already submitted. Use its original receiving / returns workflow.');return
}
if(prior){ec.message.addError('This invoice already has receipt links. Reload it before continuing.');return}
def checked=call('zenith.purchase.VendorBillValidationServices.check#SupplierReference',[organizationPartyId:org,vendorPartyId:bill.fromPartyId,
    invoiceId:invoiceId,vendorInvoiceNumber:bill.vendorInvoiceNumber,invoiceDate:bill.invoiceDate,vendorInvoiceDate:bill.vendorInvoiceDate])
if(ec.message.hasError())return
if(!checked.reference){ec.message.addError('Set the supplier invoice number before receiving a direct purchase.');return}
def sameBill=call('zenith.purchase.DirectPurchaseServices.find#DirectPurchaseBill',[organizationPartyId:org,vendorPartyId:bill.fromPartyId,vendorInvoiceNumber:checked.reference,
    invoiceDate:bill.vendorInvoiceDate ?: java.sql.Date.valueOf(bill.invoiceDate.toInstant().atZone(ec.user.timeZone.toZoneId()).toLocalDate())])
if(ec.message.hasError())return
if(sameBill.directPurchaseId){ec.message.addError('The goods on this bill are already in stock from direct purchase '+sameBill.directPurchaseId+'. Save this bill as a draft instead.');return}
if(productIds && !call('zenith.base.SecurityServices.check#ModuleWriteAccess',[moduleId:'pricing']).canWrite){
    ec.message.addError('Updating purchase prices requires Pricing write access.');return
}
if(productIds){
    if(!call('zenith.base.SecurityServices.check#ModuleWriteAccess',[moduleId:'inventory']).canWrite){ec.message.addError('Receiving goods requires Inventory write access.');return}
}
if(stockLines){
    def facility=ec.entity.find('mantle.facility.Facility').condition('facilityId',facilityId).useCache(false).one()
    if(!facility || facility.ownerPartyId!=org){ec.message.addError('Choose a receiving warehouse from your organization.');return}
    if(facility.assetInventoryLocRequire=='Y'){ec.message.addError('This warehouse requires bin locations. Use the detailed Inventory receiving workflow.');return}
}
def details=receiptDetails instanceof Map ? receiptDetails : [:]
if(details.keySet().any{key->!lines.any{it.invoiceItemSeqId==key}}){ec.message.addError('Receipt details do not match this invoice.');return}
def prepared=[:],serials=[] as Set,totalReceipts=0
try{
    stockLines.each{line->
        def product=products[line.productId], d=details[line.invoiceItemSeqId] instanceof Map ? details[line.invoiceItemSeqId] : [:]
        def batch=(d.batchNumber ?: '').toString().trim()
        if(batch.length()>60 || (product.enableBatchTracking=='Y' && !batch))throw new IllegalArgumentException('Enter the batch / lot number for '+line.description+'.')
        def date={value->value ? java.sql.Date.valueOf(LocalDate.parse(value.toString())) : null}
        def mfg=date(d.manufacturingDate), expiry=date(d.expiryDate)
        if(mfg && expiry && expiry.before(mfg))throw new IllegalArgumentException('Expiry cannot precede manufacturing date.')
        def numbers=[]
        if(product.enableSerialTracking=='Y'){
            numbers=(d.serialNumbers ?: '').toString().split(/[\s,;]+/).findAll{it}
            if(line.quantity.stripTrailingZeros().scale()>0 || numbers.size()!=line.quantity || numbers.size()>1000 || numbers.any{it.length()>60})
                throw new IllegalArgumentException('Enter one serial number per received unit for '+line.description+'.')
            numbers.each{if(!serials.add(it.toLowerCase(Locale.ROOT)))throw new IllegalArgumentException('Serial numbers must be unique within this receipt.')}
        }
        totalReceipts+=numbers ? numbers.size():1
        prepared[line.invoiceItemSeqId]=[batch:batch,mfg:mfg,expiry:expiry,serials:numbers]
    }
    if(totalReceipts>1000)throw new IllegalArgumentException('Receive at most 1,000 serial-numbered units in one invoice.')
}catch(Exception invalid){ec.message.addError(invalid instanceof IllegalArgumentException ? invalid.message : 'Enter valid receipt dates and tracking details.');return}
if(serials && ec.entity.find('mantle.product.asset.Asset').condition('ownerPartyId',org).condition('serialNumber','in',serials).count()){
    ec.message.addError('One or more serial numbers are already recorded in your inventory.');return
}
// Product.purchasePrice is a company-currency reference; never store an unconverted foreign rate.
def baseCurrency=ec.entity.find('zenith.erp.base.CompanySettings').condition('organizationPartyId',org).condition('settingKey','CURRENCY_UOM_ID').one()?.settingValue ?: 'INR'
if(productIds && bill.currencyUomId!=baseCurrency){ec.message.addError('Use the detailed receiving workflow to convert this invoice to the company currency.');return}
// A price including GST is split exactly as in Direct Purchase; the saved taxable value carries the paise rounding of the bill.
def netValue={ line -> bill.pricesIncludeGst=='Y' ? line.quantity*line.amount*(100G-(line.discountPercent ?: 0G))/100G : line.taxableAmount ?: 0G }
// A shop that does not claim GST back keeps the GST it paid in the stock cost, as in Direct Purchase. A bill without the choice stays as before.
def gstInCost=bill.pricesIncludeGst in ['N','Y'] && bill.isReverseCharge!='Y' &&
    ec.entity.find('zenith.erp.base.CompanySettings').condition('organizationPartyId',org).condition('settingKey','SALES_WITH_GST').one()?.settingValue!='Y'
// The selected, bounded product set is the only set whose purchase price may change.
def prices=[:]
lines.each{line->if(line.productId){
    def value=prices[line.productId] ?: [quantity:0G,amount:0G]
    value.quantity+=line.quantity;value.amount+=netValue(line);prices[line.productId]=value
}}
if(prices){
    buyingPriceListId=call('zenith.pricing.PricingServices.get#DefaultPriceList',[organizationPartyId:org,buying:true,currencyUomId:bill.currencyUomId]).priceListId
    if(!buyingPriceListId)buyingPriceListId=call('zenith.pricing.PricingServices.create#PriceList',[
        organizationPartyId:org,priceListName:'Purchase prices',priceListTypeEnumId:'PltBuying',currencyUomId:bill.currencyUomId,isDefault:'Y',isActive:'Y']).priceListId
    if(ec.message.hasError())return
}
receiptCount=0
for(def line:stockLines){
    def d=prepared[line.invoiceItemSeqId], cost=(gstInCost ? line.taxableAmount+(line.totalTaxAmount ?: 0G) : netValue(line)).divide(line.quantity,6,RoundingMode.HALF_UP)
    for(def serial:(d.serials ?: [null])){
        def received=call('mantle.product.AssetServices.receive#Asset',[
            productId:line.productId,quantity:serial ? 1G:line.quantity,facilityId:facilityId,ownerPartyId:org,
            assetTypeEnumId:'AstTpInventory',classEnumId:'AsClsInventory',statusId:'AstAvailable',
            assetName:line.description,acquireCost:cost,valuationRate:cost,batchNumber:d.batch ?: null,
            manufacturingDate:d.mfg,expiryDate:d.expiry,manufacturedDate:d.mfg,expectedEndOfLife:d.expiry,serialNumber:serial])
        if(ec.message.hasError())return
        call('update#mantle.product.receipt.AssetReceipt',[assetReceiptId:received.assetReceiptId,invoiceId:invoiceId,invoiceItemSeqId:line.invoiceItemSeqId,itemDescription:line.description])
        // Mantle receives without an order; persist this invoice's currency and explicit zero-cost values.
        call('update#mantle.product.asset.Asset',[assetId:received.assetId,acquireCost:cost,valuationRate:cost,acquireCostUomId:bill.currencyUomId])
        if(serial)call('zenith.inventory.SerialTrackingServices.register#TrackedSerial',[productId:line.productId,serialNumber:serial,
            facilityId:facilityId,batchNumber:d.batch ?: null,supplierPartyId:bill.fromPartyId,notes:'Purchase invoice '+invoiceId])
        if(ec.message.hasError())return
        receiptCount++
    }
}
for(def entry:prices){
    def rate=entry.value.amount.divide(entry.value.quantity,6,RoundingMode.HALF_UP)
    call('zenith.pricing.PricingServices.set#PriceListItem',[priceListId:buyingPriceListId,productId:entry.key,unitPrice:rate,minQuantity:1G,
        priceTypeEnumId:'PtpFixed',changeReason:'Purchase invoice '+invoiceId+' / '+(bill.vendorInvoiceNumber ?: invoiceId)])
    if(ec.message.hasError())return
    call('update#mantle.product.Product',[productId:entry.key,purchasePrice:rate.setScale(2,RoundingMode.HALF_UP)])
    if(ec.message.hasError())return
}
call('zenith.purchase.PurchaseInvoiceServices.update#VendorBill',[invoiceId:invoiceId,updates:[statusId:'InvoiceReceived']])
if(!ec.message.hasError())call('update#mantle.account.invoice.Invoice',[invoiceId:invoiceId,directPurchaseReceivedDate:ec.user.nowTimestamp])
alreadyReceived=false
