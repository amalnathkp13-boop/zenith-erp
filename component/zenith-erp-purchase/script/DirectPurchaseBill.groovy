import java.math.RoundingMode

// The vendor's bill of one direct purchase: what the shop owes for goods that are already in stock.
// It runs after the stock is saved, in its own transaction, because saving a bill locks the company that tills also need.
def call={ String name, Map args=[:] -> ec.service.sync().name(name).parameters(args).call() }
call('zenith.purchase.OperationsServices.assert#PurchaseWrite')
def org=call('zenith.purchase.OperationsServices.get#PurchaseOrganization').organizationPartyId
if(ec.message.hasError() || !org){ec.message.addError('Select an authorized purchasing company.');return}
notes=[]
def entry=ec.entity.find('zenith.erp.purchase.DirectPurchase').condition('directPurchaseId',directPurchaseId).forUpdate(true).useCache(false).one()
if(!entry || entry.organizationPartyId!=org){ec.message.addError('Direct purchase not found in your company.');return}
def owed={ call('zenith.purchase.LinkedReturnServices.get#Reconciliation',[invoiceId:invoiceId]).netPayable ?: 0G }
if(entry.invoiceId){invoiceId=entry.invoiceId;due=owed();return}
if(entry.billPending=='N'){due=0G;return}
// Entries from before bills were saved here may already be billed or paid some other way.
if(entry.billPending!='Y'){ec.message.addError('This older entry was saved without a bill. Add its bill from the Purchase dashboard.');return}

def items=ec.entity.find('zenith.erp.purchase.DirectPurchaseItem').condition('directPurchaseId',directPurchaseId).orderBy('itemSeqId').useCache(false).list()
def products=ec.entity.find('mantle.product.Product').condition('ownerPartyId',org).condition('productId','in',items*.productId.unique()).list().collectEntries{[(it.productId):it]}
def slabIds=products.values()*.gstSlabId.findAll{it}.unique()
def slabs=slabIds ? ec.entity.find('zenith.erp.india.IndiaGstSlab').condition('gstSlabId','in',slabIds).list().collectEntries{[(it.gstSlabId):it]} : [:]
def entered=entry.pricesIncludeGst ?: 'X'
// On the bill, GST that a shop counts as cost is still GST added at the bottom.
def way=withoutGst ? 'X' : entered=='A' ? 'N' : entered
def lines=items.collect{ item ->
    def rate=item.gstRate ?: 0G, slab=slabs[products[item.productId]?.gstSlabId]
    // The price as it was typed, and the discount is taken off those prices.
    def typed=entered=='Y' ? item.enteredPrice : entered=='A' ? (item.enteredPrice*100G).divide(100G+rate,6,RoundingMode.HALF_UP) : item.unitPrice
    def price=!withoutGst ? (entered=='Y' ? item.unitPrice : typed) : entered=='N' ? (typed*(100G+rate)/100G).setScale(6,RoundingMode.HALF_UP) : entered=='A' ? item.enteredPrice : typed
    [item:item,gross:item.quantity*typed,price:price,rate:way=='X' ? 0G : rate,tax:way=='X' || !rate ? 0G : slab?.igstRate,
     known:way=='X' || !rate || (slab?.isActive=='Y' && slab.igstRate+(slab.cessRate ?: 0G)==rate)]
}
if(lines.any{!it.known}){gstBlocked=true;ec.message.addError('The GST rate of a product changed after this entry.');return}
def typedTotal=lines.sum{it.gross}, discount=entry.discountAmount ?: 0G
if(typedTotal-discount+(entry.freightAmount ?: 0G)+(entry.otherChargesAmount ?: 0G)<=0G){
    call('update#zenith.erp.purchase.DirectPurchase',[directPurchaseId:directPurchaseId,billPending:'N']);due=0G;return
}

