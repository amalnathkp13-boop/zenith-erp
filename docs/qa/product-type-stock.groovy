assert System.getProperty('pos.qa.disposable') == 'true'
ec.artifactExecution.disableAuthz();ec.user.internalLoginUser('john.doe')
int checks=0
def expect={boolean ok,String label -> assert ok:label;checks++;println 'PASS '+label}
def prefix='QA_TYPE_'+UUID.randomUUID().toString().take(8)
def runCase={String service,BigDecimal qoh,BigDecimal atp,boolean blocked ->
    def began=ec.transaction.begin(null)
    try {
        def id=prefix+checks
        ec.entity.makeValue('mantle.product.Product').setAll([productId:id,productName:'Disposable type guard',ownerPartyId:'POS_QA_A',productTypeEnumId:'PtAsset']).create()
        ec.entity.makeValue('mantle.product.asset.Asset').setAll([assetId:id,assetTypeEnumId:'AstTpInventory',productId:id,ownerPartyId:'POS_QA_A',facilityId:'POS_QA_A_FAC',hasQuantity:'Y',quantityOnHandTotal:qoh,availableToPromiseTotal:atp]).create()
        ec.message.clearAll()
        ec.service.sync().name('update#mantle.product.Product').parameters([productId:id,productName:'Disposable renamed product']).call()
        expect(!ec.message.hasError(),'unrelated product edit remains allowed')
        ec.service.sync().name(service).parameters([productId:id,productTypeEnumId:'PtService']).call()
        expect(ec.message.hasError()==blocked,service+' qoh='+qoh+' atp='+atp)
        if(blocked) expect(ec.message.validationErrors.any{it.field=='productTypeEnumId'},'field-specific conversion error')
        else expect(ec.entity.find('mantle.product.Product').condition('productId',id).one().productTypeEnumId=='PtService','zero-stock conversion saved')
    } finally {ec.message.clearAll();ec.transaction.rollback(began,'Disposable product type QA rollback',null)}
}
['update#mantle.product.Product','store#mantle.product.Product'].each { service ->
    [[1G,1G,true],[1G,0G,true],[0G,-1G,true],[-1G,-1G,true],[0G,0G,false]].each { c ->runCase(service,c[0],c[1],c[2]) }
}
expect(ec.entity.find('mantle.product.Product').condition('productId','like',prefix+'%').count()==0,'rolled-back fixture products absent')
println 'PRODUCT_TYPE_CHECKS_PASS '+checks
