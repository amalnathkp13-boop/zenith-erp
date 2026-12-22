draftIds = []
def org = ec.service.sync().name('zenith.purchase.OperationsServices.get#PurchaseOrganization').call().organizationPartyId
if (!org) return
def query = ec.entity.find('mantle.account.invoice.Invoice')
        .condition('toPartyId', org).condition('invoiceTypeEnumId', 'InvoiceDebitNote')
        .condition('statusId', 'InvoiceInProcess').useCache(false)
if (invoiceIds != null) {
    if (!invoiceIds) return
    query.condition('invoiceId', 'in', invoiceIds)
}
def ids = query.selectField('invoiceId').list()*.invoiceId
for (def batch in ids.collate(500)) {
    def linked = ec.entity.find('zenith.erp.purchase.PurchaseReturnLink')
            .condition('invoiceId', 'in', batch).useCache(false).list()*.invoiceId as Set
    def unlinked = batch.findAll { !linked.contains(it) }
    if (!unlinked) continue
    def items = ec.entity.find('mantle.account.invoice.InvoiceItem')
            .condition('invoiceId', 'in', unlinked).condition('productId', 'is-not-null', null).useCache(false).list()
    def products = [:]
    for (def productBatch in items*.productId.findAll().unique().collate(500)) {
        ec.entity.find('mantle.product.Product').condition('productId', 'in', productBatch)
                .condition('ownerPartyId', org).useCache(false).list().each { products[it.productId] = it }
    }
    // Missing or foreign product references also need review before physical stock can be posted.
    draftIds.addAll(items.findAll { !products[it.productId] || products[it.productId].inventoryTracked != 'N' }*.invoiceId)
}
draftIds = draftIds.unique().sort()
