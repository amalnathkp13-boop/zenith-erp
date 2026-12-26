// Disposable controls; real pre-update EECA, no issued customer records.
assert System.getProperty('tax.qa.disposable') == 'true'
assert ec.user.username == 'tax.qa' && ec.user.getPreference('ACTIVE_ORGANIZATION') == 'TAX_QA_A'
def checks=[]
def check={label,ok -> assert ok:label;checks << label}
def resolve={args -> ec.service.sync().name('zenith.india.GstServices.resolve#HsnSummaryMetadata').parameters(args).call()}
for (def unit : ['NOS','PCS','NA']) {
    def service=resolve([hsnSacCode:'998314',uqcCode:unit])
    check('Service billing unit '+unit+' reports NA',service.valid && service.uqc=='NA' && service.serviceHsn)
}
check('NonGst permits missing HSN/unit',resolve([gstSupplyType:'NonGst']).valid)
check('Goods cannot use NA',!resolve([hsnSacCode:'1001',uqcCode:'NA']).valid)
check('Code leading zeros and normalized unit preserved',resolve([hsnSacCode:'0101',uqcCode:' nos ']).hsn=='0101' && resolve([hsnSacCode:'0101',uqcCode:' nos ']).uqc=='NOS')

def draft={code,unit,type='Taxable' ->
    def id='TAX_QA_HSN_ISSUE'
    ec.entity.makeValue('mantle.account.invoice.Invoice').setAll([invoiceId:id,fromPartyId:'TAX_QA_A',toPartyId:'TAX_QA_CUST',invoiceTypeEnumId:'InvoiceSales',statusId:'InvoiceInProcess',currencyUomId:'INR']).create()
    ec.entity.makeValue('mantle.account.invoice.InvoiceItem').setAll([invoiceId:id,invoiceItemSeqId:'01',itemTypeEnumId:'ItemProduct',quantity:1G,amount:100G,hsnSacCode:code,uqcCode:unit,gstSupplyType:type]).create()
    ec.entity.find('mantle.account.invoice.Invoice').condition('invoiceId',id).useCache(false).one()
}
for (def bad : [[hsn:'',uqc:'NOS'],[hsn:'1001',uqc:null],[hsn:'1001',uqc:'ZZZ'],[hsn:'1001',uqc:'NA']]) {
    def began=ec.transaction.begin(300);assert began
    def rejected=false
    def rejectionDetail=''
    try {
        def inv=draft(bad.hsn,bad.uqc)
        try { inv.statusId='InvoiceFinalized';inv.update() }
        catch (org.moqui.entity.EntityException error) { rejectionDetail=error.toString()+' '+(error.cause?.toString() ?: '') }
        rejectionDetail += ec.message.errorsString ?: ''
        rejected=!ec.message.hasError() && inv.statusId=='InvoiceFinalized' && ec.message.messagesString.contains('Tax details need review')
    } finally {ec.transaction.rollback(began,'Disposable rejected issue removed',null);ec.message.clearErrors()}
    check('Issue warns without blocking incomplete metadata '+bad+' '+(rejected ? '' : rejectionDetail),rejected)
}
for (def good : [[hsn:'1001',uqc:'NOS',type:'Taxable'],[hsn:'998314',uqc:'PCS',type:'Taxable'],[hsn:null,uqc:null,type:'NonGst']]) {
    def began=ec.transaction.begin(300);assert began
    try {
        def inv=draft(good.hsn,good.uqc,good.type)
        inv.statusId='InvoiceFinalized';inv.update()
        check('Valid draft issues '+good,ec.entity.find('mantle.account.invoice.Invoice').condition('invoiceId',inv.invoiceId).one().statusId=='InvoiceFinalized')
        def line=ec.entity.find('mantle.account.invoice.InvoiceItem').condition('invoiceId',inv.invoiceId).one().getPlainValueMap(0)
        inv.statusId='InvoiceSent';inv.update()
        check('Later issued status leaves snapshots unchanged '+good,ec.entity.find('mantle.account.invoice.InvoiceItem').condition('invoiceId',inv.invoiceId).one().getPlainValueMap(0)==line)
    } finally {ec.transaction.rollback(began,'Disposable accepted issue removed',null);ec.message.clearErrors()}
}
def paged=ec.transaction.begin(300);assert paged
def pageRejected=false
try {
    def inv=draft('1001','NOS')
    for (int n=2;n<=501;n++) ec.entity.makeValue('mantle.account.invoice.InvoiceItem').setAll([
        invoiceId:inv.invoiceId,invoiceItemSeqId:String.format('%03d',n),itemTypeEnumId:'ItemProduct',
        quantity:1G,amount:100G,hsnSacCode:'1001',uqcCode:(n==501 ? null:'NOS'),gstSupplyType:'Taxable']).create()
    def pageError=''
    try {inv.statusId='InvoiceFinalized';inv.update()} catch (org.moqui.entity.EntityException error) {pageError=error.toString()+' '+(error.cause?.toString() ?: '')}
    pageError += ec.message.errorsString ?: ''
    pageRejected=!ec.message.hasError() && inv.statusId=='InvoiceFinalized' && ec.message.messagesString.contains('line 501')
} finally {ec.transaction.rollback(paged,'Disposable second-page metadata controls removed',null);ec.message.clearErrors()}
check('Issue warns for metadata after the first 500 lines without blocking',pageRejected)
def nonGstOrg=ec.transaction.begin(300);assert nonGstOrg
try {
    ec.entity.find('zenith.erp.india.IndiaGstConfig').condition('organizationPartyId','TAX_QA_A').one().set('gstin',null).update()
    def inv=draft(null,null)
    inv.statusId='InvoiceFinalized';inv.update()
    check('A non-GST-configured organization retains its invoice issue path',ec.entity.find('mantle.account.invoice.Invoice').condition('invoiceId',inv.invoiceId).one().statusId=='InvoiceFinalized')
} finally {ec.transaction.rollback(nonGstOrg,'Disposable non-GST config control removed',null);ec.message.clearErrors()}
hsnIssueResult=[passed:checks.size(),checks:checks]
