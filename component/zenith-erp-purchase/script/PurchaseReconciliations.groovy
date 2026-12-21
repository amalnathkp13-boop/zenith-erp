// Read only issued bill snapshots and returns posted by the linked-return workflow.
reconciliations = [:]
def org = ec.service.sync().name('zenith.purchase.OperationsServices.get#PurchaseOrganization').call().organizationPartyId
if (!org || !invoiceIds) return
def findBatches = { entity, field, ids, configure ->
    ids.findAll().unique().collate(500).collectMany { batch ->
        configure(ec.entity.find(entity).condition(field, 'in', batch).useCache(false)).list()
    }
}
def bills = findBatches('mantle.account.invoice.Invoice', 'invoiceId', invoiceIds) {
    it.condition('toPartyId', org).condition('invoiceTypeEnumId', 'InvoicePurchase')
}
def billById = bills.collectEntries { [(it.invoiceId):it] }
if (!billById) return
def links = findBatches('zenith.erp.purchase.PurchaseReturnLink', 'originalInvoiceId', billById.keySet()) {
    it.condition('postedDate', 'is-not-null', null)
}
def notes = findBatches('mantle.account.invoice.Invoice', 'invoiceId', links*.invoiceId) {
    it.condition('toPartyId', org).condition('invoiceTypeEnumId', 'InvoiceDebitNote')
}.collectEntries { [(it.invoiceId):it] }
def byBill = links.groupBy { it.originalInvoiceId }
for (def bill in bills) {
    def credit = 0G, base = 0G, tax = 0G, posted = []
    for (def link in (byBill[bill.invoiceId] ?: [])) {
        def note = notes[link.invoiceId]
        if (!note || note.fromPartyId != bill.fromPartyId || note.currencyUomId != bill.currencyUomId) continue
        credit += note.invoiceTotal ?: 0G
        base += note.totalTaxableAmount ?: 0G
        tax += note.totalTaxAmount ?: 0G
        posted.add([invoiceId:note.invoiceId, creditEffect:-(note.invoiceTotal ?: 0G), postedDate:link.postedDate])
    }
    def total = (bill.invoiceTotal != null ? bill.invoiceTotal :
            (bill.totalTaxableAmount ?: 0G) + (bill.totalTaxAmount ?: 0G)) + (bill.roundOffAmount ?: 0G) - credit
    reconciliations[bill.invoiceId] = [creditTotal:credit, netTaxable:(bill.totalTaxableAmount ?: 0G)-base,
            netTax:(bill.totalTaxAmount ?: 0G)-tax, netTotal:total,
            netPayable:bill.statusId == 'InvoiceWriteOff' ? 0G : (total-(bill.appliedPaymentsTotal ?: 0G)).max(0G), returns:posted]
}
