import groovy.json.JsonOutput
import org.moqui.entity.EntityCondition
import org.moqui.util.MNode
import groovy.xml.XmlSlurper

assert System.getProperty('stock.value.qa.disposable') == 'true'
assert ec.user.username == 'purchase.pricing.qa'
int checks = 0
def check = { boolean ok, String label -> assert ok:label; checks++; println 'PASS '+label }
def tools = ec.resource.script('component://zenith-erp-inventory/script/StockValuation.groovy',null)
def scripts = { String path -> MNode.parseText(path,new File(path).text).first('actions').children('script')*.text }
def evaluate = { String source, Map values ->
    def binding = new Binding([ec:ec]+values)
    new GroovyShell(binding).evaluate(source)
    binding
}
def call = { name, values=[:] ->
    ec.message.clearAll()
    def result = ec.service.sync().name(name).parameters(values).call()
    check(!ec.message.hasError(),name+': '+ec.message.errorsString)
    result
}
def assetSnapshot = { -> ec.entity.find('mantle.product.asset.Asset').condition('assetId','in',fixture.assetIds)
    .orderBy('assetId').list().collect { it.getMap().toString() } }
def issuedSnapshot = { -> ec.entity.find('mantle.account.invoice.Invoice').condition('invoiceId','in',['PP_QA_ISSUED','PP_QA_SALES_CONTROL'])
    .orderBy('invoiceId').list().collect { it.getMap().toString() } }
def originalAssets = assetSnapshot(), originalIssued = issuedSnapshot()
def stockRows = { String facility=null ->
    def query = ec.entity.find('zenith.erp.inventory.StockByFacilityView').condition('ownerPartyId',fixture.org)
        .condition('assetOwnerPartyId',fixture.org).condition('assetTypeEnumId','AstTpInventory')
    if (facility) query.condition('facilityId',facility)
    query.list()
}
def levelsSource = scripts('component/zenith-erp-inventory/screen/zenith/inventory/Inventory/StockLevels.xml').find { it.contains('stockValueByRow =') }
def levels = { String facility=null -> evaluate(levelsSource,[_stockOrgId:fixture.org,_stockFac:facility,allStock:stockRows(facility)]) }
def dashboardSource = scripts('component/zenith-erp-inventory/screen/zenith/inventory/Inventory/InventoryDashboard.xml')[0]
def start = dashboardSource.indexOf('// ----- Stock value + units in hand')
def end = dashboardSource.indexOf('// ----- Stock by Warehouse',start)
assert start >= 0 && end > start
def dashboard = { String facility=null, String selectedOrg=fixture.org ->
    new GroovyShell(new Binding([ec:ec,ef:ec.entity,orgId:selectedOrg,_activeShop:facility])).evaluate(
        'import org.moqui.entity.EntityCondition\n'+dashboardSource.substring(start,end)+'\nreturn [value:stockValue,units:totalUnits,warehouses:_facVal]')
}
// EditFacility's script is nested under its existing access guard.
def facilitySource = MNode.parseText('facility',new File('component/zenith-erp-inventory/screen/zenith/inventory/EditFacility.xml').text)
    .first('actions').first('if').first('script').text
def productSource = MNode.parseText('product',new File('component/zenith-erp-inventory/screen/zenith/inventory/EditProduct.xml').text)
    .first('actions').first('if').children('script').find { it.text.contains('stockByStore =') }.text
def product = { id -> ec.entity.find('mantle.product.Product').condition('productId',id).one() }

