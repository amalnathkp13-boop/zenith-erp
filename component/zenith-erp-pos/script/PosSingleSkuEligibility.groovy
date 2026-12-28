// Pure eligibility rule; callers supply organization-owned products and authorized price snapshots.
return { product, selling ->
    product?.productTypeEnumId == 'PtAsset' &&
        selling?.priceRows?.get(product.productId)?.sellingPriceReady == 'Y' &&
        selling?.prices?.containsKey(product.productId)
}
