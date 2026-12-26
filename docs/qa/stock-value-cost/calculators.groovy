import org.moqui.util.MNode
import org.codehaus.groovy.runtime.InvokerHelper
import groovy.xml.XmlSlurper

// Execute the actual calculation blocks, from either this checkout or captured master.
def root = binding.hasVariable('sourceRoot') ? sourceRoot : new File('.')
def parse = { path -> MNode.parseText(path, new File(root,path).text) }
def scripts = { path -> parse(path).first('actions').children('script')*.text }
def compile = { String source ->
    def clazz = new GroovyClassLoader(this.class.classLoader).parseClass(source)
    return { Map values ->
        def b = new Binding([ec:ec] + values)
        InvokerHelper.createScript(clazz,b).run()
        b
    }
}
def section = { String source, String start, String end ->
    def from=source.indexOf(start), to=source.indexOf(end,from)
    assert from>=0 && to>from
    source.substring(from,to)
}
def rows = { String facility=null, String product=null ->
    def q=ec.entity.find('zenith.erp.inventory.StockByFacilityView')
        .condition('ownerPartyId',fixture.org).condition('assetOwnerPartyId',fixture.org)
        .condition('assetTypeEnumId','AstTpInventory')
    if(facility) q.condition('facilityId',facility)
    if(product) q.condition('productId',product)
    q.list()
}
def inventory='component/zenith-erp-inventory/'
def dashSource=scripts(inventory+'screen/zenith/inventory/Inventory/InventoryDashboard.xml')[0]
def dash=compile('import org.moqui.entity.EntityCondition\n'+section(dashSource,
    '// ----- Stock value + units in hand','// ----- Stock by Warehouse')+
    '\ndashboardResult=[value:stockValue,units:totalUnits,warehouses:_facVal]')
def levels=compile(scripts(inventory+'screen/zenith/inventory/Inventory/StockLevels.xml').find { it.contains('stockValueByRow =') })
def facility=compile(parse(inventory+'screen/zenith/inventory/EditFacility.xml').first('actions').first('if').first('script').text)
def product=compile(parse(inventory+'screen/zenith/inventory/EditProduct.xml').first('actions').first('if')
    .children('script').find { it.text.contains('stockByStore =') }.text)
def reportNode=parse(inventory+'service/zenith/inventory/InventoryReportServices.xml')
def aging=compile(reportNode.children('service').find { it.attribute('noun')=='StockAgingAbc' }.first('actions').first('script').text)
def expiry=compile(parse(inventory+'service/zenith/inventory/InventoryServices.xml').children('service')
    .find { it.attribute('noun')=='ExpiryRisk' }.first('actions').first('script').text)
def alertSource=parse(inventory+'service/zenith/inventory/InventoryAlertServices.xml').children('service')
    .find { it.attribute('noun')=='ExpiryAlerts' }.first('actions').first('script').text
def alertStart=alertSource.contains('def stockValuation =') ? 'def stockValuation =' : 'def _assets ='
def alerts=compile('alertValue=0G; alertCount=0\nfor (def _org : [organizationId]) {\n'+section(alertSource,alertStart,'// de-dupe')+
    '\nalertValue=_val; alertCount=_count\n}')
def posSource=scripts('component/zenith-erp-pos/screen/zenith/pos/Pos/Stock/StockList.xml').find { it.contains('invValueStr =') }
def pos=compile(section(posSource,posSource.contains('def stockValuation =') ? 'def stockValuation =' : 'def invValue =','def pct =')+'\nposValue=invValue')
def aiSource=new XmlSlurper().parse(new File(root,'component/zenith-erp-base/service/zenith/base/AiServices.xml'))
    .'**'.find { it.name()=='script' && it.text().contains('BigDecimal stockValue = 0.0G') }.text()
def ai=compile(section(aiSource,'BigDecimal stockValue = 0.0G','def topDemand =')+'\naiValue=stockValue')

def dashboard = { String facilityId=null, String orgId=fixture.org ->
    def b=dash([ef:ec.entity,orgId:orgId,_activeShop:facilityId])
    b.getVariable('dashboardResult')
}
def levelResult = { String facilityId=null -> levels([_stockOrgId:fixture.org,_stockFac:facilityId,allStock:rows(facilityId)]) }
def facilityResult = { String id=fixture.facilityIds[0] -> facility([facilityId:id,
    facility:ec.entity.find('mantle.facility.Facility').condition('facilityId',id).one(),stockList:rows(id)]) }
def productResult = { String id='STV_QA_COST' -> product([productId:id,productImage:null,
    product:ec.entity.find('mantle.product.Product').condition('productId',id).useCache(false).one(),stockList:rows(null,id)]) }
def agingResult = { -> aging([facilityId:null,abcClass:null,searchText:null]) }
def expiryResult = { -> expiry([scope:[organizationPartyId:fixture.org],organizationPartyId:fixture.org,
    searchText:null,withinDays:'90',categoryFilter:null,supplierFilter:null,daysBucket:null,orderByField:'expiryDate']) }
def alertResult = { -> alerts([organizationId:fixture.org,_thr:new java.sql.Timestamp(ec.user.nowTimestamp.time+90L*86400000L)]) }
def posValue = { -> pos([_stockAccess:[organizationPartyId:fixture.org],allStock:ec.entity.find('zenith.erp.inventory.ProductStockView')
    .condition('ownerPartyId',fixture.org).condition('productTypeEnumId','PtAsset').list()]).getVariable('posValue') }
def aiValue = { -> ai([orgId:fixture.org]).getVariable('aiValue') }
def totals = { -> [dashboard:dashboard().value,levels:levelResult().getVariable('sumValue'),
    facility:facilityResult().getVariable('totalValuation'),product:productResult().getVariable('totalStockValue'),
    aging:agingResult().getVariable('totalValue'),expiry:expiryResult().getVariable('totalExpiryValue'),
    alerts:alertResult().getVariable('alertValue'),pos:posValue(),copilot:aiValue()] }
return [dashboard:dashboard,levels:levelResult,facility:facilityResult,product:productResult,
    aging:agingResult,expiry:expiryResult,alerts:alertResult,pos:posValue,copilot:aiValue,totals:totals]
