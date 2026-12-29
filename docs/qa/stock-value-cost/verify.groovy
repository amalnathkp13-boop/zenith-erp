import groovy.json.JsonOutput

assert System.getProperty('stock.value.qa.disposable')=='true'
assert ec.user.username=='purchase.pricing.qa'
int checks=0
def check={ boolean ok,String label -> assert ok:label; checks++; println 'PASS '+label }
def tools=ec.resource.script('component://zenith-erp-inventory/script/StockValuation.groovy',null)
def current=new GroovyShell(new Binding([ec:ec,fixture:fixture])).evaluate(new File('docs/qa/stock-value-cost/calculators.groovy'))
def call={ name,values=[:] ->
    ec.message.clearAll()
    def result=ec.service.sync().name(name).parameters(values).call()
    check(!ec.message.hasError(),name+': '+ec.message.errorsString)
    result
}
def setPolicy={ String value -> call('zenith.inventory.StockValuationServices.set#StockValuationPolicy',[usePurchasePrice:value]) }
def assets={ -> ec.entity.find('mantle.product.asset.Asset').condition('assetId','in',fixture.assetIds)
    .orderBy('assetId').useCache(false).list().collect { it.getMap().toString() } }
def issued={ -> ec.entity.find('mantle.account.invoice.Invoice').condition('invoiceId','in',['PP_QA_ISSUED','PP_QA_SALES_CONTROL'])
    .orderBy('invoiceId').list().collect { it.getMap().toString() } }
def originalAssets=assets(), originalIssued=issued()
check(tools.purchasePriceEnabled(fixture.org) && tools.purchasePriceEnabled(fixture.other),'companies without an override default to purchase price')
check(call('zenith.inventory.StockValuationServices.get#StockValuationPolicy').usePurchasePrice=='Y','native policy service defaults to purchase price')
check(current.levels().getVariable('sumValue')==fixture.total && current.product().getVariable('totalStockValue')==400G,'default values use the existing purchase-price calculator without enabling a setting')
boolean exampleBegan=ec.transaction.begin()
assert exampleBegan
try {
    ec.entity.find('mantle.product.Product').condition('productId','STV_QA_COST').useCache(false).one().setAll([purchasePrice:45G,mrpAmount:87G]).update()
    for (id in ['STV_QA_COST_A','STV_QA_COST_B','STV_QA_COST_NONE'])
        ec.entity.find('mantle.product.asset.Asset').condition('assetId',id).useCache(false).one().setAll([quantityOnHandTotal:id=='STV_QA_COST_A'?100G:0G,availableToPromiseTotal:id=='STV_QA_COST_A'?100G:0G]).update()
    check(current.levels().getVariable('stockValueByRow')['STV_QA_COST|STV_QA_STORE_A|']==4500G && current.product().getVariable('totalStockValue')==4500G,'100 units at purchase price 45 value at 4500 even with MRP 87 and a different receipt cost')
} finally { ec.transaction.rollback(exampleBegan,'Discard purchase-price arithmetic example',null) }
setPolicy('N')
check(!tools.purchasePriceEnabled('__NO_ORGANIZATION__'),'missing company cannot enable purchase-price valuation')
check(tools.priceOf([purchasePrice:50G,mrpAmount:100G],[valuationRate:80G]).rate==80G,'default policy ignores product purchase price')
check(tools.priceOf([purchasePrice:50G,mrpAmount:100G],[valuationRate:80G],[purchasePriceFirst:true]).rate==50G,'explicit opt-in prefers a positive purchase price')
check(tools.priceOf([purchasePrice:0G,mrpAmount:100G],[valuationRate:80G],[purchasePriceFirst:true]).rate==80G,'zero purchase price falls through to receipt cost')
check(tools.priceOf([purchasePrice:null,mrpAmount:100G],[valuationRate:0G,acquireCost:70G]).rate==70G,'zero valuation rate falls through to positive acquisition cost')
check(tools.priceOf([purchasePrice:null,mrpAmount:100G],[valuationRate:0G,acquireCost:0G]).rate==100G,'zero-filled costs retain the legacy inventory MRP fallback')
check(tools.priceOf([purchasePrice:null,mrpAmount:100G],[valuationRate:0G,acquireCost:0G,mrpAmount:120G],[purchasePriceFirst:true]).rate==120G,'opt-in zero-filled costs use lot MRP before product MRP')
check(tools.priceOf([mrpAmount:100G],[mrpAmount:120G],[lotMrp:true]).rate==120G,'Aging and Expiry retain lot MRP before product MRP')
check(tools.priceOf([mrpAmount:100G],[valuationRate:0G,mrpAmount:120G],[legacyZeroCost:true,lotMrp:true]).rate==0G,'default-off preserves the existing Expiry zero-cost rule')
check(tools.priceOf([mrpAmount:100G],[valuationRate:0G,mrpAmount:120G],[purchasePriceFirst:true,legacyZeroCost:true]).rate==120G,'opt-in never accepts the legacy Expiry zero as a usable cost')
check(tools.priceOf(null,[valuationRate:0G,mrpAmount:120G],[legacyZeroCost:true]).rate==120G,'missing owned metadata retains the owned lot MRP without foreign prices')
check(tools.priceOf([purchasePrice:-1G,mrpAmount:100G],[valuationRate:-1G,acquireCost:-2G],[purchasePriceFirst:true]).rate==100G,'negative legacy costs cannot create a negative value')
check(tools.priceOf([mrpAmount:null],[mrpAmount:null]).rate==0G,'missing all usable prices is unvalued')
check(tools.loadProducts(fixture.org,fixture.productIds).keySet()==(fixture.productIds.findAll { !it.endsWith('FOREIGN') } as Set),'batched catalog lookup remains owner scoped')

