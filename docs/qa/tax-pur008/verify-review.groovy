// Optional disposable-runtime helper. All controls roll back at the end of this request.
if (System.getProperty('pos.qa.disposable') != 'true' ||
        new File(ec.factory.runtimePath).parentFile.name != 'tax-pur008-runtime' ||
        ec.user.username != 'purchase.pricing.qa' || ec.user.getPreference('ACTIVE_ORGANIZATION') != 'PP_QA_A') {
    ec.web.response.setStatus(403)
    return
}
if (ec.web.parameters.reviewCase == 'seedLegacy') {
    def id = 'PUR008_REVIEW_LEGACY_DRAFT'
    def note = ec.entity.find('mantle.account.invoice.Invoice').condition('invoiceId',id).useCache(false).one()
    if (!note) {
        ec.entity.makeValue('mantle.account.invoice.Invoice').setAll([invoiceId:id,invoiceTypeEnumId:'InvoiceDebitNote',statusId:'InvoiceInProcess',fromPartyId:'PP_QA_VENDOR_A',toPartyId:'PP_QA_A',currencyUomId:'INR',invoiceDate:ec.user.nowTimestamp,invoiceTotal:118G,totalTaxableAmount:100G,totalTaxAmount:18G,vendorInvoiceNumber:'PUR008-LEGACY-DRAFT-REVIEW']).create()
        ec.entity.makeValue('mantle.account.invoice.InvoiceItem').setAll([invoiceId:id,invoiceItemSeqId:'00001',productId:'PP_QA_PRODUCT_A',quantity:1G,amount:100G,taxableAmount:100G,totalTaxAmount:18G,description:'Disposable saved stock-return draft']).create()
    } else if (note.toPartyId != 'PP_QA_A' || note.vendorInvoiceNumber != 'PUR008-LEGACY-DRAFT-REVIEW') {throw new IllegalStateException('Unexpected existing review id')}
    ec.web.sendJsonResponse([passed:true,invoiceId:id,retainedForLocalReview:true]);return
}
def checks = []
def check = { label, passed -> if (!passed) throw new IllegalStateException(label); checks.add(label) }
def read = { entity -> ec.entity.find(entity).useCache(false) }
def source = read('mantle.account.invoice.Invoice').condition('vendorInvoiceNumber','PUR008-BASELINE').condition('toPartyId','PP_QA_A').one()
def sourceSnapshot = new LinkedHashMap(source)
def stockBefore = read('mantle.product.asset.Asset').condition('ownerPartyId','PP_QA_A').list().collect { new LinkedHashMap(it) }
def issuanceBefore = read('mantle.product.issuance.AssetIssuance').list().size()
def reconcile = { id -> ec.service.sync().name('zenith.purchase.LinkedReturnServices.get#Reconciliation').parameters([invoiceId:id]).call() }
def main = reconcile(source.invoiceId)
check('Partial posted return retains 944 payable', main.netPayable == 944G && main.creditTotal == 236G)
def full = read('mantle.account.invoice.Invoice').condition('toPartyId','PP_QA_A').condition('invoiceTypeEnumId','InvoicePurchase').list().find { it.vendorInvoiceNumber?.endsWith('-QAPPS') && read('zenith.erp.purchase.PurchaseReturnLink').condition('originalInvoiceId',it.invoiceId).condition('postedDate','is-not-null',null).count() == 2 }
check('Full return leaves zero payable', full && reconcile(full.invoiceId).netPayable == 0G)
def batch = ec.service.sync().name('zenith.purchase.LinkedReturnServices.get#Reconciliations').parameters([invoiceIds:[source.invoiceId,full.invoiceId,'PP_QA_BILL_B']]).call().reconciliations
check('Batch omits foreign organization bills', batch.size() == 2 && !batch.containsKey('PP_QA_BILL_B'))
check('Batch and single results agree', batch[source.invoiceId] == main)
def large = ec.service.sync().name('zenith.purchase.LinkedReturnServices.get#Reconciliations').parameters([invoiceIds:(1..501).collect { stampId -> 'PUR008_ABSENT_'+stampId } + [source.invoiceId]]).call().reconciliations
check('Batch handles more than 500 requested ids without broadening scope', large.size() == 1 && large[source.invoiceId] == main)
def stamp = 'PUR008_REVIEW_' + System.nanoTime()
def makeInvoice = { suffix, overrides ->
    def values = [invoiceId:stamp+suffix, invoiceTypeEnumId:'InvoicePurchase',statusId:'InvoiceInProcess',
        fromPartyId:'PP_QA_VENDOR_A',toPartyId:'PP_QA_A',currencyUomId:'INR',invoiceDate:ec.user.nowTimestamp,
        invoiceTotal:1180G,totalTaxableAmount:1000G,totalTaxAmount:180G,appliedPaymentsTotal:0G]
    values.putAll(overrides)
    ec.entity.makeValue('mantle.account.invoice.Invoice').setAll(values).create()
    values.invoiceId
}
def paid = makeInvoice('_PAID',[appliedPaymentsTotal:180G,roundOffAmount:1G])
check('Payments and recorded round-off are counted once', reconcile(paid).netPayable == 1001G)
def overpaid = makeInvoice('_OVERPAID',[appliedPaymentsTotal:1200G])
check('Overpaid bill has zero outstanding', reconcile(overpaid).netPayable == 0G)
def writtenOff = makeInvoice('_WRITTEN_OFF',[statusId:'InvoiceWriteOff'])
check('Written-off bill remains zero outstanding', reconcile(writtenOff).netPayable == 0G)
def fallback = makeInvoice('_FALLBACK',[invoiceTotal:null])
check('Missing legacy total uses recorded base plus tax', reconcile(fallback).netTotal == 1180G)
def noteId = stamp+'_NOTE'
ec.entity.makeValue('mantle.account.invoice.Invoice').setAll([invoiceId:noteId,invoiceTypeEnumId:'InvoiceDebitNote',statusId:'InvoiceInProcess',fromPartyId:'PP_QA_VENDOR_A',toPartyId:'PP_QA_A',currencyUomId:'INR',invoiceDate:ec.user.nowTimestamp,invoiceTotal:236G,totalTaxableAmount:200G,totalTaxAmount:36G]).create()
def link = ec.entity.makeValue('zenith.erp.purchase.PurchaseReturnLink').setAll([invoiceId:noteId,originalInvoiceId:paid]).create()
check('Draft return excluded', reconcile(paid).creditTotal == 0G)
link.set('postedDate',ec.user.nowTimestamp).update()
check('Posted return subtracts after payments', reconcile(paid).netPayable == 765G)
def note = read('mantle.account.invoice.Invoice').condition('invoiceId',noteId).forUpdate(true).one()
note.set('currencyUomId','USD').update()
check('Different-currency return cannot reduce payable', reconcile(paid).creditTotal == 0G)
note.setAll([currencyUomId:'INR',fromPartyId:'PP_QA_VENDOR_B']).update()
check('Different-supplier return cannot reduce payable', reconcile(paid).creditTotal == 0G)
note.setAll([fromPartyId:'PP_QA_VENDOR_A',toPartyId:'PP_QA_B']).update()
check('Foreign-organization return cannot reduce payable', reconcile(paid).creditTotal == 0G)
note.set('toPartyId','PP_QA_A').update()
link.delete()
ec.entity.makeValue('mantle.account.invoice.InvoiceItem').setAll([invoiceId:noteId,invoiceItemSeqId:'00001',productId:'PP_QA_PRODUCT_A',quantity:1G,amount:100G]).create()
def drafts = ec.service.sync().name('zenith.purchase.ReturnServices.get#UnlinkedStockReturnDrafts').parameters([invoiceIds:[noteId,source.invoiceId,'PP_QA_BILL_B']]).call().draftIds
check('Scoped audit identifies an existing unlinked stock draft', drafts == [noteId])
note.set('toPartyId','PP_QA_B').update()
def foreignDrafts = ec.service.sync().name('zenith.purchase.ReturnServices.get#UnlinkedStockReturnDrafts').parameters([invoiceIds:[noteId]]).call().draftIds
check('Draft audit never exposes another organization draft', !foreignDrafts)
note.set('toPartyId','PP_QA_A').update()
def reviewCase = ec.web.parameters.reviewCase ?: 'arithmetic'
def finish = {
    ec.message.clearErrors()
    ec.transaction.setRollbackOnly('Rollback disposable purchase return review controls',null)
    ec.web.sendJsonResponse([passed:true,checks:checks,rolledBack:true])
}
check('Issued source bill is unchanged', new LinkedHashMap(read('mantle.account.invoice.Invoice').condition('invoiceId',source.invoiceId).one()) == sourceSnapshot)
check('Arithmetic controls leave stock unchanged', read('mantle.product.asset.Asset').condition('ownerPartyId','PP_QA_A').list().collect { new LinkedHashMap(it) } == stockBefore)
if (reviewCase == 'arithmetic') {finish();return}
if (reviewCase == 'legacy') {
    ec.service.sync().name('zenith.purchase.ReturnServices.update#PurchaseReturn').parameters([invoiceId:noteId,updates:[statusId:'InvoiceFinalized']]).call()
    check('Existing stock draft remains blocked with replacement instructions', ec.message.getErrorsString().contains('saved draft is preserved'))
    finish();return
}
def editable = read('mantle.account.invoice.Invoice').condition('toPartyId','PP_QA_A').condition('invoiceTypeEnumId','InvoiceDebitNote').condition('statusId','InvoiceInProcess').list().find { n ->
    read('zenith.erp.purchase.PurchaseReturnLink').condition('invoiceId',n.invoiceId).count() && read('mantle.account.invoice.InvoiceItem').condition('invoiceId',n.invoiceId).count()
}
check('Existing disposable linked draft available for posting guard', editable != null)
check('Buyer accounting preferences absent in the disposable control', !read('mantle.ledger.config.PartyAcctgPreference').condition('organizationPartyId','PP_QA_A').count())
if (reviewCase == 'missingMapping') {
    ec.entity.makeValue('mantle.ledger.config.PartyAcctgPreference').setAll([organizationPartyId:'PP_QA_A',baseCurrencyUomId:'INR']).create()
} else if (reviewCase != 'missingPreferences') {throw new IllegalArgumentException('Unknown review case')}
ec.service.sync().name('zenith.purchase.LinkedReturnServices.post#Return').parameters([invoiceId:editable.invoiceId]).call()
check(reviewCase == 'missingMapping' ? 'Missing approved transaction mapping rejects posting' : 'Missing buyer accounting preferences reject posting',
        ec.message.getErrorsString().contains(reviewCase == 'missingMapping' ? 'approved supplier-return accounting treatment' : 'buying organization accounting preferences'))
// Failed native services mark the transaction rollback-only. Check committed stock and drafts in the separate runner request.
finish()
