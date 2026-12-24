import groovy.json.JsonOutput

// Real direct-invoice receiving updates purchasePrice. Verify the display policy around it.
assert System.getProperty('stock.value.qa.disposable')=='true'
def nativeCall=binding.getVariable('call')
def invoiceId='STV_DIRECT_VALUATION', capturedAssets=[]
boolean began=ec.transaction.begin()
assert began:'Direct invoice proof requires its own disposable transaction'
try {
    assert !ec.entity.find('mantle.account.invoice.Invoice').condition('invoiceId',invoiceId).one()
    nativeCall('zenith.inventory.StockValuationServices.set#StockValuationPolicy',[usePurchasePrice:'N'])
    ec.entity.makeValue('mantle.account.invoice.Invoice').setAll([invoiceId:invoiceId,invoiceTypeEnumId:'InvoicePurchase',
        statusId:'InvoiceIncoming',fromPartyId:'PP_QA_VENDOR_A',toPartyId:fixture.org,currencyUomId:'INR',
        invoiceDate:ec.user.nowTimestamp,vendorInvoiceDate:ec.user.nowTimestamp,vendorInvoiceNumber:'STV-DIRECT-VALUATION',
        invoiceTotal:150G,unpaidTotal:150G]).create()
    ec.entity.makeValue('mantle.account.invoice.InvoiceItem').setAll([invoiceId:invoiceId,invoiceItemSeqId:'00001',
        itemTypeEnumId:'ItemInventory',productId:'STV_QA_COST',description:'Disposable direct valuation receipt',
        quantity:2G,amount:75G,taxableAmount:150G,totalTaxAmount:0G,isAdjustment:'N']).create()
    def before=current.dashboard().value
    def received=nativeCall('zenith.purchase.PurchaseInvoiceServices.receive#DirectPurchaseInvoice',[
        invoiceId:invoiceId,facilityId:fixture.facilityIds[0]])
    capturedAssets=ec.entity.find('mantle.product.receipt.AssetReceipt').condition('invoiceId',invoiceId).list()*.assetId
    check(received.receiptCount==1 && capturedAssets.size()==1,'direct purchase invoice creates one actual stock receipt')
    check(ec.entity.find('mantle.product.Product').condition('productId','STV_QA_COST').useCache(false).one().purchasePrice==75G,
        'direct receipt updates the existing product purchase-price field')
    def legacy=current.dashboard().value
    check(legacy==before+150G && current.levels().getVariable('sumValue')==legacy,
        'default-off direct receipt adds only the new stock value without repricing older lots')
    nativeCall('zenith.inventory.StockValuationServices.set#StockValuationPolicy',[usePurchasePrice:'Y'])
    def opted=current.dashboard().value
    check(opted==fixture.total+350G && current.levels().getVariable('sumValue')==opted,
        'explicit opt-in applies the updated product price to old and new on-hand lots')
    def retry=nativeCall('zenith.purchase.PurchaseInvoiceServices.receive#DirectPurchaseInvoice',[
        invoiceId:invoiceId,facilityId:fixture.facilityIds[0]])
    check(retry.alreadyReceived && current.dashboard().value==opted,'retrying direct invoice receipt does not add stock twice')
    def proof=[productionAccess:false,newQuantity:2,newReceiptCost:75,newStockValue:150,legacyBefore:before,
        legacyAfter:legacy,legacyIncrease:legacy-before,optedInAfter:opted,productPurchasePrice:75,idempotent:true]
    new File('tmp/stock-value-direct-invoice.json').text=JsonOutput.prettyPrint(JsonOutput.toJson(proof))
    println 'DIRECT_INVOICE '+JsonOutput.toJson(proof)
} finally { ec.transaction.rollback(began,'Discard direct invoice valuation proof',null) }
check(!ec.entity.find('mantle.account.invoice.Invoice').condition('invoiceId',invoiceId).one() &&
    ec.entity.find('mantle.product.asset.Asset').condition('assetId','in',capturedAssets).count()==0,
    'captured direct invoice and receipt asset IDs are absent after rollback')
