// Warn before issue; GST enrichment never blocks checkout, revision or backlog mirroring.
// This never edits issued documents or reads a current product master during filing.
def org = originalValue.fromPartyId
if (!org || entityValue.fromPartyId != org) throw new org.moqui.entity.EntityException('Invoice issuer cannot change while issuing.')
def config = ec.entity.find('zenith.erp.india.IndiaGstConfig').condition('organizationPartyId',org).useCache(false).one()
if (!config?.gstin && !entityValue.supplierGstin) return
int offset = 0
while (true) {
    def lines = ec.entity.find('mantle.account.invoice.InvoiceItem').condition('invoiceId',entityValue.invoiceId)
        .condition('itemTypeEnumId','in',['ItemProduct','ItemService']).orderBy('invoiceItemSeqId')
        .offset(offset).limit(500).useCache(false).list()
    for (def line : lines) {
        def metadata = ec.service.sync().name('zenith.india.GstServices.resolve#HsnSummaryMetadata')
            .parameters([hsnSacCode:line.hsnSacCode ?: line.productTaxCode,uqcCode:line.uqcCode,gstSupplyType:line.gstSupplyType]).call()
        if (!metadata.valid) {
            ec.message.addMessage('Tax details need review for invoice line '+line.invoiceItemSeqId+'. Issue can continue; review HSN/UQC before GSTR-1 export.')
        }
    }
    if (lines.size() < 500) break
    offset += 500
}
