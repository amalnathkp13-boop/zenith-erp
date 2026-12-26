import groovy.json.JsonOutput
import groovy.json.JsonSlurper
import java.math.RoundingMode
import java.security.MessageDigest
import java.time.LocalDate

// Receipt and audit rows commit together. No product/master selling or purchase prices are changed.
def call = { String name, Map args=[:] -> ec.service.sync().name(name).parameters(args).call() }
call('zenith.purchase.OperationsServices.assert#PurchaseWrite')
def org = call('zenith.purchase.OperationsServices.get#PurchaseOrganization').organizationPartyId
if (ec.message.hasError() || !org) { ec.message.addError('Select an authorized purchasing company.'); return }
if (!(requestId?.toString() ==~ /[A-Za-z0-9-]{16,80}/)) { ec.message.addError('Reload this entry before receiving stock.'); return }
if (linesJson.toString().length() > 100000) { ec.message.addError('Receive at most 100 products in one entry.'); return }
call('zenith.purchase.OperationsServices.lock#PurchaseOrganization', [organizationPartyId:org])
if (ec.message.hasError()) return
call('zenith.purchase.OperationsServices.assert#PurchaseVendor', [organizationPartyId:org, vendorPartyId:vendorPartyId])
if (ec.message.hasError()) return
def locations = ec.entity.find('mantle.facility.Facility').condition('ownerPartyId',org).orderBy('facilityId').limit(1001).list()
if (!facilityId && locations.size()==1) facilityId=locations[0].facilityId
def facility = locations.find { it.facilityId==facilityId }
if (!facility) { ec.message.addError('Select a stock location from this company.'); return }
if (facility.assetInventoryLocRequire=='Y') { ec.message.addError('This location requires bin details. Use Inventory Receiving for this delivery.'); return }
def currency = ec.entity.find('zenith.erp.base.CompanySettings').condition('organizationPartyId',org)
        .condition('settingKey','CURRENCY_UOM_ID').one()?.settingValue ?: 'INR'
if (ec.entity.find('moqui.basic.Uom').condition('uomId',currency).one()?.uomTypeEnumId!='UT_CURRENCY_MEASURE') {
    ec.message.addError('Configure this company’s currency before receiving stock.'); return
}
def lines
try {
    lines = new JsonSlurper().parseText(linesJson.toString())
    if (!(lines instanceof List) || !lines || lines.size()>100) throw new IllegalArgumentException()
    def amount = { value, boolean positive ->
        def n = new BigDecimal(value.toString())
        if ((positive ? n<=0G : n<0G) || n.stripTrailingZeros().scale()>6 || n.precision()-n.scale()>12) throw new IllegalArgumentException()
        n.stripTrailingZeros().toPlainString()
    }
    lines=lines.collect { row ->
        if (!(row instanceof Map) || !row.productId || row.productId.toString().length()>60) throw new IllegalArgumentException()
        def batch=(row.batchNumber ?: '').toString().trim()
        if (batch.length()>60) throw new IllegalArgumentException()
        def date = { v -> v ? LocalDate.parse(v.toString()).toString() : '' }
        def mfg=date(row.manufacturingDate), expiry=date(row.expiryDate)
        if (mfg && expiry && expiry<mfg) throw new IllegalArgumentException()
        [productId:row.productId.toString(), quantity:amount(row.quantity,true), unitCost:amount(row.unitCost,false),
         batchNumber:batch, manufacturingDate:mfg, expiryDate:expiry]
    }
} catch(Exception invalid) { ec.message.addError('Choose products and enter positive quantities, non-negative unit costs (up to 6 decimals), and valid batch dates.'); return }
def previous = ec.entity.find('zenith.erp.purchase.DirectPurchase').condition('organizationPartyId',org).condition('requestId',requestId).useCache(false).one()
def today=ec.user.nowTimestamp.toInstant().atZone(ec.user.timeZone.toZoneId()).toLocalDate()
def invoiceDay,deliveryDay,freight,other,discount
String reference=(vendorInvoiceNumber ?: '').toString().trim(), memo=(notes ?: '').toString().trim()
try {
    if(reference.length()>50 || reference.any{Character.isISOControl(it as char)} || memo.length()>2000) throw new IllegalArgumentException()
    def documentDay={value,prior -> value ? LocalDate.parse(value.toString()) : prior ? prior.toLocalDate():today}
    invoiceDay=documentDay(invoiceDate,previous?.invoiceDate)
    deliveryDay=documentDay(deliveryDate,previous?.deliveryDate)
    if(deliveryDay>today){ec.message.addError('Delivery date cannot be in the future when adding received stock.');return}
    def money={value ->
        def n=new BigDecimal((value ?: '0').toString())
        if(n<0G || n.stripTrailingZeros().scale()>6 || n.precision()-n.scale()>12)throw new IllegalArgumentException()
        n
    }
    freight=money(freightAmount);other=money(otherChargesAmount);discount=money(discountAmount)
} catch(Exception invalid){ec.message.addError('Enter valid invoice/delivery dates, a bill number up to 50 characters, and non-negative extra costs.');return}
def hash = MessageDigest.getInstance('SHA-256').digest(JsonOutput.toJson([vendorPartyId:vendorPartyId,facilityId:facilityId,lines:lines,
        reference:reference,invoiceDate:invoiceDay.toString(),deliveryDate:deliveryDay.toString(),
        freight:freight.stripTrailingZeros().toPlainString(),other:other.stripTrailingZeros().toPlainString(),
        discount:discount.stripTrailingZeros().toPlainString(),notes:memo]).getBytes('UTF-8')).encodeHex().toString()
