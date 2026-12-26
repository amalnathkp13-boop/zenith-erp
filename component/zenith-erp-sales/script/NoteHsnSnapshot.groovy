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
// Build bounded source lookups once; do not re-scan all source lines for each note item.
def requestedSeqs=items*.originalInvoiceItemSeqId.findAll { it }.toSet()
def requestedProducts=items*.productId.findAll { it }.toSet()
def bySeq=[:], byProduct=[:], productCounts=[:]
def soleSource=null
int sourceCount=0, offset=0
while (true) {
    def page=ec.entity.find('mantle.account.invoice.InvoiceItem').condition('invoiceId',original.invoiceId)
        .condition('itemTypeEnumId','ItemProduct').orderBy('invoiceItemSeqId').offset(offset).limit(500).useCache(false).list()
    for (def row : page) {
        sourceCount++;soleSource=sourceCount==1 ? row : null
        if (requestedSeqs.contains(row.invoiceItemSeqId)) bySeq[row.invoiceItemSeqId]=row
        if (requestedProducts.contains(row.productId)) {
            productCounts[row.productId]=(productCounts[row.productId] ?: 0)+1
            byProduct[row.productId]=productCounts[row.productId]==1 ? row : null
        }
    }
    if (page.size()<500) break
    offset+=500
}
def lines=ec.entity.find('mantle.account.invoice.InvoiceItem').condition('invoiceId',invoiceId)
    .orderBy('invoiceItemSeqId').limit(items.size()).useCache(false).list()
items.eachWithIndex { entry,index ->
    def line=lines[index]
    def src=entry.originalInvoiceItemSeqId ? bySeq[entry.originalInvoiceItemSeqId] :
        (entry.productId ? byProduct[entry.productId] : soleSource)
    // Do not keep defaults taken from today's product when the source is ambiguous/incomplete.
    line.hsnSacCode = entry.productTaxCode ?: src?.hsnSacCode ?: src?.productTaxCode ?: null
    line.uqcCode = entry.uqcCode ?: src?.uqcCode ?: null
    line.update()
}
