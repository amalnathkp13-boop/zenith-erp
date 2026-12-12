// Called by the organization-scoped, read-only workspace lookup.
def find = { String entity -> ec.entity.find(entity) }
def product = _salesOrgId && ec.web.parameters.productId ? find('mantle.product.Product')
        .condition('ownerPartyId',_salesOrgId).condition('productId',ec.web.parameters.productId).one() : null
if (!product || product.ownerPartyId != _salesOrgId) {
    ec.web.sendJsonResponse([:])
    return
}
def unit = product.amountUomId ? find('moqui.basic.Uom').condition('uomId',product.amountUomId).useCache(true).one() : null
def slab = product.gstSlabId ? find('zenith.erp.india.IndiaGstSlab').condition('gstSlabId',product.gstSlabId).useCache(true).one() : null
def categories = salesReferenceRows(find('mantle.product.category.ProductCategory').condition('ownerPartyId',_salesOrgId)
        .selectFields(['productCategoryId','categoryName'])).collectEntries { [(it.productCategoryId):it.categoryName] }
def groups = categories ? find('mantle.product.category.ProductCategoryMember').condition('productId',product.productId)
        .condition('productCategoryId','in',categories.keySet()).conditionDate('fromDate','thruDate',ec.user.nowTimestamp)
        .list().collect { categories[it.productCategoryId] }.unique() : []
def barcode = ec.entity.isEntityDefined('zenith.erp.barcode.ProductBarcode') ? find('zenith.erp.barcode.ProductBarcode')
        .condition('organizationPartyId',_salesOrgId).condition('productId',product.productId)
        .condition('isActive','Y').orderBy('-isPrimary,barcodeValue').list().find { !!it.barcodeValue }?.barcodeValue : null
if (!barcode) barcode = find('mantle.product.ProductIdentification').condition('productId',product.productId)
        .orderBy('productIdTypeEnumId').list().find { !!it.idValue }?.idValue

def features = find('mantle.product.feature.ProductFeatureAppl').condition('productId',product.productId)
        .conditionDate('fromDate','thruDate',ec.user.nowTimestamp).list()*.productFeatureId
def brand = features ? find('mantle.product.feature.ProductFeature').condition('productFeatureId','in',features)
        .condition('productFeatureTypeEnumId','PftBrand').condition('ownerPartyId',_salesOrgId).list().find { !!it.description }?.description : null

def customerId = ec.web.parameters.customerPartyId
if (customerId && !find('mantle.party.Party').condition('ownerPartyId',_salesOrgId).condition('partyId',customerId).count()) customerId = null
def price = ec.service.sync().name('zenith.pricing.PricingServices.calculate#Price').parameters([
        productId:product.productId,quantity:1G,organizationPartyId:_salesOrgId,customerPartyId:customerId,currencyUomId:'INR']).call()
def modePrices = [Retail:price.unitPrice != null ? price.unitPrice : product.mrpAmount]
if (ec.entity.isEntityDefined('zenith.erp.pos.PosProductModePrice')) {
    find('zenith.erp.pos.PosProductModePrice').condition('organizationPartyId',_salesOrgId).condition('productId',product.productId)
            .list().each { if (it.salesModeId in ['WHOLESALE','EMPLOYEE']) modePrices[it.salesModeId == 'WHOLESALE' ? 'Wholesale' : 'Employee'] = it.price }
}
def facilities = salesReferenceRows(find('mantle.facility.Facility').condition('ownerPartyId',_salesOrgId).orderBy('facilityName'))
if (ec.message.hasError()) { ec.web.response.setStatus(400); ec.web.sendJsonResponse([error:ec.message.errorsString]); return }
def assets = facilities ? find('mantle.product.asset.Asset').condition('ownerPartyId',_salesOrgId).condition('productId',product.productId)
        .condition('facilityId','in',facilities*.facilityId).list() : []
boolean stockTracked = product.productTypeEnumId != 'PtService' && product.inventoryTracked != 'N'
ec.web.sendJsonResponse([
    id:product.productId,name:product.productName ?: product.productId,code:product.pseudoId ?: product.productId,
    barcode:barcode,group:groups.join(', '),brand:brand,description:product.description,
    type:product.productTypeEnumId == 'PtService' ? 'Service' : stockTracked ? 'Stock product' : 'Non-stock product',
    unit:unit?.abbreviation ?: 'Nos',unitId:product.amountUomId,mrp:product.mrpAmount,hsn:product.hsnCode ?: product.sacCode,
    gst:slab?.gstRate ?: 0,reorder:product.reorderPoint ?: product.minimumStockLevel ?: 0,
    modes:modePrices,batch:product.enableBatchTracking == 'Y',serial:product.enableSerialTracking == 'Y',stockTracked:stockTracked,
    stores:stockTracked ? facilities.collect { facility ->
        def rows = assets.findAll { it.facilityId == facility.facilityId }
        [id:facility.facilityId,name:facility.facilityName ?: facility.facilityId,
         onHand:rows.sum { it.quantityOnHandTotal ?: 0G } ?: 0G,free:rows.sum { it.availableToPromiseTotal ?: 0G } ?: 0G]
    } : [],
    batches:stockTracked && product.enableBatchTracking == 'Y' ? assets.findAll { it.batchNumber && (it.availableToPromiseTotal ?: 0G) > 0 }
        .groupBy { [it.facilityId,it.batchNumber,it.expiryDate] }.collect { key, rows ->
            [code:key[1],store:facilities.find { it.facilityId == key[0] }?.facilityName,
             quantity:rows.sum { it.availableToPromiseTotal ?: 0G },
             expiry:key[2] ? ec.l10n.format(key[2],'yyyy-MM-dd') : null]
        } : []
])
