// Mechanical, disposable arithmetic fixtures. No legal registrations or production records.
def prefix = 'STV_QA_'
def org = 'PP_QA_A', other = 'PP_QA_B'
def productIds = ['COST','MRP','ZERO','EMPTY','FRACTION','FOREIGN'].collect { prefix + it }
def facilityIds = ['STORE_A','STORE_B','FOREIGN_STORE'].collect { prefix + it }
def assetIds = ['COST_A','COST_B','COST_NONE','MRP','ZERO','EMPTY','FRACTION_A','FRACTION_B','FOREIGN','WRONG_PRODUCT'].collect { prefix + it }
def create = { name, values -> ec.entity.makeValue(name).setAll(values).create() }
def setup = {
    assert ec.entity.find('mantle.product.Product').condition('productId','in',productIds).count() == 0
    facilityIds.eachWithIndex { id, n -> create('mantle.facility.Facility', [facilityId:id,
        facilityName:'Disposable stock value '+id, ownerPartyId:n == 2 ? other : org, facilityTypeEnumId:'FcTpWarehouse']) }
    def definitions = [COST:[50G,100G], MRP:[null,100G], ZERO:[0G,100G], EMPTY:[null,null], FRACTION:[1.01G,100G], FOREIGN:[1000G,2000G]]
    definitions.each { key, prices -> create('mantle.product.Product', [productId:prefix+key, pseudoId:prefix+key,
        productName:'Disposable stock value '+key, productTypeEnumId:'PtAsset', ownerPartyId:key == 'FOREIGN' ? other : org,
        inventoryTracked:'Y', amountUomId:'OTH_ea', purchasePrice:prices[0], mrpAmount:prices[1]]) }
    def rows = [
        ['COST_A','COST',0,5G], ['COST_B','COST',1,2G], ['COST_NONE','COST',null,1G],
        ['MRP','MRP',0,3G], ['ZERO','ZERO',0,4G], ['EMPTY','EMPTY',0,2G],
        ['FRACTION_A','FRACTION',0,0.5G], ['FRACTION_B','FRACTION',1,0.5G],
        ['FOREIGN','FOREIGN',2,100G], ['WRONG_PRODUCT','FOREIGN',0,0G]
    ]
    def today = ec.user.nowTimestamp.toLocalDateTime().toLocalDate()
    rows.each { row -> create('mantle.product.asset.Asset', [assetId:prefix+row[0], productId:prefix+row[1],
        ownerPartyId:row[0] == 'FOREIGN' ? other : org, facilityId:row[2] == null ? null : facilityIds[row[2]],
        assetTypeEnumId:'AstTpInventory', statusId:'AstAvailable', hasQuantity:'Y', quantityOnHandTotal:row[3], availableToPromiseTotal:row[3],
        valuationRate:row[1] in ['MRP','EMPTY'] ? null : 80G,
        acquireCost:row[1] in ['MRP','EMPTY'] ? null : 70G, mrpAmount:120G, acquireCostUomId:'INR',
        receivedDate:java.sql.Timestamp.valueOf(today.minusDays(10).atStartOfDay()), expiryDate:java.sql.Date.valueOf(today.plusDays(7))]) }
    ec.entity.makeValue('zenith.erp.base.CompanySettings').setAll([organizationPartyId:org,
        settingKey:'STOCK_VALUE_QA_MARKER', settingValue:prefix]).create()
}
def cleanup = {
    assetIds.each { id ->
        def asset = ec.entity.find('mantle.product.asset.Asset').condition('assetId', id).one()
        if (asset) { assert asset.productId in productIds; asset.delete() }
    }
    productIds.each { id -> ec.entity.find('mantle.product.Product').condition('productId',id).one()?.delete() }
    facilityIds.each { id -> ec.entity.find('mantle.facility.Facility').condition('facilityId',id).one()?.delete() }
    ec.entity.find('zenith.erp.base.CompanySettings').condition([organizationPartyId:org,settingKey:'STOCK_VALUE_QA_MARKER']).one()?.delete()
    ec.entity.find('zenith.erp.base.CompanySettings').condition([organizationPartyId:org,settingKey:'STOCK_VALUE_PURCHASE_PRICE']).one()?.delete()
    assert ec.entity.find('mantle.product.asset.Asset').condition('assetId','in',assetIds).count() == 0
    assert ec.entity.find('mantle.product.Product').condition('productId','in',productIds).count() == 0
    assert ec.entity.find('mantle.facility.Facility').condition('facilityId','in',facilityIds).count() == 0
}
return [prefix:prefix, org:org, other:other, productIds:productIds, assetIds:assetIds, facilityIds:facilityIds,
    total:1321.01G, legacyTotal:1340G, storeA:1170.505G, storeB:100.505G, setup:setup, cleanup:cleanup]
