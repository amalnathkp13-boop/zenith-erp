assert System.getProperty('pos.qa.disposable') == 'true'
ec.artifactExecution.disableAuthz();ec.user.internalLoginUser('john.doe');ec.user.setPreference('ACTIVE_ORGANIZATION','POS_QA_A')
int checks=0
def expect={ boolean ok,String label -> assert ok:label; checks++; println 'PASS '+label }
def assets=[]
def count={ec.entity.find('mantle.product.asset.Asset').condition('ownerPartyId','POS_QA_A').condition('productId','POS_QA_A_P18').count()}
try {
    def before=count()
    [null,'','   ','invalid','-1'].each { cost ->
        ec.message.clearAll()
        def result=ec.service.sync().name('zenith.inventory.ReceiptServices.receive#Stock').parameters([
            productId:'POS_QA_A_P18',facilityId:'POS_QA_A_FAC',quantityAccepted:'1',valuationRate:cost]).call()
        expect(ec.message.hasError()&&!result?.assetId,'reject missing or invalid cost '+cost)
        expect(count()==before,'invalid cost writes no stock')
    }
    ['0','1','1.25'].each { cost ->
        ec.message.clearAll()
        def began=ec.transaction.begin(null)
        try {
        def result=ec.service.sync().name('zenith.inventory.ReceiptServices.receive#Stock').parameters([
            productId:'POS_QA_A_P18',facilityId:'POS_QA_A_FAC',quantityAccepted:'1',valuationRate:cost]).call()
        if(result?.assetId)assets.add(result.assetId)
        expect(!ec.message.hasError()&&result?.assetId,'accept explicit valid cost '+cost)
        def asset=ec.entity.find('mantle.product.asset.Asset').condition('assetId',result.assetId).useCache(false).one()
        expect(asset.valuationRate==new BigDecimal(cost)&&asset.quantityOnHandTotal==1G,'persist exact cost and quantity')
        } finally { ec.transaction.rollback(began,'Disposable receipt QA rollback',null) }
    }
} finally {
    ec.message.clearAll()
    expect(!assets || ec.entity.find('mantle.product.asset.Asset').condition('assetId','in',assets).count()==0,'exact receipt fixtures removed')
}
println 'DIRECT_COST_CHECKS_PASS '+checks