check(tools.priceOf([purchasePrice:50G,mrpAmount:100G]) == [rate:50G,basis:'cost'],'purchase price takes precedence')
check(tools.priceOf([purchasePrice:0G,mrpAmount:100G]) == [rate:0G,basis:'cost'],'explicit zero purchase price does not fall back')
check(tools.priceOf([purchasePrice:null,mrpAmount:100G]) == [rate:100G,basis:'MRP'],'blank purchase price falls back to product MRP')
check(tools.priceOf([purchasePrice:null,mrpAmount:0G]) == [rate:0G,basis:'MRP'],'zero MRP remains a valid fallback')
check(tools.priceOf([purchasePrice:null,mrpAmount:null]) == [rate:0G,basis:'unvalued'],'missing prices show unvalued zero')
check(tools.priceOf([purchasePrice:-1G,mrpAmount:100G]).rate == 100G,'invalid legacy negative cost cannot create negative stock value')
check(tools.priceOf([purchasePrice:null,mrpAmount:100G],[valuationRate:80G,acquireCost:70G]).rate == 80G,'recorded lot cost precedes MRP when purchase price is missing')
check(tools.priceOf([purchasePrice:null,mrpAmount:100G],[valuationRate:null,acquireCost:70G]).rate == 70G,'acquisition cost is retained when valuation rate is unavailable')
check(tools.priceOf([purchasePrice:null,mrpAmount:100G],[valuationRate:0G,acquireCost:70G]).rate == 0G,'explicit zero receipt cost is retained')
check(tools.priceOf(null,[valuationRate:11G]).rate == 11G,'owned legacy lot can be valued without accessing foreign product metadata')
check(tools.loadProducts(fixture.org,fixture.productIds).keySet() == (fixture.productIds.findAll { !it.endsWith('FOREIGN') } as Set),'batched lookup excludes another organization')
check(tools.loadProducts('__NO_ORGANIZATION__',fixture.productIds).isEmpty(),'missing active organization fails closed')

def initialLevels = levels()
check(initialLevels.getVariable('sumValue') == fixture.total,'Stock Levels total matches stored quantity times purchase/MRP price')
check(initialLevels.getVariable('stockValueByRow')['STV_QA_COST|STV_QA_STORE_A|'] == 250G,'Stock Levels row uses purchase cost instead of lot cost')
check(!initialLevels.getVariable('stockValueByRow').keySet().any { it.startsWith('STV_QA_FOREIGN|') },'owned asset with a foreign product cannot leak into totals')
check(initialLevels.getVariable('sumQoh') == 18G,'foreign product and foreign assets are excluded from Stock Levels quantity view')
check(levels(fixture.facilityIds[0]).getVariable('sumValue') == fixture.storeA,'warehouse A stock-value scope')
check(levels(fixture.facilityIds[1]).getVariable('sumValue') == fixture.storeB,'warehouse B stock-value scope')
def dash = dashboard()
check(dash.value == fixture.total && dash.units == 18G,'dashboard stock value and positive units')
check(dash.warehouses[fixture.facilityIds[0]] == fixture.storeA && dash.warehouses[fixture.facilityIds[1]] == fixture.storeB,'warehouse breakdown uses the same calculation')
check(dash.warehouses['__none__'] == 50G,'facility-less opening stock remains valued')
check(dashboard(fixture.facilityIds[0]).value == fixture.storeA,'dashboard warehouse filter remains effective')
def posSource = scripts('component/zenith-erp-pos/screen/zenith/pos/Pos/Stock/StockList.xml').find { it.contains('invValueStr =') }
def posStart = posSource.indexOf('def stockValuation ='), posEnd = posSource.indexOf('def pct =',posStart)
check(new GroovyShell(new Binding([ec:ec,_stockAccess:[organizationPartyId:fixture.org]])).evaluate(
    posSource.substring(posStart,posEnd)+'\nreturn invValue') == fixture.total,'POS stock KPI uses the same positive owned inventory and cost policy')
def aiSource = new XmlSlurper().parse(new File('component/zenith-erp-base/service/zenith/base/AiServices.xml')).'**'
    .find { it.name() == 'script' && it.text().contains('BigDecimal stockValue = 0.0G') }.text()
def aiStart = aiSource.indexOf('BigDecimal stockValue = 0.0G'), aiEnd = aiSource.indexOf('def topDemand =',aiStart)
check(new GroovyShell(new Binding([ec:ec,orgId:fixture.org])).evaluate(aiSource.substring(aiStart,aiEnd)+'\nreturn stockValue') == fixture.total,
    'Copilot stock context matches the same database total without calling an external model')
