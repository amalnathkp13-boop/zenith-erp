import org.moqui.entity.EntityCondition

def params = ec.web.parameters
if (!rfqOrgId || rfqOrgId == '_NA_' || params.organizationPartyId != rfqOrgId) {
    ec.web.sendJsonResponse([])
    return
}
def find = { String name -> ec.entity.find(name) }
def products = find('mantle.product.Product').condition('ownerPartyId', rfqOrgId)
String term = (params.term ?: '').toString().trim().take(80)
if (term) {
    def factory = ec.entity.conditionFactory
    def matches = ['productName', 'pseudoId', 'productId'].collect { field ->
        factory.makeCondition(field, EntityCondition.LIKE, "%${term}%").ignoreCase()
    }
    if (ec.entity.isEntityDefined('zenith.erp.barcode.ProductBarcode')) {
        def barcodeIds = find('zenith.erp.barcode.ProductBarcode')
                .condition([organizationPartyId:rfqOrgId, barcodeValue:term, isActive:'Y'])
                .selectField('productId').limit(25).list()*.productId
        if (barcodeIds) matches.add(factory.makeCondition('productId', EntityCondition.IN, barcodeIds))
    }
    products.condition(factory.makeCondition(matches, EntityCondition.OR))
}

def groups = find('mantle.product.category.ProductCategory').condition('ownerPartyId',rfqOrgId)
        .selectFields(['productCategoryId','categoryName']).list().collectEntries { [(it.productCategoryId):it.categoryName] }
String group = params.group ?: ''
if (group) {
    def ids = groups.containsKey(group) ? find('mantle.product.category.ProductCategoryMember').condition('productCategoryId',group)
            .conditionDate('fromDate','thruDate',ec.user.nowTimestamp).selectField('productId').list()*.productId : []
    products.condition('productId','in',ids ?: ['__NO_RFQ_PRODUCTS__'])
}
// Apply the stock predicate before the 25-result limit. Scan bounded batches so a match
// beyond the first catalog page is not silently omitted.
def productRows=[]
if (params.stock in ['available','low','zero','untracked']) {
    int offset=0
    while (productRows.size()<25) {
        def batch=products.orderBy('productName,productId').offset(offset).limit(100).list()
        if (!batch) break
        def assets=find('mantle.product.asset.Asset').condition('ownerPartyId',rfqOrgId).condition('productId','in',batch*.productId)
        if (params.store) assets.condition('facilityId',params.store)
        def quantities=assets.selectFields(['productId','availableToPromiseTotal']).list().groupBy { it.productId }
        productRows.addAll(batch.findAll { product ->
            def qty=product.productTypeEnumId=='PtService' || product.inventoryTracked=='N' ? null :
                (quantities[product.productId]?.sum { it.availableToPromiseTotal ?: 0G } ?: 0G)
            switch (params.stock) {
                case 'untracked': return qty==null
                case 'available': return qty!=null && qty>0
                case 'low': return qty!=null && qty>0 && qty<=(product.reorderPoint ?: 0G)
                case 'zero': return qty!=null && qty<=0
            }
        })
        offset+=batch.size()
        if (batch.size()<100) break
    }
    productRows=productRows.take(25)
} else productRows=products.orderBy('productName,productId').limit(25).list()
def productIds = productRows*.productId
def memberships = productIds && groups ? find('mantle.product.category.ProductCategoryMember').condition('productId','in',productIds)
        .condition('productCategoryId','in',groups.keySet()).conditionDate('fromDate','thruDate',ec.user.nowTimestamp)
        .list().groupBy { it.productId } : [:]
def stock = [:]
if (productIds) {
    def assets = find('mantle.product.asset.Asset').condition('ownerPartyId',rfqOrgId).condition('productId','in',productIds)
    if (params.store) assets.condition('facilityId',params.store)
    stock = assets.selectFields(['productId','availableToPromiseTotal']).list().groupBy { it.productId }
}
def savedCurrency = params.rfqId ? find('zenith.erp.purchase.PurchaseRfq')
        .condition([rfqId:params.rfqId, organizationPartyId:rfqOrgId]).one()?.estimateCurrencyUomId : null
def currency = savedCurrency ?: find('zenith.erp.base.CompanySettings')
        .condition([organizationPartyId:rfqOrgId, settingKey:'CURRENCY_UOM_ID']).one()?.settingValue ?: 'INR'
def results = productRows.collect { product ->
    def unit = product.amountUomId ? find('moqui.basic.Uom').condition('uomId', product.amountUomId).useCache(true).one() : null
    [id:product.productId, code:product.pseudoId ?: product.productId,
     name:product.productName ?: product.pseudoId ?: product.productId,
     uom:product.amountUomId ?: '', unit:unit?.abbreviation == 'ea' ? 'Each' : (unit?.abbreviation ?: unit?.description ?: product.amountUomId ?: ''),
     taxCode:product.hsnCode ?: product.sacCode ?: '', slabId:product.gstSlabId, service:product.productTypeEnumId == 'PtService',
     group:memberships[product.productId]?.collect { groups[it.productCategoryId] }?.findAll()?.unique()?.join(', ') ?: '',
     stock:product.productTypeEnumId == 'PtService' || product.inventoryTracked == 'N' ? null :
             (stock[product.productId]?.sum { it.availableToPromiseTotal ?: 0G } ?: 0G),
     reorder:product.reorderPoint ?: 0]
}.findAll { row ->
    switch (params.stock) {
        case 'available': return row.stock != null && row.stock > 0
        case 'low': return row.stock != null && row.stock > 0 && row.stock <= row.reorder
        case 'zero': return row.stock != null && row.stock <= 0
        case 'untracked': return row.stock == null
        default: return true
    }
}
for (Map row in results) {
    def slab = row.slabId ? find('zenith.erp.india.IndiaGstSlab').condition('gstSlabId',row.slabId).useCache(true).one() : null
    row.gstRate = slab && slab.isActive != 'N' ? slab.gstRate : null
    row.remove('slabId')
    def price = ec.service.sync().name('zenith.pricing.PricingServices.calculate#Price').disableAuthz()
            .parameters([productId:row.id, quantity:1G, organizationPartyId:rfqOrgId, currencyUomId:currency, buying:true]).call()
    boolean catalog = price.priceSource == 'ProductListPrice'
    if (price.unitPrice != null && price.unitPrice >= 0G && (!catalog || price.listPrice > 0G)) {
        row.rate = (catalog ? price.listPrice : price.unitPrice).setScale(2,java.math.RoundingMode.HALF_UP)
        row.basis = catalog ? 'catalog' : 'buying'
    }
}
ec.web.sendJsonResponse(results)
