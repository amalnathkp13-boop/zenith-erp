import org.moqui.entity.EntityCondition

// Read-only display policy: purchase price, then this owned lot's receipt cost, then MRP.
// Retaining receipt cost avoids overstating established inventory when product cost is blank.
def priceOf = { product, asset = null ->
    def purchase = product?.purchasePrice as BigDecimal
    if (purchase != null && purchase.signum() >= 0) return [rate:purchase, basis:'cost']
    for (def value in [asset?.valuationRate, asset?.acquireCost]) {
        def receiptCost = value as BigDecimal
        if (receiptCost != null && receiptCost.signum() >= 0) return [rate:receiptCost, basis:'cost']
    }
    def mrp = product?.mrpAmount as BigDecimal
    if (mrp != null && mrp.signum() >= 0) return [rate:mrp, basis:'MRP']
    return [rate:BigDecimal.ZERO, basis:'unvalued']
}

// Current stock is not date-bounded. Read it in stable, bounded primary-key pages instead.
def readAssets = { Closure queryFactory ->
    def rows = []
    String after = null
    while (true) {
        def query = queryFactory().orderBy('assetId').limit(500)
        if (after != null) query.condition('assetId', EntityCondition.GREATER_THAN, after)
        def page = query.list()
        rows.addAll(page)
        if (page.size() < 500) break
        after = page.last().assetId
    }
    return rows
}

// One owned-product lookup per bounded set, never one lookup per stock lot.
def loadProducts = { String organizationId, Iterable productIds, boolean internal = false ->
    def products = [:]
    if (!organizationId || organizationId in ['__NO_ORGANIZATION__', '__NO_ACTIVE_ORG__', '__none__', '_NA_']) return products
    def ids = new LinkedHashSet()
    productIds?.each { if (it) ids.add(it.toString()) }
    new ArrayList(ids).collate(500).each { batch ->
        def query = ec.entity.find('mantle.product.Product').condition('ownerPartyId', organizationId)
            .condition('productId', EntityCondition.IN, batch).limit(500)
        if (internal) query.disableAuthz()
        query.list().each { products[it.productId] = it }
    }
    return products
}

return [priceOf:priceOf, readAssets:readAssets, loadProducts:loadProducts]