if (previous) {
    if (previous.requestHash!=hash) { ec.message.addError('This entry was already received with different details. Start a new entry.'); return }
    directPurchaseId=previous.directPurchaseId; duplicate=true; return
}
def ids=lines*.productId.unique().sort()
def products=ec.entity.find('mantle.product.Product').condition('ownerPartyId',org).condition('productId','in',ids)
        .orderBy('productId').forUpdate(true).useCache(false).list().collectEntries { [(it.productId):it] }
if (products.size()!=ids.size()) { ec.message.addError('Every product must belong to this company.'); return }
for (line in lines) {
    def p=products[line.productId]
    if (p.productTypeEnumId!='PtAsset' || p.inventoryTracked!='Y') { ec.message.addError('Choose stock-tracked inventory products. Enable stock tracking in Inventory first.'); return }
    if (p.enableSerialTracking=='Y') { ec.message.addError('Use Inventory Receiving for serial-numbered products.'); return }
    if (p.enableBatchTracking=='Y' && !line.batchNumber) { ec.message.addError('Enter the batch / lot for '+p.productName+'.'); return }
}
def subtotal=lines.sum { new BigDecimal(it.quantity)*new BigDecimal(it.unitCost) }.setScale(6,RoundingMode.HALF_UP)
if(discount>subtotal){ec.message.addError('Discount cannot be more than the products’ total.');return}
def total=(subtotal+freight+other-discount).setScale(6,RoundingMode.HALF_UP)
if (total.precision()-total.scale()>18) { ec.message.addError('This entry exceeds the supported receipt value.'); return }
// Share delivery costs/discount by buying value; use quantity for an all-zero-value delivery.
def weights=lines.collect{line -> subtotal>0G ? new BigDecimal(line.quantity)*new BigDecimal(line.unitCost):new BigDecimal(line.quantity)}
def weightTotal=weights.sum(), lastWeighted=(0..<lines.size()).findAll{weights[it]>0G}.last(), allocated=0G
lines.eachWithIndex{line,i ->
    def share=weights[i]==0G ? 0G : i==lastWeighted ? total-allocated : total.multiply(weights[i]).divide(weightTotal,6,RoundingMode.DOWN)
    allocated+=share
    line.stockUnitCost=share.divide(new BigDecimal(line.quantity),6,RoundingMode.HALF_UP)
}
def valued=lines.sum{it.stockUnitCost*new BigDecimal(it.quantity)}
if((valued-total).abs()>0.01G){ec.message.addError('Split this large delivery into smaller entries so extra costs can be shared accurately.');return}
if(reference){
    def fy=call('zenith.base.LocalizationServices.get#FinancialYearDates',[organizationPartyId:org,referenceDate:java.sql.Date.valueOf(invoiceDay)])
    if(ec.message.hasError())return
    def same=ec.entity.find('zenith.erp.purchase.DirectPurchase').condition('organizationPartyId',org).condition('vendorPartyId',vendorPartyId)
            .condition('invoiceDate','greater-equals',fy.fyStartDate).condition('invoiceDate','less-equals',fy.fyEndDate).useCache(false).list()
    if(same.any{reference.equalsIgnoreCase(it.vendorInvoiceNumber?.trim())}){ec.message.addError('This supplier invoice has already been received. Open its entry in Recent direct purchases.');return}
}
def stockReceived=deliveryDay==today ? ec.user.nowTimestamp : ec.l10n.parseTimestamp(deliveryDay.toString()+' 00:00:00','yyyy-MM-dd HH:mm:ss')
def header=call('create#zenith.erp.purchase.DirectPurchase', [organizationPartyId:org,vendorPartyId:vendorPartyId,facilityId:facilityId,
        requestId:requestId,requestHash:hash,receivedDate:ec.user.nowTimestamp,receivedByUserId:ec.user.userId,
        currencyUomId:currency,totalCost:total,lineCount:lines.size(),vendorInvoiceNumber:reference ?: null,
        invoiceDate:java.sql.Date.valueOf(invoiceDay),deliveryDate:java.sql.Date.valueOf(deliveryDay),
        subtotal:subtotal,freightAmount:freight,otherChargesAmount:other,discountAmount:discount,notes:memo ?: null])
