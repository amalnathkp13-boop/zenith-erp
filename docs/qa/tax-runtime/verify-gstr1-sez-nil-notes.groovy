// Run only against the disposable Tax QA fixture, outside an existing transaction.
// All test invoices and return snapshots are rolled back, including failed generations.
import groovy.json.JsonOutput
import groovy.json.JsonSlurper

assert System.getProperty('tax.qa.disposable') == 'true'
assert ec.user.username == 'tax.qa'
assert ec.user.getPreference('ACTIVE_ORGANIZATION') == 'TAX_QA_A'
def checks=[]
def registeredBuyer, unregisteredBuyer
def check={name,condition -> assert condition : name; checks << name}
def call={name,args -> def out=ec.service.sync().name(name).parameters(args).call();assert !ec.message.hasError():ec.message.errorsString;out}
def invoice={id -> ec.entity.find('mantle.account.invoice.Invoice').condition('invoiceId',id).useCache(false).one()}
def line={id -> ec.entity.find('mantle.account.invoice.InvoiceItem').condition('invoiceId',id).one()}
def data={buyer,state,amount,meta=[:],types=['Taxable'],date='2026-03-15' ->
    [customer:buyer,date:date,docType:'Tax Invoice',taxEnabled:true,customerSnapshot:[name:'Disposable Tax QA',gstin:buyer==registeredBuyer?'33AAAPL1234C1Z5':'',state:state],
     meta:meta,lines:types.collect{[description:'Disposable '+it,hsn:'998314',uqc:'NA',qty:1,rate:amount,discount:0,tax:18,gstSupplyType:it]}]
}
def save={payload,action='finalize' -> call('zenith.sales.InvoiceWorkspaceServices.update#Workspace',[workspaceAction:action,payloadJson:JsonOutput.toJson(payload)]).result.record.id}
def makeNote={original,amount,kind='CREDIT' ->
    def service=kind=='CREDIT' ? 'zenith.sales.SalesInvoiceServices.create#CreditNote':'zenith.sales.SalesInvoiceServices.create#DebitNote'
    def id=call(service,[originalInvoiceId:original,reason:'Disposable note QA',items:[[itemDescription:'Disposable note line',quantity:1,unitAmount:amount,taxCategoryId:'GST_18']]]).invoiceId
    call('update#mantle.account.invoice.Invoice',[invoiceId:id,invoiceDate:java.sql.Timestamp.valueOf('2026-03-15 12:00:00')])
    ec.service.sync().name('update#mantle.account.invoice.Invoice').parameters([invoiceId:id,statusId:'InvoiceFinalized']).disableAuthz().call()
    assert !ec.message.hasError():ec.message.errorsString
    id
}
def generate={period -> call('zenith.india.Gstr1Services.generate#Gstr1Data',[organizationPartyId:'TAX_QA_A',returnPeriod:period,financialYear:'2025-2026'])}
def payload={id -> new JsonSlurper().parseText(ec.entity.find('zenith.erp.india.gstr1.Gstr1Filing').condition('filingId',id).one().jsonPayload)}
def began=ec.transaction.begin(null)
assert began
try {
    // Same report-supplied test GSTIN as the identity regression; never a live customer.
    registeredBuyer=ec.entity.find('mantle.party.Party').condition('partyId','TAX_QA_G1_REG').one()?.partyId ?: call('zenith.contacts.ContactServices.create#Contact',[partyTypeEnumId:'PtyOrganization',organizationName:'Disposable SEZ QA',gstin:'33AAAPL1234C1Z5',gstRegistrationType:'SEZ']).partyId
    unregisteredBuyer=ec.entity.find('mantle.party.Party').condition('partyId','TAX_QA_G1_UNREG').one()?.partyId ?: call('zenith.contacts.ContactServices.create#Contact',[partyTypeEnumId:'PtyOrganization',organizationName:'Disposable unregistered QA',regionGeoId:'27',countryGeoId:'IND']).partyId
    def ordinary=save(data(unregisteredBuyer,'27',100G,[:],['Taxable'],'2026-06-15'))
    def ordinaryReturn=call('zenith.india.Gstr1Services.generate#Gstr1Data',[organizationPartyId:'TAX_QA_A',returnPeriod:'062026'])
    def ordinaryJson=payload(ordinaryReturn.filingId)
    check('Ordinary return retains existing sections without empty additions',ordinaryJson.b2cs && !ordinaryJson.containsKey('nil') && !ordinaryJson.containsKey('cdnur'))
    def sezPaid=save(data(registeredBuyer,'33',100G,['sez-supply':true,'export-paid':true,'place-supply':'29']))
    check('SEZ with payment uses IGST even for same-state POS',invoice(sezPaid).totalIgst==18G && invoice(sezPaid).totalCgst==0G && invoice(sezPaid).invoiceTotal==118G)
    def sezUnpaid=save(data(registeredBuyer,'33',100G,['sez-supply':true,'export-paid':false]))
    check('SEZ without payment retains rate and charges no GST',invoice(sezUnpaid).invoiceTotal==100G && invoice(sezUnpaid).totalTaxAmount==0G && line(sezUnpaid).igstRate==18G)
    def nil=save(data(unregisteredBuyer,'27',100G,[:],['NilRated','Exempt','NonGst']))
    check('Three distinct zero-tax line snapshots survive save',ec.entity.find('mantle.account.invoice.InvoiceItem').condition('invoiceId',nil).list()*.gstSupplyType.toSet()==['NilRated','Exempt','NonGst'].toSet())
    check('Three zero-tax lines total 300',invoice(nil).invoiceTotal==300G && invoice(nil).totalTaxAmount==0G)
    def registeredNil=save(data(registeredBuyer,'33',20G,[:],['NilRated']))
    def intraNil=save(data(unregisteredBuyer,'29',30G,[:],['Exempt']))
    def intraRegistered=save(data(registeredBuyer,'33',40G,['place-supply':'29'],['NonGst']))
    def small=save(data(unregisteredBuyer,'27',100G,[:],['Taxable'],'2026-02-15'))
    def smallCredit=makeNote(small,10G)
    def smallDebit=makeNote(small,5G,'DEBIT')
    def historicSmall=save(data(unregisteredBuyer,'27',100001G,[:],['Taxable'],'2024-07-15'))
    def historicCredit=makeNote(historicSmall,2G)
    def large=save(data(unregisteredBuyer,'27',100001G,[:],['Taxable'],'2026-02-15'))
    def largeCredit=makeNote(large,10G)
    def largeDebit=makeNote(large,5G,'DEBIT')
    def expPaid=save(data(unregisteredBuyer,'27',100G,['export-paid':true],['Taxable'],'2026-02-15')+[export:true])
    def expUnpaid=save(data(unregisteredBuyer,'27',100G,[:],['Taxable'],'2026-02-15')+[export:true])
    def exportCredit=makeNote(expPaid,10G)
    def exportNoTax=makeNote(expUnpaid,5G,'CREDIT')
    // Notes have their own snapshot flags; the original determines the unregistered reporting type.
    def regCredit=makeNote(sezPaid,10G)
    def regUnpaidCredit=makeNote(sezUnpaid,5G)
    check('Native note retains original GST identity and place snapshots',invoice(regCredit).buyerGstin==invoice(sezPaid).buyerGstin && invoice(regCredit).supplierGstin==invoice(sezPaid).supplierGstin && invoice(regCredit).placeOfSupplyStateCode==invoice(sezPaid).placeOfSupplyStateCode)
    def filing=generate('032026'), json=payload(filing.filingId)
    check('SEZ with and without payment are B2B SEZWP/SEZWOP',json.b2b*.inv.flatten()*.inv_typ.containsAll(['SEZWP','SEZWOP']))
    check('Ordinary B2B invoice type follows R schema',!json.b2b*.inv.flatten()*.inv_typ.contains('Regular'))
    def nr=json.nil.inv.find{it.sply_ty=='INTRB2C'}
    check('Table 8 separates 100 Nil Rated, 100 Exempt, 100 Non-GST',nr.nil_amt==100G && nr.expt_amt==100G && nr.ngsup_amt==100G)
    check('Table 8 separates registered interstate supplies',json.nil.inv.find{it.sply_ty=='INTRB2B'}?.nil_amt==20G)
    check('Table 8 separates unregistered intrastate supplies',json.nil.inv.find{it.sply_ty=='INTRAB2C'}?.expt_amt==30G)
    check('Table 8 separates registered intrastate supplies',json.nil.inv.find{it.sply_ty=='INTRAB2B'}?.ngsup_amt==40G)
    check('Small notes use original-date threshold and net credit/debit signs',json.b2cs.find{it.pos=='27' && it.rt==18}?.txval==-7G)
    check('Negative interstate B2CS tax keeps INTER supply type',json.b2cs.find{it.pos=='27' && it.rt==18}?.sply_ty=='INTER')
    def cdnur=json.cdnur
    check('CDNUR exports and B2CL notes all present',cdnur.size()==4 && cdnur*.typ.toSet()==['B2CL','EXPWP','EXPWOP'].toSet())
    check('Small credit on large original remains B2CL',cdnur.find{it.nt_num==(invoice(largeCredit).gstInvoiceNumber ?: invoice(largeCredit).customInvoiceNumber ?: largeCredit)}?.typ=='B2CL')
    check('CDNUR credit/debit amounts remain positive and signed by ntty',cdnur.count{it.ntty=='C'}==3 && cdnur.count{it.ntty=='D'}==1 && cdnur.every{it.val>0})
    check('CDNUR export notes omit POS',cdnur.findAll{it.typ.startsWith('EXP')}.every{!it.containsKey('pos')})
    check('Export without-payment note has zero IGST but retains rate',cdnur.find{it.typ=='EXPWOP'}?.itms?.first()?.itm_det?.iamt==0G && cdnur.find{it.typ=='EXPWOP'}?.itms?.first()?.itm_det?.rt==18G)
    check('CDNR preserves SEZ with-payment classification',json.cdnr*.nt.flatten().find{it.nt_num==(invoice(regCredit).gstInvoiceNumber ?: invoice(regCredit).customInvoiceNumber ?: regCredit)}?.inv_typ=='SEZWP')
    def unpaidNote=json.cdnr*.nt.flatten().find{it.nt_num==(invoice(regUnpaidCredit).gstInvoiceNumber ?: invoice(regUnpaidCredit).customInvoiceNumber ?: regUnpaidCredit)}
    check('Native SEZ without-payment credit keeps zero charged tax',unpaidNote?.inv_typ=='SEZWOP' && unpaidNote.val==5G && unpaidNote.itms.every{it.itm_det.iamt==0G})
    check('Source invoice identifiers are not leaked in delinked CDNUR JSON',cdnur.every{!it.containsKey('inum') && !it.containsKey('idt')})
    def firstCounts=['Gstr1CdnurRecord','Gstr1NilRecord'].collectEntries{[(it):ec.entity.find('zenith.erp.india.gstr1.'+it).condition('filingId',filing.filingId).count()]}
    def second=generate('032026')
    check('Regeneration removes all prior draft child rows',firstCounts.keySet().every{ec.entity.find('zenith.erp.india.gstr1.'+it).condition('filingId',filing.filingId).count()==0})
    check('Regeneration keeps stable CDNUR and Nil totals',payload(second.filingId).cdnur.size()==4 && payload(second.filingId).nil.inv.find{it.sply_ty=='INTRB2C'}?.ngsup_amt==100G)
    check('Issued source classifications stay unchanged',line(sezUnpaid).igstRate==18G && line(registeredNil).gstSupplyType=='NilRated')
} finally { ec.transaction.rollback(began,'Disposable GSTR-1 regression fixtures',null) }
def rejected={label,work ->
    def tx=ec.transaction.begin(null)
    assert tx
    try {
        work()
        check(label,ec.message.hasError())
    } finally {
        ec.transaction.rollback(tx,'Expected invalid disposable fixture',null)
        ec.message.clearErrors()
    }
}
// Reuse fixture customers where present; fresh CI fixture uses its existing registered customer.
def ownBuyer=ec.entity.find('mantle.party.Party').condition('partyId','TAX_QA_G1_REG').one()?.partyId ?: 'TAX_QA_CUST'
rejected('Unknown classification cannot be saved',{
    def bad=data(ownBuyer,'33',100G,[:],['NotAClassification'])
    ec.service.sync().name('zenith.sales.InvoiceWorkspaceServices.update#Workspace').parameters([workspaceAction:'save',payloadJson:JsonOutput.toJson(bad)]).call()
})
rejected('SEZ cannot be issued without buyer GSTIN',{
    def bad=data(ownBuyer,'33',100G,['sez-supply':true]);bad.customerSnapshot.gstin=''
    ec.service.sync().name('zenith.sales.InvoiceWorkspaceServices.update#Workspace').parameters([workspaceAction:'finalize',payloadJson:JsonOutput.toJson(bad)]).call()
})
rejected('SEZ cannot also be an export',{
    def bad=data(ownBuyer,'33',100G,['sez-supply':true])+[export:true]
    bad.customerSnapshot.gstin='33AAAPL1234C1Z5'
    ec.service.sync().name('zenith.sales.InvoiceWorkspaceServices.update#Workspace').parameters([workspaceAction:'finalize',payloadJson:JsonOutput.toJson(bad)]).call()
})
rejected('SEZ with payment cannot turn GST off',{
    def bad=data(ownBuyer,'33',100G,['sez-supply':true,'export-paid':true])+[taxEnabled:false]
    bad.customerSnapshot.gstin='33AAAPL1234C1Z5'
    ec.service.sync().name('zenith.sales.InvoiceWorkspaceServices.update#Workspace').parameters([workspaceAction:'finalize',payloadJson:JsonOutput.toJson(bad)]).call()
})
def issuedBefore=invoice('TAX_QA_INV_A').getMap()
rejected('Issued tax details stay read-only',{
    ec.service.sync().name('zenith.sales.SalesLineServices.refresh#DraftInvoiceTaxes').parameters([invoiceId:'TAX_QA_INV_A']).call()
})
check('Rejected edit leaves issued invoice unchanged',invoice('TAX_QA_INV_A').getMap()==issuedBefore)
rejected('Foreign invoice cannot be read in workspace',{
    ec.service.sync().name('zenith.sales.InvoiceWorkspaceServices.get#Workspace').parameters([invoiceId:'TAX_QA_INV_FOREIGN']).call()
})
rejected('Ambiguous unregistered note still blocks incomplete filing',{
    def buyer=call('zenith.contacts.ContactServices.create#Contact',[partyTypeEnumId:'PtyOrganization',organizationName:'Disposable note QA',regionGeoId:'27',countryGeoId:'IND']).partyId
    def id=save(data(buyer,'27',10G),'save')
    call('update#mantle.account.invoice.Invoice',[invoiceId:id,invoiceTypeEnumId:'InvoiceCreditMemo',creditDebitNoteType:'CREDIT'])
    ec.service.sync().name('update#mantle.account.invoice.Invoice').parameters([invoiceId:id,statusId:'InvoiceFinalized']).disableAuthz().call()
    ec.service.sync().name('zenith.india.Gstr1Services.generate#Gstr1Data').parameters([organizationPartyId:'TAX_QA_A',returnPeriod:'032026',financialYear:'2025-2026']).call()
    assert ec.message.errorsString.contains('needs its original invoice'):ec.message.errorsString
})
rejected('Export note payment mismatch blocks incorrect CDNUR',{
    def buyer=call('zenith.contacts.ContactServices.create#Contact',[partyTypeEnumId:'PtyOrganization',organizationName:'Disposable export note QA',regionGeoId:'27',countryGeoId:'IND']).partyId
    def original=save(data(buyer,'27',100G,['export-paid':true])+[export:true])
    def id=call('zenith.sales.SalesInvoiceServices.create#CreditNote',[originalInvoiceId:original,reason:'Disposable mismatch',items:[[itemDescription:'Disposable line',quantity:1,unitAmount:10,taxCategoryId:'GST_18']]]).invoiceId
    call('update#mantle.account.invoice.Invoice',[invoiceId:id,invoiceDate:java.sql.Timestamp.valueOf('2026-03-15 12:00:00'),isWithPayment:'N'])
    ec.service.sync().name('update#mantle.account.invoice.Invoice').parameters([invoiceId:id,statusId:'InvoiceFinalized']).disableAuthz().call()
    ec.service.sync().name('zenith.india.Gstr1Services.generate#Gstr1Data').parameters([organizationPartyId:'TAX_QA_A',returnPeriod:'032026']).call()
    assert ec.message.errorsString.contains('payment treatment does not match'):ec.message.errorsString
})
rejected('Note against an unissued original blocks incomplete filing',{
    def buyer=call('zenith.contacts.ContactServices.create#Contact',[partyTypeEnumId:'PtyOrganization',organizationName:'Disposable original draft QA',regionGeoId:'27',countryGeoId:'IND']).partyId
    def original=save(data(buyer,'27',100G),'save')
    def id=call('zenith.sales.SalesInvoiceServices.create#CreditNote',[originalInvoiceId:original,reason:'Disposable draft original',items:[[itemDescription:'Disposable line',quantity:1,unitAmount:10,taxCategoryId:'GST_18']]]).invoiceId
    call('update#mantle.account.invoice.Invoice',[invoiceId:id,invoiceDate:java.sql.Timestamp.valueOf('2026-03-15 12:00:00')])
    ec.service.sync().name('update#mantle.account.invoice.Invoice').parameters([invoiceId:id,statusId:'InvoiceFinalized']).disableAuthz().call()
    ec.service.sync().name('zenith.india.Gstr1Services.generate#Gstr1Data').parameters([organizationPartyId:'TAX_QA_A',returnPeriod:'032026']).call()
    assert ec.message.errorsString.contains('issued sales invoice'):ec.message.errorsString
})
rejected('Foreign original cannot determine note reporting',{
    def id=save(data(ownBuyer,'33',10G),'save')
    call('update#mantle.account.invoice.Invoice',[invoiceId:id,invoiceTypeEnumId:'InvoiceCreditMemo',originalInvoiceId:'TAX_QA_INV_FOREIGN',creditDebitNoteType:'CREDIT',buyerGstin:''])
    ec.service.sync().name('update#mantle.account.invoice.Invoice').parameters([invoiceId:id,statusId:'InvoiceFinalized']).disableAuthz().call()
    ec.service.sync().name('zenith.india.Gstr1Services.generate#Gstr1Data').parameters([organizationPartyId:'TAX_QA_A',returnPeriod:'032026']).call()
    assert ec.message.errorsString.contains('outside this organization/customer'):ec.message.errorsString
})
ec.context.gstr1SezNilNotesResult=[passed:true,checks:checks]
println('GSTR1_SEZ_NIL_NOTES '+JsonOutput.toJson(ec.context.gstr1SezNilNotesResult))
