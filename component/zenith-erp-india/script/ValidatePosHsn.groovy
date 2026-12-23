// The checkout update shares the stock/payment transaction. An error rolls it all back.
def orgId = originalValue.organizationPartyId
if (!orgId || entityValue.organizationPartyId != orgId)
    throw new org.moqui.entity.EntityException('POS organization cannot change while completing a bill.')
def config = ec.entity.find('zenith.erp.india.IndiaGstConfig').condition('organizationPartyId',orgId).useCache(false).one()
if (!config?.gstin) return

if ((entityValue.additionalFee ?: 0G) > 0G)
    throw new org.moqui.entity.EntityException('The additional fee needs a saved SAC before GST invoice issue. Add it as a classified service product instead, then retry the draft.')
int offset = 0
while (true) {
    def lines = ec.entity.find('zenith.erp.pos.PosTransactionItem').condition('transactionId',entityValue.transactionId)
        .orderBy('itemSeqId').offset(offset).limit(500).useCache(false).list()
    def productIds = lines.collect { it.productId }.findAll { it }.toSet()
    def products = productIds ? ec.entity.find('mantle.product.Product').condition('productId','in',productIds)
        .condition('ownerPartyId',orgId).limit(productIds.size()).useCache(false).list().collectEntries { [(it.productId):it] } : [:]
    for (def line : lines) {
        def product = products[line.productId]
        def code = line.productTaxCode ?: product?.hsnCode ?: product?.sacCode
        def metadata = ec.service.sync().name('zenith.india.GstServices.resolve#HsnSummaryMetadata')
            .parameters([hsnSacCode:code,uqcCode:product?.uqcEnumId]).call()
        if (!product || !metadata.valid) throw new org.moqui.entity.EntityException('Cannot complete bill, line '+line.itemSeqId+
            ': '+(metadata.validationMessage ?: 'Select a product from this organization.')+' Correct the product GST details and retry the draft.')
        line.setAll([productTaxCode:metadata.hsn,uqcCode:metadata.uqc]).update()
    }
    // The parent checkout lock keeps pages stable. Any later error rolls every page back.
    if (lines.size() < 500) break
    offset += 500
}
