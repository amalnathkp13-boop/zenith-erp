// Called only while constructing a new draft note, after its original invoice link is saved.
def note = ec.entity.find('mantle.account.invoice.Invoice').condition('invoiceId', invoiceId).useCache(false).one()
def access = ec.service.sync().name('zenith.sales.SalesAccessServices.assert#RecordOrgAccess')
    .parameters([entityName:'mantle.account.invoice.Invoice',idField:'invoiceId',idValue:invoiceId,orgField:'fromPartyId']).call()
if (ec.message.hasError()) return
if (!access.allowed) { ec.message.addError('Select a note from your organization.');return }
if (!note || note.statusId != 'InvoiceInProcess') { ec.message.addError('HSN metadata can only be captured on a new draft note.');return }
def original = ec.entity.find('mantle.account.invoice.Invoice').condition('invoiceId', note.originalInvoiceId).one()
if (!original || original.fromPartyId != note.fromPartyId || original.toPartyId != note.toPartyId) {
    ec.message.addError('The note original must belong to the same organization and customer.');return
}
def source = ec.entity.find('mantle.account.invoice.InvoiceItem').condition('invoiceId', original.invoiceId).list()
def lines = ec.entity.find('mantle.account.invoice.InvoiceItem').condition('invoiceId', invoiceId).orderBy('invoiceItemSeqId').useCache(false).list()
items.eachWithIndex { entry, index ->
    def line = lines[index]
    def matched = source.findAll { row -> row.itemTypeEnumId == 'ItemProduct' && (entry.originalInvoiceItemSeqId ?
        row.invoiceItemSeqId == entry.originalInvoiceItemSeqId : (!entry.productId || row.productId == entry.productId)) }
    def src = matched.size() == 1 ? matched.first() : null
    // Do not keep defaults taken from today's product when the source is ambiguous/incomplete.
    line.hsnSacCode = entry.productTaxCode ?: src?.hsnSacCode ?: src?.productTaxCode ?: null
    line.uqcCode = entry.uqcCode ?: src?.uqcCode ?: null
    line.update()
}
