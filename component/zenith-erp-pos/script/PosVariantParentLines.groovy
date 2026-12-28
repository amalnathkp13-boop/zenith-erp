def ids = items.collect { it instanceof Map ? it.productId : null }.findAll { it instanceof String && it }.unique()
if (!ids) return []
def owned = ec.entity.find('mantle.product.Product').condition('ownerPartyId', organizationPartyId)
    .condition('productId', 'in', ids).selectField('productId').selectField('productName').selectField('productTypeEnumId').list()
if (!owned) return []
def parents = ec.entity.find('zenith.erp.inventory.VariantGroup').condition('baseProductId', 'in', owned*.productId)
    .selectField('baseProductId').list()*.baseProductId as Set
// A selection-only parent stays blocked. An explicitly saved Selling Price makes
// the original physical SKU independently billable beside its child variants.
// Reuse the same rule for add, picker, held carts, offline replay and KOT.
def permitsSingle = ec.resource.script('component://zenith-erp-pos/script/PosSingleSkuEligibility.groovy', null)
def ownedById = owned.collectEntries { [(it.productId): it] }
def physicalParents = owned.findAll { it.productTypeEnumId == 'PtAsset' && parents.contains(it.productId) }*.productId
for (def batch in physicalParents.collate(500)) {
    def selling = ec.service.sync().name('zenith.pricing.ProductPriceServices.get#SellingPrices')
        .parameters([organizationPartyId:organizationPartyId,productIds:batch] + pricingContext).call()
    if (ec.message.hasError()) break
    parents.removeAll(batch.findAll { id ->
        permitsSingle(ownedById[id], selling)
    })
}

return items.withIndex().findAll { item, index -> item instanceof Map && parents.contains(item.productId) }
    .collect { item, index -> [index:index, productId:item.productId, label:"Line ${index + 1} (${ownedById[item.productId].productName ?: item.productId})".toString()] }