def registered={ Map kind -> call('zenith.tax.TaxServices.get#PartyTaxRegistration',[partyId:entry.vendorPartyId]+kind)?.registrationNumber?.trim()?.toUpperCase(Locale.ROOT) }
def registration=registered([registrationTypeEnumId:'TrtGstin']) ?: registered([countryGeoId:'IND'])
def gstin=registration && call('zenith.india.GstServices.validate#Gstin',[gstin:registration]).isValid ? registration : null
if(ec.message.hasError())return
// GST is claimed back only where it was kept out of the stock cost, and only on a numbered bill of a registered vendor.
def claims=entry.currencyUomId=='INR' && entered in ['Y','N'], credit=claims && !withoutGst && gstin && entry.vendorInvoiceNumber
// Same order as receiving stock: vendor, then company. Do not lock products here: a till's sales invoice and a stock entry
// both hold the company row before they need a product, so holding products while waiting for the company deadlocks with them.
ec.entity.find('mantle.party.Party').condition('partyId',entry.vendorPartyId).forUpdate(true).useCache(false).disableAuthz().one()
call('zenith.purchase.OperationsServices.lock#PurchaseOrganization',[organizationPartyId:org])
if(ec.message.hasError())return
def billDay=ec.l10n.parseTimestamp(entry.invoiceDate.toString()+' 00:00:00','yyyy-MM-dd HH:mm:ss')
invoiceId=call('zenith.purchase.PurchaseServices.create#PurchaseInvoice',[organizationPartyId:org,vendorPartyId:entry.vendorPartyId,
    vendorInvoiceNumber:entry.vendorInvoiceNumber,invoiceDate:billDay,vendorInvoiceDate:entry.invoiceDate,currencyUomId:entry.currencyUomId,itcEligible:credit ? 'Y' : 'N'])?.invoiceId
if(ec.message.hasError())return
def details=gstin ? [supplierGstin:gstin] : [:]
if(entry.currencyUomId=='INR')details.pricesIncludeGst=way
if(details)call('zenith.purchase.PurchaseInvoiceServices.update#VendorBill',[invoiceId:invoiceId,updates:details])
if(ec.message.hasError())return
if(lines.any{it.tax}){
    call('zenith.purchase.VendorBillValidationServices.resolve#SupplyStates',[invoiceId:invoiceId])
    if(ec.message.hasError()){gstBlocked=true;return}
}
// The discount is shared over the lines in whole paise, so the bill adds up to the total on the screen.
def add={ Map line -> call('zenith.purchase.PurchaseInvoiceServices.add#VendorBillLine',[invoiceId:invoiceId]+line)?.invoiceItemSeqId }
def reached=0G, given=0G
for(line in lines){
    reached+=line.gross
    def upTo=typedTotal ? (discount*reached).divide(typedTotal,2,RoundingMode.HALF_UP) : 0G, share=upTo-given
    given=upTo
    def seq=add([productId:line.item.productId,hsnSacCode:products[line.item.productId]?.hsnCode,quantity:line.item.quantity,
        amount:line.price,taxPercentage:line.tax,discountPercent:line.gross ? (share*100G).divide(line.gross,12,RoundingMode.HALF_UP).min(100G) : 0G])
    if(ec.message.hasError())return
    call('update#mantle.product.receipt.AssetReceipt',[assetReceiptId:line.item.assetReceiptId,invoiceId:invoiceId,invoiceItemSeqId:seq,itemDescription:line.item.productName])
}
[['Freight',entry.freightAmount],['Other charges',entry.otherChargesAmount]].each{ name,amount -> if(amount && !ec.message.hasError())add([description:name,quantity:1G,amount:amount,taxPercentage:0G]) }
if(ec.message.hasError())return
call('update#mantle.account.invoice.Invoice',[invoiceId:invoiceId,invoiceMessage:('Direct purchase '+directPurchaseId+(entry.notes ? '\n'+entry.notes : '')).take(4000)])
call('zenith.purchase.PurchaseInvoiceServices.update#VendorBill',[invoiceId:invoiceId,updates:[statusId:'InvoiceReceived']])
if(ec.message.hasError())return
// The goods are in stock already, so this bill can never receive them again.
call('update#mantle.account.invoice.Invoice',[invoiceId:invoiceId,directPurchaseReceivedDate:ec.user.nowTimestamp])
call('update#zenith.erp.purchase.DirectPurchase',[directPurchaseId:directPurchaseId,invoiceId:invoiceId,billPending:'N'])
if(ec.message.hasError())return
if(claims && !credit)notes.add('GST credit is not counted, because '+(withoutGst ? 'the state of this vendor or of your company is not saved.' : !gstin ? 'this vendor has no valid GSTIN saved.' : 'there is no bill number.'))
due=owed()
