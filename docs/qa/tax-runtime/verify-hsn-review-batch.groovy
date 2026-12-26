// Disposable regression for audited batch reconciliation. Existing synthetic source controls only.
assert System.getProperty('tax.qa.disposable')=='true'
assert ec.user.username=='tax.qa' && ec.user.getPreference('ACTIVE_ORGANIZATION')=='TAX_QA_A'
def checks=[]
def check={name,ok -> assert ok:name;checks << name}
def call={args -> ec.service.sync().name('zenith.india.Gstr1Services.create#Gstr1HsnReviews').parameters([organizationPartyId:'TAX_QA_A']+args).call()}
def setup={count ->
    def id='TAX_QA_HSN_BATCH'
    ec.entity.makeValue('mantle.account.invoice.Invoice').setAll([invoiceId:id,fromPartyId:'TAX_QA_A',toPartyId:'TAX_QA_CUST',invoiceTypeEnumId:'InvoiceSales',statusId:'InvoiceFinalized',currencyUomId:'INR',invoiceDate:java.sql.Timestamp.valueOf('2026-12-12 12:00:00')]).create()
    for (int n=1;n<=count;n++) ec.entity.makeValue('mantle.account.invoice.InvoiceItem').setAll([
        invoiceId:id,invoiceItemSeqId:String.format('%03d',n),itemTypeEnumId:(n==count ? 'ItemShipping':'ItemProduct'),hsnSacCode:'1001',quantity:1G,amount:100G]).create()
    ec.entity.find('mantle.account.invoice.Invoice').condition('invoiceId',id).one().setAll([invoiceTotal:count*100G,totalTaxableAmount:count*100G,totalTaxAmount:0G,totalCgst:0G,totalSgst:0G,totalIgst:0G,totalCess:0G]).update()
    (1..count).collect {n -> [invoiceId:id,invoiceItemSeqId:String.format('%03d',n),hsnSacCode:'1001',uqcCode:'NOS',reason:'Disposable source-document verification']}
}
def auditCount={ec.entity.find('zenith.erp.india.gstr1.Gstr1HsnReview').condition('organizationPartyId','TAX_QA_A').condition('invoiceId','TAX_QA_HSN_BATCH').count()}
def began=ec.transaction.begin(300);assert began
try {
    def rows=setup(500)
    def before=ec.entity.find('mantle.account.invoice.InvoiceItem').condition('invoiceId','TAX_QA_HSN_BATCH').orderBy('invoiceItemSeqId').limit(500).list()*.getPlainValueMap(0)
    def out=call([reviewRows:rows])
    check('A source-verified 500-line batch succeeds beyond the 50-line display',!ec.message.hasError() && out.reviewedCount==500 && auditCount()==500)
    def after=ec.entity.find('mantle.account.invoice.InvoiceItem').condition('invoiceId','TAX_QA_HSN_BATCH').orderBy('invoiceItemSeqId').limit(500).list()*.getPlainValueMap(0)
    check('Batch leaves every issued source line unchanged',after==before)
    def fee=ec.entity.find('zenith.erp.india.gstr1.Gstr1HsnReview').condition('organizationPartyId','TAX_QA_A').condition('invoiceId','TAX_QA_HSN_BATCH').condition('invoiceItemSeqId','500').one()
    check('Non-product/service line gaps can be reviewed',fee?.uqcCode=='NOS')
    check('Every batch row retains reviewer and source reason',fee.reviewedBy==ec.user.userId && fee.reviewedAt && fee.reason=='Disposable source-document verification')
    def generated=ec.service.sync().name('zenith.india.Gstr1Services.generate#Gstr1Data').parameters([organizationPartyId:'TAX_QA_A',returnPeriod:'122026']).call()
    assert !ec.message.hasError():ec.message.errorsString
    def filing=ec.entity.find('zenith.erp.india.gstr1.Gstr1Filing').condition('filingId',generated.filingId).one()
    def exported=ec.service.sync().name('zenith.india.Gstr1Services.export#Gstr1Json').parameter('filingId',filing.filingId).call()
    check('All batch reviews regenerate and export the historical period',!ec.message.hasError() && filing.hsnReviewCount==0 && exported.jsonPayload)

} finally {ec.transaction.rollback(began,'Disposable batch removed',null);ec.message.clearAll()}
for (def kind : ['invalid-last','duplicate','foreign','too-large','blank-reason']) {
    def txn=ec.transaction.begin(300);assert txn
    try {
        def rows=setup(2)
        if (kind=='invalid-last') rows[1].uqcCode='ZZZ'
        if (kind=='duplicate') rows[1]=rows[0]
        if (kind=='foreign') {
            ec.entity.makeValue('mantle.account.invoice.Invoice').setAll([invoiceId:'TAX_QA_FOREIGN_INVOICE',fromPartyId:'TAX_QA_B',toPartyId:'TAX_QA_CUST',invoiceTypeEnumId:'InvoiceSales',statusId:'InvoiceFinalized',currencyUomId:'INR']).create()
            ec.entity.makeValue('mantle.account.invoice.InvoiceItem').setAll([invoiceId:'TAX_QA_FOREIGN_INVOICE',invoiceItemSeqId:'002',itemTypeEnumId:'ItemProduct',hsnSacCode:'1001']).create()
            rows[1].invoiceId='TAX_QA_FOREIGN_INVOICE'
        }
        if (kind=='too-large') rows=(1..501).collect {rows[0]}
        if (kind=='blank-reason') rows[1].reason=' '
        call([reviewRows:rows])
        check('Invalid batch is atomic: '+kind,ec.message.hasError())
    } finally {ec.transaction.rollback(txn,'Disposable invalid batch removed',null);ec.message.clearAll()}
    check('Rejected batch leaves no audit records: '+kind,auditCount()==0)
}
def paste=ec.transaction.begin(300);assert paste
try {
    def rows=setup(2)
    def text=rows.collect {r -> [r.invoiceId,r.invoiceItemSeqId,r.hsnSacCode,r.uqcCode,r.reason].join('\t')}.join('\n')
    def out=call([reviewText:text])
    check('Spreadsheet tab-separated review uses the same audited path',!ec.message.hasError() && out.reviewedCount==2 && auditCount()==2)
} finally {ec.transaction.rollback(paste,'Disposable pasted batch removed',null);ec.message.clearAll()}
hsnReviewBatchResult=[passed:checks.size(),checks:checks]
