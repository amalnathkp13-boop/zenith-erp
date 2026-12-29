import org.moqui.entity.EntityCondition

// Purchase price is the company default. An explicit N preserves the administrator's receipt-cost choice.
def policyKey = 'STOCK_VALUE_PURCHASE_PRICE'
def purchasePriceEnabled = { String organizationId, boolean internal = false ->
    if (!organizationId || organizationId in ['__NO_ORGANIZATION__', '__NO_ACTIVE_ORG__', '__none__', '_NA_']) return false
    def query = ec.entity.find('zenith.erp.base.CompanySettings')
        .condition('organizationPartyId', organizationId).condition('settingKey', policyKey).useCache(false)
    if (internal) query.disableAuthz()
    def configured = query.one()?.settingValue
    return configured == null || configured == 'Y'
}

// Zero-filled cost fields mean no usable cost, as in the existing ZE-INV-001 rule.
// Legacy callers retain their own MRP source; opt-in uses lot MRP before product MRP.
def priceOf = { product, asset = null, Map options = [:] ->
    def purchase = product?.purchasePrice as BigDecimal
    if (options.purchasePriceFirst && purchase != null && purchase.signum() > 0) return [rate:purchase, basis:'cost']
    for (def value in [asset?.valuationRate, asset?.acquireCost]) {
        def receiptCost = value as BigDecimal
        // Expiry Risk historically accepts an explicit zero. Preserve that only in its
        // default-off compatibility path; the opted-in policy always falls through zero.
        if (receiptCost != null && (receiptCost.signum() > 0 ||
                (!options.purchasePriceFirst && options.legacyZeroCost && product && receiptCost.signum() == 0)))
            return [rate:receiptCost, basis:'cost']
    }
    def lotMrp = asset?.mrpAmount as BigDecimal
    if ((options.purchasePriceFirst || options.lotMrp || !product) && lotMrp != null && lotMrp.signum() > 0)
        return [rate:lotMrp, basis:'MRP']
    def mrp = product?.mrpAmount as BigDecimal
    if (options.productMrp != false && mrp != null && mrp.signum() > 0) return [rate:mrp, basis:'MRP']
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

return [policyKey:policyKey, purchasePriceEnabled:purchasePriceEnabled, priceOf:priceOf,
        readAssets:readAssets, loadProducts:loadProducts]