if (ec.message.hasError()) return
directPurchaseId=header.directPurchaseId
int seq=0
for (line in lines) {
    def cost=line.stockUnitCost, qty=new BigDecimal(line.quantity)
    def acquired=call('create#mantle.product.asset.Asset', [productId:line.productId,facilityId:facilityId,ownerPartyId:org,
            assetTypeEnumId:'AstTpInventory',classEnumId:'AsClsInventory',statusId:'AstAvailable',hasQuantity:'Y',
            assetName:products[line.productId].productName,quantityOnHandTotal:0G,availableToPromiseTotal:0G,originalQuantity:qty,
            acquireCost:cost,valuationRate:cost,acquireCostUomId:currency,receivedDate:stockReceived,acquiredDate:stockReceived,
            batchNumber:line.batchNumber ?: null,
            manufacturingDate:line.manufacturingDate ? java.sql.Date.valueOf(line.manufacturingDate) : null,
            expiryDate:line.expiryDate ? java.sql.Date.valueOf(line.expiryDate) : null,
            manufacturedDate:line.manufacturingDate ? java.sql.Date.valueOf(line.manufacturingDate) : null,
            expectedEndOfLife:line.expiryDate ? java.sql.Date.valueOf(line.expiryDate) : null])
    if (ec.message.hasError()) return
    def receipt=call('create#mantle.product.receipt.AssetReceipt',[assetId:acquired.assetId,productId:line.productId,
            receivedByUserId:ec.user.userId,receivedDate:stockReceived,quantityAccepted:qty])
    if (ec.message.hasError()) return
    // The native immutable movement and its EECAs own stock/accounting updates, as in Inventory Receiving.
    call('create#mantle.product.asset.AssetDetail',[assetId:acquired.assetId,productId:line.productId,assetReceiptId:receipt.assetReceiptId,
            effectiveDate:stockReceived,quantityOnHandDiff:qty,availableToPromiseDiff:qty,unitCost:cost,
            description:'Direct purchase '+directPurchaseId])
    if (ec.message.hasError()) return
    call('create#zenith.erp.purchase.DirectPurchaseItem',[directPurchaseId:directPurchaseId,itemSeqId:String.format('%05d',++seq),
            productId:line.productId,productName:products[line.productId].productName,quantity:qty,unitPrice:new BigDecimal(line.unitCost),unitCost:cost,
            assetId:acquired.assetId,assetReceiptId:receipt.assetReceiptId])
    if (ec.message.hasError()) return
}
duplicate=false
