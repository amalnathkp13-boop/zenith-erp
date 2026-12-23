// Disposable synthetic controls only; no commodity-rate classification or GST portal certification.
import groovy.json.JsonSlurper
assert System.getProperty('tax.qa.disposable') == 'true'
assert ec.user.username == 'tax.qa' && ec.user.getPreference('ACTIVE_ORGANIZATION') == 'TAX_QA_A'
def checks=[]
def check={name,ok -> assert ok:name;checks << name}
def call={name,args -> def out=ec.service.sync().name(name).parameters(args).call();assert !ec.message.hasError():ec.message.errorsString;out}
def invoice={id -> ec.entity.find('mantle.account.invoice.Invoice').condition('invoiceId',id).useCache(false).one()}
def item={id -> ec.entity.find('mantle.account.invoice.InvoiceItem').condition('invoiceId',id).useCache(false).one()}
def make={String suffix,Map values=[:] ->
    def id='TAX_QA_HSN_'+suffix
    def header=[invoiceId:id,invoiceTypeEnumId:'InvoiceSales',fromPartyId:'TAX_QA_A',toPartyId:'TAX_QA_CUST',statusId:(values.legacy ? 'InvoiceFinalized':'InvoiceInProcess'),currencyUomId:'INR',invoiceDate:java.sql.Timestamp.valueOf((values.date ?: '2026-08-12')+' 12:00:00'),supplierGstin:'29ABCDE1234F1ZW',supplierStateCode:'29',buyerGstin:values.b2c ? '' : '27ABCDE1234F1Z0',placeOfSupplyStateCode:'27']
    ec.entity.makeValue('mantle.account.invoice.Invoice').setAll(header).create()
    BigDecimal base=(values.base ?: 100G) as BigDecimal, rate=values.containsKey('rate') ? values.rate as BigDecimal : 18G
    def line=[invoiceId:id,invoiceItemSeqId:'01',itemTypeEnumId:'ItemProduct',productId:values.product,description:'Disposable HSN control',quantity:values.qty ?: 1G,amount:base/(values.qty ?: 1G),taxableAmount:base,igstRate:rate,igstAmount:base*rate/100,cgstAmount:0G,sgstAmount:0G,cessAmount:values.cess ?: 0G,gstSupplyType:(values.supplyType ?: 'Taxable')]
    if (!values.snapshotFromProduct) line += [hsnSacCode:values.containsKey('hsn') ? values.hsn : '1001',uqcCode:values.containsKey('uqc') ? values.uqc : 'NOS']
    ec.entity.makeValue('mantle.account.invoice.InvoiceItem').setAll(line).create()
    // Fixture setup restores header totals after Mantle line EECA, as in the base Tax QA fixture.
    ec.entity.find('mantle.account.invoice.Invoice').condition('invoiceId',id).useCache(false).one().setAll(header+[statusId:values.draft ? 'InvoiceInProcess':'InvoiceFinalized',invoiceTotal:base+base*rate/100+(values.cess ?: 0G),totalTaxableAmount:base,totalIgst:base*rate/100,totalCgst:0G,totalSgst:0G,totalCess:values.cess ?: 0G,originalInvoiceId:values.original,invoiceTypeEnumId:values.kind ?: 'InvoiceSales']).update()
    id
}
def generate={period -> call('zenith.india.Gstr1Services.generate#Gstr1Data',[organizationPartyId:'TAX_QA_A',returnPeriod:period])}
def json={f -> new JsonSlurper().parseText(ec.entity.find('zenith.erp.india.gstr1.Gstr1Filing').condition('filingId',f.filingId).one().jsonPayload)}
def begin=ec.transaction.begin(null);assert begin
try {
    def first=make('NOS',[qty:10G,base:100G,cess:2G])
    make('NOS2',[qty:3G,base:30G,rate:18.0G])
    make('KGS',[qty:2G,base:50G,uqc:'KGS'])
    make('B2C',[qty:4G,base:40G,b2c:true])
    make('SERVICE',[qty:5G,base:60G,hsn:'998314',uqc:'NA',b2c:true])
    make('CREDIT',[qty:2G,base:20G,original:first,kind:'InvoiceCreditMemo'])
    make('DEBIT',[qty:1G,base:10G,original:first,kind:'InvoiceSalesDebit'])
    make('RATE5',[qty:1G,base:20G,rate:5G])
    make('LEADING',[qty:1G,base:10G,hsn:'0101',b2c:true])
    make('DRAFT',[base:90000G,draft:true])
    def generated=generate('082026'), payload=json(generated), b=payload.hsn.hsn_b2b,c=payload.hsn.hsn_b2c
    check('Only nine issued documents included',generated.invoiceCount==9)
    check('Post-May 2025 exports separate recipient tables',b.size()==3 && c.size()==3 && !payload.hsn.containsKey('data'))
    def nos=b.find{it.hsn_sc=='1001' && it.uqc=='NOS' && it.rt==18G}
    check('Same code/unit/rate merges with signed notes',nos.qty==12G && nos.txval==120G)
    check('Tax and cess reconcile after signed notes',nos.iamt==21.60G && nos.csamt==2G)
    check('Kilograms are never added to numbers',b.find{it.uqc=='KGS'}?.qty==2G && b.find{it.uqc=='KGS'}?.txval==50G)
    check('Rates remain distinct',b.find{it.rt==5G}?.txval==20G)
    check('B2C remains separate from B2B for identical HSN',c.find{it.hsn_sc=='1001'}?.txval==40G)
    check('Service reports NA with zero quantity',c.find{it.hsn_sc=='998314'}?.uqc=='NA' && c.find{it.hsn_sc=='998314'}?.qty==0G)
    check('Leading zeros retained as text',c.any{it.hsn_sc=='0101'})
    check('HSN totals reconcile all issued supplies and notes',(b+c).sum{it.txval}==300G)
    check('Independent sequential row numbers in each table',b*.num==[1,2,3] && c*.num==[1,2,3])
    make('LEGACYB',[date:'2025-04-12',qty:2G,base:20G])
    make('LEGACYC',[date:'2025-04-12',qty:3G,base:30G,b2c:true])
    def legacy=json(generate('042025'))
    check('April 2025 keeps combined legacy table',legacy.hsn.data.size()==1 && legacy.hsn.data[0].qty==5G && legacy.hsn.data[0].uqc=='NOS')
    make('MAYB',[date:'2025-05-12',base:20G])
    make('MAYC',[date:'2025-05-12',base:30G,b2c:true])
    def may=json(generate('052025'))
    check('May 2025 starts separate tables',may.hsn.hsn_b2b.size()==1 && may.hsn.hsn_b2c.size()==1)
    def snap=make('SNAP',[date:'2026-09-12',product:'TAX_QA_P18',snapshotFromProduct:true])
    check('New product line snapshots HSN and UQC',item(snap).hsnSacCode=='1001' && item(snap).uqcCode=='NOS')
    def product=ec.entity.find('mantle.product.Product').condition('productId','TAX_QA_P18').useCache(false).one()
    product.hsnCode='0101';product.uqcEnumId='KGS';product.update()
    def changed=json(generate('092026'))
    check('Later product edits never change issued HSN/unit',changed.hsn.hsn_b2b.first().hsn_sc=='1001' && changed.hsn.hsn_b2b.first().uqc=='NOS')
    def note=call('zenith.sales.SalesInvoiceServices.create#CreditNote',[originalInvoiceId:snap,reason:'Disposable snapshot check',items:[[productId:'TAX_QA_P18',quantity:1,unitAmount:10]]]).invoiceId
    check('Native product note copies original rather than changed product HSN',item(note).hsnSacCode=='1001')
    check('Native product note copies original rather than changed product UQC',item(note).uqcCode=='NOS')
    check('Note creation leaves issued original metadata unchanged',item(snap).hsnSacCode=='1001' && item(snap).uqcCode=='NOS')

    check('Saved filing export remains byte-for-byte unchanged',call('zenith.india.Gstr1Services.export#Gstr1Json',[filingId:generated.filingId]).jsonPayload==ec.entity.find('zenith.erp.india.gstr1.Gstr1Filing').condition('filingId',generated.filingId).one().jsonPayload)
    make('SERVICE_NOS',[date:'2026-11-12',hsn:'998314',uqc:'NOS',base:20G])
    make('SERVICE_PCS',[date:'2026-11-12',hsn:'998314',uqc:'PCS',base:30G])
    make('NON_GST',[date:'2026-11-12',hsn:'',uqc:'',base:40G,rate:0G,supplyType:'NonGst'])
    def revised=json(generate('112026'))
    check('Service NOS and PCS combine as reporting NA with zero quantity',revised.hsn.hsn_b2b.size()==1 && revised.hsn.hsn_b2b[0].uqc=='NA' && revised.hsn.hsn_b2b[0].qty==0G && revised.hsn.hsn_b2b[0].txval==50G)
    check('NonGst without HSN stays outside Table 12',revised.hsn.hsn_b2b.every{it.hsn_sc} && revised.hsn.hsn_b2b.sum{it.txval}==50G)
    check('NonGst remains in Table 8',revised.nil.inv.any{it.ngsup_amt==40G})
    def before=item(first).getPlainValueMap(0)
    generate('082026')
    check('Regeneration never modifies issued lines',item(first).getPlainValueMap(0)==before)
} finally {
    ec.transaction.rollback(begin,'Disposable HSN controls removed',null)
    ec.message.clearErrors()
}
// Historical gaps create a reviewable draft without fabricating units or allowing export.
assert !ec.entity.find('zenith.erp.india.gstr1.Gstr1Filing').condition('organizationPartyId','TAX_QA_A').condition('returnPeriod','102026').count()
def prior=generate('102026')
def saved=ec.entity.find('zenith.erp.india.gstr1.Gstr1Filing').condition('filingId',prior.filingId).one().jsonPayload
try {
    for (bad in [[hsn:'',uqc:'NOS'],[hsn:'1001',uqc:''],[hsn:'1001',uqc:'ZZZ'],[hsn:'100',uqc:'NOS'],[hsn:'1001',uqc:'NA']]) {
        def negative=ec.transaction.begin(null)
        try {
            def invalid=make('INVALID',[date:'2026-10-12',legacy:true]+bad)
            def draft=generate('102026')
            def filing=ec.entity.find('zenith.erp.india.gstr1.Gstr1Filing').condition('filingId',draft.filingId).one()
            check('Historical gap creates review draft '+bad,filing.hsnReviewCount==1 && !filing.jsonPayload)
            ec.service.sync().name('zenith.india.Gstr1Services.export#Gstr1Json').parameters([filingId:filing.filingId]).call()
            check('Incomplete historical draft cannot export '+bad,ec.message.hasError())
        } finally {
            ec.transaction.rollback(negative,'Disposable invalid source removed',null)
            ec.message.clearErrors()
        }
        check('Rollback preserves prior draft '+bad,ec.entity.find('zenith.erp.india.gstr1.Gstr1Filing').condition('filingId',prior.filingId).one()?.jsonPayload==saved)
    }
} finally {
    ec.entity.find('zenith.erp.india.gstr1.Gstr1Filing').condition('filingId',prior.filingId).condition('organizationPartyId','TAX_QA_A').deleteAll()
}
def reviewTxn=ec.transaction.begin(300);assert reviewTxn
try {
    def legacy=make('REVIEW',[date:'2026-12-12',legacy:true,hsn:'1001',uqc:null])
    def source=item(legacy).getPlainValueMap(0)
    def draft=generate('122026')
    def filing=ec.entity.find('zenith.erp.india.gstr1.Gstr1Filing').condition('filingId',draft.filingId).one()
    check('Legacy review identifies the exact invoice line',filing.hsnReviewCount==1 && filing.hsnReviewDetails.contains(legacy))
    call('zenith.india.Gstr1Services.create#Gstr1HsnReview',[organizationPartyId:'TAX_QA_A',invoiceId:legacy,invoiceItemSeqId:'01',
        hsnSacCode:'1001',uqcCode:'NOS',reason:'Disposable source-document verification'])
    def refreshed=generate('122026'), payload=json(refreshed)
    check('Reviewed metadata allows a complete export',payload.hsn.hsn_b2b[0].uqc=='NOS')
    check('Review never edits the issued invoice',item(legacy).getPlainValueMap(0)==source)
    def audit=ec.entity.find('zenith.erp.india.gstr1.Gstr1HsnReview').condition('organizationPartyId','TAX_QA_A').condition('invoiceId',legacy).one()
    check('Review records actor, reason and timestamp',audit.reviewedBy && audit.reviewedAt && audit.reason)
    def foreignTxn=ec.transaction.begin(300);assert foreignTxn
    def foreignRejected=false
    try {
        ec.service.sync().name('zenith.india.Gstr1Services.create#Gstr1HsnReview').parameters([
            organizationPartyId:'TAX_QA_B',invoiceId:legacy,invoiceItemSeqId:'01',hsnSacCode:'1001',uqcCode:'NOS',
            reason:'Cross-organization rejection control']).call()
        foreignRejected=ec.message.hasError()
    } finally {ec.transaction.rollback(foreignTxn,'Disposable foreign review control removed',null);ec.message.clearErrors()}
    check('Foreign organization cannot add a reviewed override',foreignRejected)
} finally {ec.transaction.rollback(reviewTxn,'Disposable reviewed metadata removed',null);ec.message.clearErrors()}
gstr1HsnResult=[passed:checks.size(),checks:checks]
