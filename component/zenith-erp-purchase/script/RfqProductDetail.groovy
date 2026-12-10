def params = ec.web.parameters
def find = { String name -> ec.entity.find(name) }
def product = rfqOrgId && rfqOrgId != '_NA_' && params.organizationPartyId == rfqOrgId && params.productId ?
        find('mantle.product.Product').condition([ownerPartyId:rfqOrgId, productId:params.productId]).one() : null
if (!product || product.ownerPartyId != rfqOrgId) {
    ec.web.sendJsonResponse([:])
    return
}

def unit = product.amountUomId ? find('moqui.basic.Uom').condition('uomId',product.amountUomId).useCache(true).one() : null
def slab = product.gstSlabId ? find('zenith.erp.india.IndiaGstSlab').condition('gstSlabId',product.gstSlabId).useCache(true).one() : null
def memberships = find('mantle.product.category.ProductCategoryMember').condition('productId',product.productId)
        .conditionDate('fromDate','thruDate',ec.user.nowTimestamp).selectField('productCategoryId').list()*.productCategoryId.unique()
def groups = memberships ? find('mantle.product.category.ProductCategory').condition('ownerPartyId',rfqOrgId)
        .condition('productCategoryId','in',memberships).orderBy('categoryName').list()*.categoryName.findAll().unique() : []
def barcode = ec.entity.isEntityDefined('zenith.erp.barcode.ProductBarcode') ? find('zenith.erp.barcode.ProductBarcode')
        .condition([organizationPartyId:rfqOrgId, productId:product.productId, isActive:'Y'])
        .orderBy('-isPrimary,barcodeValue').limit(1).one()?.barcodeValue : null
def features = find('mantle.product.feature.ProductFeatureAppl').condition('productId',product.productId)
        .conditionDate('fromDate','thruDate',ec.user.nowTimestamp).selectField('productFeatureId').list()*.productFeatureId
def brand = features ? find('mantle.product.feature.ProductFeature').condition([productFeatureTypeEnumId:'PftBrand', ownerPartyId:rfqOrgId])
        .condition('productFeatureId','in',features).list().find { it.description }?.description : null

def savedCurrency = params.rfqId ? find('zenith.erp.purchase.PurchaseRfq')
        .condition([rfqId:params.rfqId, organizationPartyId:rfqOrgId]).one()?.estimateCurrencyUomId : null
def companyCurrency = find('zenith.erp.base.CompanySettings').condition([organizationPartyId:rfqOrgId, settingKey:'CURRENCY_UOM_ID'])
        .one()?.settingValue ?: 'INR'
String requestedQuantity = (params.quantity ?: '').toString()
def quantity = requestedQuantity.size() <= 27 && (requestedQuantity ==~ /[0-9]{0,20}(\.[0-9]{1,6})?/) ?
        (requestedQuantity ? new BigDecimal(requestedQuantity) : 1G) : 1G
if (quantity <= 0G) quantity = 1G
def price = ec.service.sync().name('zenith.pricing.PricingServices.calculate#Price').disableAuthz()
        .parameters([productId:product.productId, quantity:quantity, organizationPartyId:rfqOrgId,
                     currencyUomId:savedCurrency ?: companyCurrency, buying:true]).call()
boolean catalog = price.priceSource == 'ProductListPrice'
def rate = catalog ? price.listPrice : price.unitPrice
if (rate != null && (rate < 0G || (catalog && rate == 0G))) rate = null

boolean service = product.productTypeEnumId == 'PtService'
boolean tracked = !service && product.inventoryTracked != 'N'
boolean batch = tracked && product.enableBatchTracking == 'Y'
boolean serial = tracked && product.enableSerialTracking == 'Y'
def stores = tracked ? find('mantle.facility.Facility').condition('ownerPartyId',rfqOrgId).orderBy('facilityName')
        .selectFields(['facilityId','facilityName']).list() : []
def storeNames = stores.collectEntries { [(it.facilityId):it.facilityName ?: it.facilityId] }
def assets = stores ? find('mantle.product.asset.Asset').condition([ownerPartyId:rfqOrgId, productId:product.productId, assetTypeEnumId:'AstTpInventory'])
        .condition('facilityId','in',storeNames.keySet()).selectFields(['facilityId','quantityOnHandTotal','availableToPromiseTotal','batchNumber','expiryDate'])
        .list().groupBy { it.facilityId } : [:]
def batches = batch ? assets.values().flatten().findAll { it.batchNumber && (it.availableToPromiseTotal ?: 0G) > 0G }
        .groupBy { [it.facilityId,it.batchNumber,it.expiryDate] }.collect { key, rows ->
            [store:storeNames[key[0]], code:key[1], expiry:key[2] ? ec.l10n.format(key[2],'yyyy-MM-dd') : '',
             available:rows.sum { it.availableToPromiseTotal ?: 0G }]
        }.sort { a,b -> ((a.expiry ?: '9999') <=> (b.expiry ?: '9999')) ?: (a.code <=> b.code) }.take(25) : []
def serials = serial && stores ? find('zenith.erp.inventory.ProductSerialNumber').condition([productId:product.productId, statusId:'SnInStock'])
        .condition('facilityId','in',storeNames.keySet()).selectField('serialNumber').orderBy('serialNumber').limit(25).list()*.serialNumber.findAll().unique() : []
ec.web.sendJsonResponse([
    id:product.productId, code:product.pseudoId ?: product.productId, barcode:barcode, group:groups.join(', '),
    type:service ? 'Service' : tracked ? 'Stock product' : 'Non-stock product', brand:brand, description:product.description,
    unit:unit?.abbreviation == 'ea' ? 'Each' : (unit?.abbreviation ?: unit?.description ?: product.amountUomId), unitId:product.amountUomId,
    gst:slab && slab.isActive != 'N' ? slab.gstRate : null, hsn:product.hsnCode ?: product.sacCode,
    mrp:!savedCurrency || savedCurrency == companyCurrency ? product.mrpAmount : null, reorder:product.reorderPoint ?: product.minimumStockLevel,
    rate:rate?.setScale(2,java.math.RoundingMode.HALF_UP), basis:catalog ? 'catalog' : 'buying', quantity:quantity,
    tracked:tracked, batch:batch, serial:serial, batches:batches, serials:serials,
    stores:storeNames.collect { id,name ->
        [name:name, onHand:assets[id]?.sum { it.quantityOnHandTotal ?: 0G } ?: 0G,
         available:assets[id]?.sum { it.availableToPromiseTotal ?: 0G } ?: 0G]
    }
])
