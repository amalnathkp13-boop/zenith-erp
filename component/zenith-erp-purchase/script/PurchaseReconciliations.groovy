import java.math.RoundingMode

// Read only issued bill snapshots and returns posted by the linked-return workflow.
// Saved totals and round-off keep more decimals than money has; the payable is what can really be paid.
reconciliations = [:]
if (!invoiceIds) return
def org = ec.service.sync().name('zenith.purchase.OperationsServices.get#PurchaseOrganization').call().organizationPartyId
def findBatches = { entity, field, ids, configure ->
    ids.findAll().unique().collate(500).collectMany { batch ->
        configure(ec.entity.find(entity).condition(field, 'in', batch).useCache(false)).list()
    }
}
// Platform admin with no active org (e.g. john.doe): restore the pre-PR plain payable so admin view/pay keeps working.
// Linked returns are org-scoped, so none are reconciled here. Non-admins without an org get nothing, as before.
if (!org) {
    if (ec.user.isInGroup('ADMIN') || ec.user.isInGroup('ZENITH_ADMIN')) {
        for (def bill in findBatches('mantle.account.invoice.Invoice', 'invoiceId', invoiceIds) { it.condition('invoiceTypeEnumId', 'InvoicePurchase') }) {
            def total = (bill.invoiceTotal != null ? bill.invoiceTotal :
                    (bill.totalTaxableAmount ?: 0G) + (bill.totalTaxAmount ?: 0G)) + (bill.roundOffAmount ?: 0G)
            total = (total as BigDecimal).setScale(2, RoundingMode.HALF_UP)
            reconciliations[bill.invoiceId] = [creditTotal:0G, netTaxable:(bill.totalTaxableAmount ?: 0G),
                    netTax:(bill.totalTaxAmount ?: 0G), netTotal:total,
                    netPayable:bill.statusId == 'InvoiceWriteOff' ? 0G : (total-(bill.appliedPaymentsTotal ?: 0G)).max(0G), returns:[]]
        }
    }
    return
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
    total = (total as BigDecimal).setScale(2, RoundingMode.HALF_UP)
    reconciliations[bill.invoiceId] = [creditTotal:credit, netTaxable:(bill.totalTaxableAmount ?: 0G)-base,
            netTax:(bill.totalTaxAmount ?: 0G)-tax, netTotal:total,
            netPayable:bill.statusId == 'InvoiceWriteOff' ? 0G : (total-(bill.appliedPaymentsTotal ?: 0G)).max(0G), returns:posted]
}
