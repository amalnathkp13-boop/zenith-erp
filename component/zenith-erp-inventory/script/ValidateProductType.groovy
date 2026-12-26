if (parameters.productTypeEnumId != 'PtService' || !parameters.productId) return
def product = ec.entity.find('mantle.product.Product').condition('productId', parameters.productId).forUpdate(true).one()
if (!product || product.productTypeEnumId == 'PtService') return
def cf = ec.entity.conditionFactory
def EC = org.moqui.entity.EntityCondition
def stock = ec.entity.find('mantle.product.asset.Asset').condition('productId', product.productId)
        .condition('ownerPartyId', product.ownerPartyId).condition(cf.makeCondition([
            cf.makeCondition('quantityOnHandTotal', EC.NOT_EQUAL, 0G),
            cf.makeCondition('availableToPromiseTotal', EC.NOT_EQUAL, 0G)
        ], EC.OR)).selectField('assetId').useCache(false).limit(1).list()
if (stock) ec.message.addValidationError(null, 'productTypeEnumId', null,
        'Cannot change Product Type to Service while stock remains at a store or warehouse. Clear or adjust stock to zero first.', null)
