// Tax enrichment must not stop checkout. Missing source metadata is reviewed before filing.
def orgId = originalValue.organizationPartyId
if (!orgId || entityValue.organizationPartyId != orgId)
    throw new org.moqui.entity.EntityException('POS organization cannot change while completing a bill.')
def config = ec.entity.find('zenith.erp.india.IndiaGstConfig').condition('organizationPartyId',orgId).useCache(false).one()
if (!config?.gstin) return

if ((entityValue.additionalFee ?: 0G) > 0G)
    ec.message.addMessage('Additional fee tax details need review before GSTR-1 export. Billing can continue.')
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
        if (!product || !metadata.valid) {
            ec.message.addMessage('Tax details need review for bill line '+line.itemSeqId+'. Billing can continue; review HSN/UQC before GSTR-1 export.')
            continue
        }
        line.setAll([productTaxCode:metadata.hsn,uqcCode:metadata.uqc]).update()
    }
    // The parent checkout lock keeps pages stable; capture only supported source metadata.
    if (lines.size() < 500) break
    offset += 500
}