def facility = ec.entity.find('mantle.facility.Facility').condition('facilityId',fixture.facilityIds[0]).one()
def facilityResult = evaluate(facilitySource,[facilityId:facility.facilityId,facility:facility])
check(facilityResult.getVariable('totalValuation') == fixture.storeA,'warehouse details total matches dashboard and stock levels')
def costProduct = product('STV_QA_COST')
def productResult = evaluate(productSource,[product:costProduct,productId:costProduct.productId,productImage:null,
    stockList:ec.entity.find('zenith.erp.inventory.StockByFacilityView').condition('productId',costProduct.productId).condition('assetOwnerPartyId',fixture.org).list()])
check(productResult.getVariable('totalStockValue') == 400G,'product detail stock total includes both stores and opening stock')

def aging = call('zenith.inventory.InventoryReportServices.get#StockAgingAbc')
check(aging.totalValue == fixture.total,'stock-aging total matches stock dashboard')
check(aging.mrpValue == 300G,'aging MRP fallback share includes only missing purchase prices')
check(aging.itemList.find { it.productId == 'STV_QA_FRACTION' }.value == 1.01G,'fractional stock is not rounded once per lot')
check(aging.itemList.find { it.productId == 'STV_QA_ZERO' }.value == 0G,'free-cost inventory remains zero in aging')
check(call('zenith.inventory.InventoryReportServices.get#StockAgingAbc',[facilityId:fixture.facilityIds[0]]).totalValue == fixture.storeA,'stock-aging warehouse scope')
def expiry = call('zenith.inventory.InventoryServices.get#ExpiryRisk',[organizationPartyId:fixture.org,withinDays:'90'])
check(expiry.totalExpiryValue == fixture.total,'expiry risk total matches the shared stock value')
def expiryCost = expiry.expiringAssets.find { it.assetId == 'STV_QA_COST_A' }
check(expiryCost.value == 250G && expiryCost.valueBasis == 'cost','expiry risk labels product purchase cost correctly')
check(expiryCost.valuationRate == 80G,'receipt editor retains its existing lot cost independently of stock display price')
check(expiry.expiringAssets.find { it.assetId == 'STV_QA_MRP' }.valueBasis == 'MRP','expiry MRP fallback basis is explicit')
check(expiry.expiringAssets.find { it.assetId == 'STV_QA_EMPTY' }.valueBasis == 'unvalued','no-price expiry stock remains unvalued')
call('zenith.inventory.InventoryAlertServices.send#ExpiryAlerts',[organizationPartyId:fixture.org,dryRun:true])
check(assetSnapshot() == originalAssets && issuedSnapshot() == originalIssued,'all valuation reads leave stock costs, quantities and issued invoice controls unchanged')

call('update#mantle.product.Product',[productId:'STV_QA_COST',purchasePrice:75G])
check(levels().getVariable('sumValue') == 901.01G && dashboard().value == 901.01G,'saved purchase-price changes appear immediately without changing stock quantities')
check(call('zenith.inventory.InventoryReportServices.get#StockAgingAbc').totalValue == 901.01G,'aging immediately uses the updated product cost')
check(call('zenith.inventory.InventoryServices.get#ExpiryRisk',[organizationPartyId:fixture.org,withinDays:'90']).totalExpiryValue == 901.01G,'expiry risk immediately uses the updated product cost')
call('update#mantle.product.Product',[productId:'STV_QA_COST',purchasePrice:50G])
check(assetSnapshot() == originalAssets && issuedSnapshot() == originalIssued,'product price edits do not rewrite lot acquisition costs or issued records')

