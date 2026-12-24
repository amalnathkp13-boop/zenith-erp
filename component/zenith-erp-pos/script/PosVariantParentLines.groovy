def ids = items.collect { it instanceof Map ? it.productId : null }.findAll { it instanceof String && it }.unique()
if (!ids) return []
def owned = ec.entity.find('mantle.product.Product').condition('ownerPartyId', organizationPartyId)
    .condition('productId', 'in', ids).selectField('productId').selectField('productName').list()
if (!owned) return []
def parents = ec.entity.find('zenith.erp.inventory.VariantGroup').condition('baseProductId', 'in', owned*.productId)
    .selectField('baseProductId').list()*.baseProductId as Set
def names = owned.collectEntries { [(it.productId): it.productName ?: it.productId] }
return items.withIndex().findAll { item, index -> item instanceof Map && parents.contains(item.productId) }
    .collect { item, index -> [index:index, productId:item.productId, label:"Line ${index + 1} (${names[item.productId]})".toString()] }
