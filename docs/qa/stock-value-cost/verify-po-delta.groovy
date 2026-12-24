import groovy.json.JsonOutput

// Receive real disposable PO lines through the native receiving service, then compare
// the established receipt-cost basis with the revised current-stock display policy.
assert System.getProperty('stock.value.qa.disposable') == 'true'
def nativeCall=binding.getVariable('call')
def orderId='STV_DELTA_PO', ids=['STV_DELTA_COST','STV_DELTA_BLANK'], assets=[]
boolean began=ec.transaction.begin()
assert began:'PO proof requires its own disposable transaction'
try {
    assert !ec.entity.find('mantle.order.OrderHeader').condition('orderId',orderId).one()
    ids.eachWithIndex { id,n ->
        assert !ec.entity.find('mantle.product.Product').condition('productId',id).one()
        ec.entity.makeValue('mantle.product.Product').setAll([productId:id,pseudoId:id,ownerPartyId:fixture.org,
            productName:'Disposable PO valuation '+n,productTypeEnumId:'PtAsset',inventoryTracked:'Y',
            purchasePrice:n==0 ? 50G:null,mrpAmount:100G,amountUomId:'OTH_ea']).create()
    }
    ec.entity.makeValue('mantle.order.OrderHeader').setAll([orderId:orderId,statusId:'OrderApproved',
        documentType:'PURCHASE_ORDER',currencyUomId:'INR',entryDate:ec.user.nowTimestamp]).create()
    ec.entity.makeValue('mantle.order.OrderPart').setAll([orderId:orderId,orderPartSeqId:'01',
        customerPartyId:fixture.org,vendorPartyId:'PP_QA_VENDOR_A',statusId:'OrderApproved']).create()
    ids.eachWithIndex { id,n ->
        def seq='0000'+(n+1)
        ec.entity.makeValue('mantle.order.OrderItem').setAll([orderId:orderId,orderItemSeqId:seq,
            orderPartSeqId:'01',productId:id,quantity:2G,unitAmount:80G]).create()
        def result=nativeCall('zenith.inventory.ReceiptServices.receive#Stock',[orderId:orderId,orderItemSeqId:seq,
            facilityId:fixture.facilityIds[0],quantityAccepted:2G])
        assets.add(result.assetId)
    }
    def deltas=[]
    assets.eachWithIndex { assetId,n ->
        def asset=ec.entity.find('mantle.product.asset.Asset').condition('assetId',assetId).one()
        def product=ec.entity.find('mantle.product.Product').condition('productId',ids[n]).one()
        check(asset.acquireOrderId==orderId && asset.quantityOnHandTotal==2G && asset.valuationRate==80G,
            'native PO receipt retains its exact quantity and recorded cost')
        def before=asset.quantityOnHandTotal*asset.valuationRate
        def unchanged=asset.quantityOnHandTotal*tools.priceOf(product,asset).rate
        def after=asset.quantityOnHandTotal*tools.priceOf(product,asset,[purchasePriceFirst:true]).rate
        check(before==160G && unchanged==before,'default-off PO value remains equal to the received lot cost')
        check(after==(n==0 ? 100G:160G),'opt-in purchase price overrides cost; missing purchase price retains PO receipt value')
        deltas.add([caseName:n==0 ? 'purchase price present':'purchase price blank',quantity:asset.quantityOnHandTotal,
            purchasePrice:product.purchasePrice,receiptCost:asset.valuationRate,mrp:product.mrpAmount,before:before,defaultOff:unchanged,after:after,delta:after-before])
    }
    check(dashboard().value==fixture.total+260G && levels().getVariable('sumValue')==fixture.total+260G,
        'actual dashboard and Stock Levels include the revised PO values')
    nativeCall('zenith.inventory.StockValuationServices.set#StockValuationPolicy',[usePurchasePrice:'N'])
    check(dashboard().value==fixture.legacyTotal+320G && levels().getVariable('sumValue')==fixture.legacyTotal+320G,
        'turning opt-in off restores actual dashboard and Stock Levels to unchanged PO values')
    def report=[throwaway:true,productionAccess:false,rows:deltas,before:320,defaultOff:320,defaultOffDelta:0,optIn:260,optInDelta:-60]
    new File('tmp/stock-value-review-delta.json').text=JsonOutput.prettyPrint(JsonOutput.toJson(report))
    println 'PO_DELTA '+JsonOutput.toJson(report)
} finally {
    // Receipt ledger details are create-only. Roll back our entire disposable transaction
    // instead of weakening that invariant or forcing a delete through an FK/immutability guard.
    ec.transaction.rollback(began,'Discard disposable PO valuation proof',null)
}
check(ec.entity.find('mantle.product.asset.Asset').condition('assetId','in',assets).count()==0 &&
    !ec.entity.find('mantle.order.OrderHeader').condition('orderId',orderId).one(),'captured PO delta fixture IDs are absent after transaction rollback')
