import org.moqui.entity.EntityCondition.ComparisonOperator

if (!_salesOrgId) {
    ec.web.sendJsonResponse([])
    return
}
def term = ec.web.parameters.term?.toString()?.trim()?.take(120) ?: ''
def find = { String entity -> ec.entity.find(entity) }
def call = { String name, Map fields -> ec.service.sync().name(name).parameters(fields).call() }
def condition = ec.entity.conditionFactory
def contains = "%${term}%"
def match = { String field -> condition.makeCondition(field, ComparisonOperator.LIKE, contains).ignoreCase() }
if (ec.web.parameters.kind == 'customer') {
    def customers = find('mantle.party.PartyDetailAndRole').condition('ownerPartyId', _salesOrgId)
            .condition('roleTypeId', 'Customer').distinct(true).limit(25)
            .selectFields(['partyId','organizationName','firstName','lastName'])
    if (term) customers.condition(condition.makeCondition([match('partyId'), match('organizationName'),
        match('firstName'), match('lastName')], org.moqui.entity.EntityCondition.JoinOperator.OR))
    ec.web.sendJsonResponse(customers.orderBy('organizationName,firstName,lastName').list().collect {
        [id:it.partyId, name:it.organizationName ?: [it.firstName,it.lastName].findAll().join(' ') ?: it.partyId]
    })
    return
}

if (ec.web.parameters.kind == 'productDetail') {
    ec.resource.script('component://zenith-erp-sales/script/SalesWorkspaceProductDetail.groovy', null)
    return
}

def products = find('mantle.product.Product').condition('ownerPartyId', _salesOrgId).condition('productTypeEnumId','!=','PtVirtual')
        .conditionDate('salesIntroductionDate','salesDiscontinuationDate',ec.user.nowTimestamp).limit(25)
def group = ec.web.parameters.group
if (group) {
    def category = find('mantle.product.category.ProductCategory').condition('productCategoryId',group)
            .condition('ownerPartyId',_salesOrgId).one()
    def members = category ? find('mantle.product.category.ProductCategoryMember').condition('productCategoryId',group)
            .conditionDate('fromDate','thruDate',ec.user.nowTimestamp).selectField('productId').list()*.productId : []
    products.condition('productId', 'in', members ?: ['__NO_WORKSPACE_PRODUCTS__'])
}
def productId = ec.web.parameters.productId
if (productId) products.condition('productId', productId)
def location = ec.web.parameters.facilityId
if (location && !find('mantle.facility.Facility').condition('ownerPartyId',_salesOrgId)
        .condition('facilityId',location).count()) location = null
def matchers = [match('productId'), match('productName'), match('pseudoId')]
if (term) {
    def codes = find('mantle.product.ProductIdentification').condition('idValue', term).limit(100)
            .selectField('productId').list()*.productId
    if (codes) matchers.add(condition.makeCondition('productId', ComparisonOperator.IN, codes))
    products.condition(condition.makeCondition(matchers, org.moqui.entity.EntityCondition.JoinOperator.OR))
}
def customerId = ec.web.parameters.customerPartyId
if (customerId && !find('mantle.party.Party').condition('ownerPartyId', _salesOrgId)
        .condition('partyId', customerId).count()) customerId = null
def mode = ec.web.parameters.mode
def productRows = products.orderBy('productName,productId').list()
def ids = productRows*.productId
def assets = ids ? find('mantle.product.asset.Asset').condition('ownerPartyId',_salesOrgId)
        .condition('productId','in',ids).selectFields(['productId','facilityId','availableToPromiseTotal']) : null
if (assets && location) assets.condition('facilityId',location)
def stockByProduct = assets ? assets.list().groupBy { it.productId } : [:]
def categories = find('mantle.product.category.ProductCategory').condition('ownerPartyId',_salesOrgId)
        .selectFields(['productCategoryId','categoryName']).list().collectEntries { [(it.productCategoryId):it.categoryName] }
def members = ids && categories ? find('mantle.product.category.ProductCategoryMember')
        .condition('productId','in',ids).condition('productCategoryId','in',categories.keySet())
        .conditionDate('fromDate','thruDate',ec.user.nowTimestamp).list().groupBy { it.productId } : [:]

ec.web.sendJsonResponse(productRows
        .collect { product ->
    def price = call('zenith.pricing.PricingServices.calculate#Price', [
        productId:product.productId, quantity:1G, organizationPartyId:_salesOrgId,
        customerPartyId:customerId, currencyUomId:'INR'
    ])
    def modePrice = mode in ['Wholesale','Employee'] && ec.entity.isEntityDefined('zenith.erp.pos.PosProductModePrice') ?
            find('zenith.erp.pos.PosProductModePrice').condition('organizationPartyId', _salesOrgId)
                    .condition('productId', product.productId).condition('salesModeId', mode.toUpperCase(Locale.ROOT)).one()?.price : null
    def slab = product.gstSlabId ? find('zenith.erp.india.IndiaGstSlab').condition('gstSlabId', product.gstSlabId).useCache(true).one() : null
    def unit = product.amountUomId ? find('moqui.basic.Uom').condition('uomId', product.amountUomId).useCache(true).one() : null
    [id:product.productId, name:product.productName ?: product.productId, code:product.pseudoId ?: product.productId,
     rate:modePrice != null ? modePrice : price.unitPrice != null ? price.unitPrice : (product.mrpAmount ?: 0), gst:slab?.gstRate ?: 0, hsn:product.hsnCode ?: product.sacCode ?: '',
     unit:unit?.abbreviation ?: 'Nos',
     stock:product.productTypeEnumId == 'PtService' || product.inventoryTracked == 'N' ? null :
             (stockByProduct[product.productId]?.sum { it.availableToPromiseTotal ?: 0G } ?: 0G),
     reorder:product.reorderPoint ?: product.minimumStockLevel ?: 0,
     group:members[product.productId]?.collect { categories[it.productCategoryId] }?.findAll()?.unique()?.join(', ') ?: 'General',
     groupIds:members[product.productId]*.productCategoryId ?: [],
     priceSource:modePrice != null ? 'Mode price' : (price.priceSource ?: 'Catalog price')]
})