new GroovyShell(new Binding([ec:ec,fixture:fixture,current:current,check:check])).evaluate(new File('docs/qa/stock-value-cost/verify-equivalence.groovy'))
check(assets()==originalAssets && issued()==originalIssued,'equivalence matrix rolls back every changed lot and issued control')
def impact=call('zenith.inventory.StockValuationServices.get#StockValuationImpact')
check(impact.legacyValue==fixture.legacyTotal && impact.purchasePriceValue==fixture.total,'read-only impact preview matches legacy and opted-in stored-data totals')
check(impact.pricedProductCount==3 && impact.zeroCostLotCount==0 && impact.stockLotCount==8,'impact preview reports purchase-price and zero-filled-cost counts')
check(!tools.purchasePriceEnabled(fixture.org) && assets()==originalAssets,'impact preview does not change the policy or stock')

setPolicy('N')
check(!tools.purchasePriceEnabled(fixture.org),'explicit disabled setting retains legacy behavior')
ec.message.clearAll()
ec.service.sync().name('zenith.inventory.StockValuationServices.set#StockValuationPolicy').parameters([usePurchasePrice:'invalid']).call()
check(ec.message.hasError() && !tools.purchasePriceEnabled(fixture.org),'invalid policy does not enable valuation')
ec.message.clearAll()
try {
    ec.user.setPreference('ACTIVE_ORGANIZATION','__NO_ORGANIZATION__')
    ec.service.sync().name('zenith.inventory.StockValuationServices.set#StockValuationPolicy').parameters([usePurchasePrice:'Y']).call()
    check(ec.message.hasError(),'a missing company cannot be used to write a policy')
} finally { ec.user.setPreference('ACTIVE_ORGANIZATION',fixture.org); ec.message.clearAll() }
setPolicy('Y')
check(tools.purchasePriceEnabled(fixture.org) && tools.purchasePriceEnabled(fixture.other) && ec.entity.find('zenith.erp.base.CompanySettings').condition([organizationPartyId:fixture.other,settingKey:tools.policyKey]).count()==0,'changing one company leaves the other company default and settings unchanged')
check(current.dashboard().value==fixture.total && current.dashboard().units==18G,'opted-in dashboard uses the shared positive-cost policy')
check(current.levels().getVariable('sumValue')==fixture.total && current.levels().getVariable('sumQoh')==18G,'Stock Levels value and units match the database')
check(current.levels().getVariable('stockValueByRow')['STV_QA_COST|STV_QA_STORE_A|']==250G,'Stock Levels row uses positive product purchase price')
check(current.dashboard(fixture.facilityIds[0]).value==fixture.storeA,'warehouse selection retains its scope')
check(current.dashboard().warehouses['__none__']==50G,'facility-less stock remains valued')
check(current.facility().getVariable('totalValuation')==fixture.storeA,'warehouse details match dashboard cost')
check(current.product().getVariable('totalStockValue')==400G,'product stock details use opted-in purchase price')
check(current.pos()==fixture.total && current.copilot()==fixture.total,'POS and Copilot use the opted-in policy')
def aging=call('zenith.inventory.InventoryReportServices.get#StockAgingAbc')
check(aging.totalValue==fixture.total && aging.mrpValue==600G,'Aging retains lot-MRP fallback and full-precision opt-in totals')
check(aging.itemList.find { it.productId=='STV_QA_FRACTION' }.value==1.01G,'opt-in fractional stock rounds after aggregation')
check(aging.itemList.find { it.productId=='STV_QA_ZERO' }.value==320G,'zero purchase price does not erase the recorded receipt value')
def expiry=call('zenith.inventory.InventoryServices.get#ExpiryRisk',[organizationPartyId:fixture.org,withinDays:'90'])
check(expiry.totalExpiryValue==fixture.total,'Expiry Risk matches opted-in valuation')
check(expiry.expiringAssets.find { it.assetId=='STV_QA_COST_A' }.valuationRate==80G,'display valuation does not rewrite the receipt editor cost')
check(expiry.expiringAssets.find { it.assetId=='STV_QA_EMPTY' }.valueBasis=='MRP','Expiry keeps a lot-level MRP even when product MRP is missing')
call('zenith.inventory.InventoryAlertServices.send#ExpiryAlerts',[organizationPartyId:fixture.org,dryRun:true])
check(current.alerts().getVariable('alertValue')==fixture.total,'expiry alert values use the same opted-in rule')
check(assets()==originalAssets && issued()==originalIssued,'valuation reads leave stock and issued controls unchanged')
call('update#mantle.product.Product',[productId:'STV_QA_COST',purchasePrice:75G])
check(current.dashboard().value==fixture.total+200G && current.levels().getVariable('sumValue')==fixture.total+200G,'opted-in price edits immediately update display values')
setPolicy('N')
check(current.dashboard().value==fixture.legacyTotal,'disabling restores the legacy lot-cost total despite the changed purchase price')
call('update#mantle.product.Product',[productId:'STV_QA_COST',purchasePrice:50G])
setPolicy('Y')

