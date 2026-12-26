// New outward lines only. Historical return generation reads these snapshots, never Product.
def invoice = ec.entity.find('mantle.account.invoice.Invoice').condition('invoiceId', entityValue.invoiceId).disableAuthz().one()
if (!(invoice?.invoiceTypeEnumId in ['InvoiceSales','InvoiceSalesReturn','InvoiceSalesDebit','InvoiceCreditMemo'])) return
def source
if (invoice.originalInvoiceId) {
    def original = ec.entity.find('mantle.account.invoice.Invoice').condition('invoiceId', invoice.originalInvoiceId).disableAuthz().one()
    if (!original || original.fromPartyId != invoice.fromPartyId || original.toPartyId != invoice.toPartyId) return
    def query = ec.entity.find('mantle.account.invoice.InvoiceItem').condition('invoiceId',original.invoiceId)
        .condition('itemTypeEnumId','ItemProduct').disableAuthz()
    if (entityValue.parentInvoiceItemSeqId) {
        if (entityValue.parentInvoiceId != original.invoiceId) return
        query.condition('invoiceItemSeqId',entityValue.parentInvoiceItemSeqId)
    } else if (entityValue.productId) query.condition('productId',entityValue.productId)
    def matched=query.limit(2).list()
    // A note without an unambiguous source must supply its own metadata, not guess from the current master.
    if (matched.size() != 1) return
    source = [hsn:matched.first().hsnSacCode ?: matched.first().productTaxCode, uqc:matched.first().uqcCode]
} else if (entityValue.productId) {
    def product = ec.entity.find('mantle.product.Product').condition('productId', entityValue.productId).disableAuthz().useCache(false).one()
    if (!product || product.ownerPartyId != invoice.fromPartyId) return
    source = [hsn:product.hsnCode ?: product.sacCode, uqc:product.uqcEnumId]
}
if (!source) return
if (!entityValue.hsnSacCode) entityValue.hsnSacCode = entityValue.productTaxCode ?: source.hsn
if (!entityValue.uqcCode) entityValue.uqcCode = source.uqc