// Legacy catalog ownership must not erase physical units/value from the owning dashboard.
boolean legacyBegan = ec.transaction.begin()
def legacy = ec.entity.makeValue('mantle.product.asset.Asset').setAll([assetId:'STV_LEGACY_OWNED',
    productId:'STV_QA_FOREIGN',ownerPartyId:fixture.org,facilityId:fixture.facilityIds[0],
    assetTypeEnumId:'AstTpInventory',statusId:'AstAvailable',hasQuantity:'Y',valuationRate:80G,
    quantityOnHandTotal:100G,availableToPromiseTotal:100G]).create()
try {
    check(dashboard().units == 118G && dashboard().value == 8701.01G,'mismatched product owner preserves owned asset units and lot value without foreign prices')
    def foreignProduct = ec.entity.find('mantle.product.Product').condition('productId','STV_QA_FOREIGN').useCache(false).one()
    foreignProduct.set('ownerPartyId',null).update()
    try {
        check(dashboard().units == 118G && dashboard().value == 8701.01G,'null product owner preserves owned stock using receipt cost')
        check(!tools.loadProducts(fixture.org,['STV_QA_FOREIGN']),'legacy ownership test does not load unowned catalog metadata')
    } finally { foreignProduct.set('ownerPartyId',fixture.other).update() }
} finally { legacy.delete(); ec.transaction.commit(legacyBegan) }
boolean unownedBegan = ec.transaction.begin()
def unowned = ec.entity.makeValue('mantle.product.asset.Asset').setAll([assetId:'STV_LEGACY_UNOWNED',
    productId:'STV_QA_COST',assetTypeEnumId:'AstTpInventory',statusId:'AstAvailable',hasQuantity:'Y',
    valuationRate:11G,quantityOnHandTotal:3G,availableToPromiseTotal:3G]).create()
try {
    def missingOrg=dashboard(null,null)
    check(missingOrg.units==0G && missingOrg.value==0G,'missing active organization never reads unowned assets')
} finally { unowned.delete(); ec.transaction.commit(unownedBegan) }
check(assetSnapshot() == originalAssets,'legacy regression restores exact fixture quantities')

new GroovyShell(new Binding([ec:ec,check:check,tools:tools,fixture:fixture,call:call,dashboard:dashboard,levels:levels]))
    .evaluate(new File('docs/qa/stock-value-cost/verify-po-delta.groovy'))

def pageIds = (0..500).collect { 'STV_PAGE_'+it.toString().padLeft(4,'0') }
try {
    pageIds.each { id ->
        ec.entity.makeValue('mantle.product.Product').setAll([productId:id,ownerPartyId:fixture.org,productTypeEnumId:'PtAsset',productName:'Disposable paging '+id,purchasePrice:1G,mrpAmount:2G]).create()
        ec.entity.makeValue('mantle.product.asset.Asset').setAll([assetId:id,productId:id,ownerPartyId:fixture.org,assetTypeEnumId:'AstTpInventory',statusId:'AstAvailable',quantityOnHandTotal:1G,availableToPromiseTotal:1G,hasQuantity:'Y']).create()
    }
    def paged = tools.readAssets { -> ec.entity.find('mantle.product.asset.Asset').condition('ownerPartyId',fixture.org).condition('assetId','in',pageIds) }
    check(paged*.assetId == pageIds,'501 stock lots are paged without skipping or duplicating a row')
    def products = tools.loadProducts(fixture.org,pageIds)
    check(products.size() == 501 && products.keySet() == (pageIds as Set),'501 product prices are loaded across bounded batches')
} finally {
    pageIds.each { id -> ec.entity.find('mantle.product.asset.Asset').condition('assetId',id).one()?.delete() }
    pageIds.each { id -> ec.entity.find('mantle.product.Product').condition('productId',id).one()?.delete() }
}
check(ec.entity.find('mantle.product.Product').condition('productId','in',pageIds).count() == 0,'paging fixtures are purged by their exact IDs')
println JsonOutput.toJson([passed:true,checks:checks,total:fixture.total,stockAssetsUnchanged:assetSnapshot() == originalAssets,issuedControlsUnchanged:issuedSnapshot() == originalIssued])