def purchaseBaseline=current.totals()
setPolicy('N')
def legacyBaseline=current.totals()
setPolicy('Y')
boolean legacyBegan=ec.transaction.begin()
assert legacyBegan
try {
    def today=ec.user.nowTimestamp.toLocalDateTime().toLocalDate()
    ec.entity.makeValue('mantle.product.asset.Asset').setAll([assetId:'STV_LEGACY_OWNED',productId:'STV_QA_FOREIGN',
        ownerPartyId:fixture.org,facilityId:fixture.facilityIds[0],assetTypeEnumId:'AstTpInventory',statusId:'AstAvailable',
        hasQuantity:'Y',valuationRate:80G,quantityOnHandTotal:100G,availableToPromiseTotal:100G,
        receivedDate:ec.user.nowTimestamp,expiryDate:java.sql.Date.valueOf(today.plusDays(7)),mrpAmount:120G]).create()
    def assertLegacy={ String label,BigDecimal extra ->
        for(def enabled in [false,true]) {
            setPolicy(enabled?'Y':'N')
            def base=enabled?purchaseBaseline:legacyBaseline
            def actual=current.totals()
            actual.each { surface,value ->
                check((value as BigDecimal).compareTo((base[surface] as BigDecimal)+(surface=='product'?0G:extra))==0,
                    label+' '+surface+' retains owned value with opt-in '+enabled)
            }
            check(current.dashboard().units==118G && current.levels().getVariable('sumQoh')==118G,
                label+' retains physical units with opt-in '+enabled)
        }
        def legacyRow=current.facility().getVariable('stockList').find { it.productId=='STV_QA_FOREIGN' }
        check(legacyRow.productName=='Product details unavailable' && !legacyRow.productDetailsAvailable,
            label+' warehouse row reveals no foreign catalog metadata')
    }
    assertLegacy('mismatched catalog owner',8000G)
    ec.entity.find('mantle.product.Product').condition('productId','STV_QA_FOREIGN').useCache(false).one().set('ownerPartyId',null).update()
    assertLegacy('null catalog owner',8000G)
    ec.entity.find('mantle.product.asset.Asset').condition('assetId','STV_LEGACY_OWNED').useCache(false).one().setAll([valuationRate:0G,acquireCost:0G]).update()
    assertLegacy('zero-cost legacy owned lot with its own MRP',12000G)
    def legacyImpact=call('zenith.inventory.StockValuationServices.get#StockValuationImpact')
    check(legacyImpact.missingProductLotCount==1 && legacyImpact.zeroCostLotCount==1,'impact preview counts the unavailable owned lot and its two zero fields once')
} finally { ec.transaction.rollback(legacyBegan,'Discard legacy ownership proof',null) }
check(assets()==originalAssets,'legacy proof restores every fixture lot')

boolean unownedBegan=ec.transaction.begin()
assert unownedBegan
try {
    ec.entity.makeValue('mantle.product.asset.Asset').setAll([assetId:'STV_LEGACY_UNOWNED',productId:'STV_QA_COST',
        assetTypeEnumId:'AstTpInventory',statusId:'AstAvailable',hasQuantity:'Y',valuationRate:11G,
        quantityOnHandTotal:3G,availableToPromiseTotal:3G]).create()
    check(current.dashboard(null,null).units==0G && current.dashboard(null,null).value==0G,'missing company never reads ownerless assets')
} finally { ec.transaction.rollback(unownedBegan,'Discard ownerless asset proof',null) }

new GroovyShell(new Binding([ec:ec,fixture:fixture,tools:tools,check:check,call:call,dashboard:current.dashboard,levels:current.levels]))
    .evaluate(new File('docs/qa/stock-value-cost/verify-po-delta.groovy'))

new GroovyShell(new Binding([ec:ec,fixture:fixture,current:current,check:check,call:call]))
    .evaluate(new File('docs/qa/stock-value-cost/verify-direct-invoice.groovy'))

def pageIds=(0..500).collect { 'STV_PAGE_'+it.toString().padLeft(4,'0') }
boolean pageBegan=ec.transaction.begin()
assert pageBegan
try {
    pageIds.each { id ->
        ec.entity.makeValue('mantle.product.Product').setAll([productId:id,ownerPartyId:fixture.org,productTypeEnumId:'PtAsset',productName:'Disposable paging '+id,purchasePrice:1G,mrpAmount:2G]).create()
        ec.entity.makeValue('mantle.product.asset.Asset').setAll([assetId:id,productId:id,ownerPartyId:fixture.org,assetTypeEnumId:'AstTpInventory',statusId:'AstAvailable',quantityOnHandTotal:1G,availableToPromiseTotal:1G,hasQuantity:'Y']).create()
    }
    check(tools.readAssets { -> ec.entity.find('mantle.product.asset.Asset').condition('ownerPartyId',fixture.org).condition('assetId','in',pageIds) }*.assetId==pageIds,'501 lots use stable bounded pages')
    check(tools.loadProducts(fixture.org,pageIds).size()==501,'501 product prices use bounded owned batches')
} finally { ec.transaction.rollback(pageBegan,'Discard paging proof',null) }
check(ec.entity.find('mantle.product.Product').condition('productId','in',pageIds).count()==0,'paging fixture IDs are absent after rollback')
setPolicy('N')
check(assets()==originalAssets && issued()==originalIssued,'all workflows leave stored quantities, costs and issued controls unchanged')
println JsonOutput.toJson([passed:true,checks:checks,total:fixture.total,legacyTotal:fixture.legacyTotal,stockAssetsUnchanged:assets()==originalAssets,issuedControlsUnchanged:issued()==originalIssued])
