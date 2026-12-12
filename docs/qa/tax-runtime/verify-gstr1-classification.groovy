// Disposable service integration check. All created records are rolled back.
import groovy.json.JsonSlurper
import java.sql.Timestamp

assert System.getProperty('tax.qa.disposable') == 'true'
assert ec.user.username == 'tax.qa' && ec.user.getPreference('ACTIVE_ORGANIZATION') == 'TAX_QA_A'
def began = ec.transaction.begin(null)
assert began : 'Run outside an existing transaction'
def checks = []
def check = { label, ok -> assert ok : label; checks << label }
def call = { name, params ->
    def result = ec.service.sync().name(name).parameters(params).call()
    assert !ec.message.hasError() : ec.message.errorsString
    result
}
def invoice = { id -> ec.entity.find('mantle.account.invoice.Invoice').condition('invoiceId',id).useCache(false).one() }
def json = { filing -> new JsonSlurper().parseText(ec.entity.find('zenith.erp.india.gstr1.Gstr1Filing').condition('filingId',filing.filingId).one().jsonPayload) }
def header = { buyer -> call('zenith.sales.SalesInvoiceServices.create#SalesInvoiceHeader',[organizationPartyId:'TAX_QA_A',customerPartyId:buyer,currencyUomId:'INR']).invoiceId }
def create = { buyer, value, date -> call('zenith.sales.SalesInvoiceServices.create#SalesInvoice',[
    organizationPartyId:'TAX_QA_A',customerPartyId:buyer,currencyUomId:'INR',invoiceDate:Timestamp.valueOf(date+' 12:00:00'),
    items:[[productId:'TAX_QA_P18',quantity:1,unitAmount:value,isTaxInclusive:'Y']]]).invoiceId }
// Fixture setup only: the tax accountant reads issued supplies; this is not a Sales status-permission test.
def issue = { id ->
    assert invoice(id).fromPartyId == 'TAX_QA_A'
    ec.service.sync().name('update#mantle.account.invoice.Invoice').parameters([invoiceId:id,statusId:'InvoiceFinalized']).disableAuthz().call()
    assert !ec.message.hasError() : ec.message.errorsString
}
try {
    // Test identifier supplied in TAX-G1-007; never a live customer or registration.
    def buyer=call('zenith.contacts.ContactServices.create#Contact',[partyTypeEnumId:'PtyOrganization',
        organizationName:'TAX_QA_G1 Registered buyer',gstin:'33AAAPL1234C1Z5',gstRegistrationType:'Regular']).partyId
    check('Creation persists contact registration type',ec.entity.find('mantle.party.Party').condition('partyId',buyer).one().gstRegistrationType == 'Regular')
    call('zenith.contacts.ContactServices.update#Contact',[partyId:buyer,organizationName:'TAX_QA_G1 Registered buyer updated'])
    check('Partial save preserves contact registration type',ec.entity.find('mantle.party.Party').condition('partyId',buyer).one().gstRegistrationType == 'Regular')
    def draft=header(buyer)
    check('Header snapshots buyer GSTIN and state',invoice(draft).buyerGstin == '33AAAPL1234C1Z5' && invoice(draft).placeOfSupplyStateCode == '33')
    check('Header snapshots seller GSTIN and state',invoice(draft).supplierGstin == '29ABCDE1234F1ZW' && invoice(draft).supplierStateCode == '29')
    def full=create(buyer,118G,'2026-04-20')
    check('Full writer snapshots GST identities',invoice(full).buyerGstin == '33AAAPL1234C1Z5' && invoice(full).supplierGstin == '29ABCDE1234F1ZW' && invoice(full).placeOfSupplyStateCode == '33')
    check('B2B charged tax and value reconcile',invoice(full).invoiceTotal == 118G && invoice(full).totalIgst == 18G && invoice(full).totalCgst == 0G)
    def unregistered=call('zenith.contacts.ContactServices.create#Contact',[partyTypeEnumId:'PtyOrganization',
        organizationName:'TAX_QA_G1 Interstate buyer',regionGeoId:'27',countryGeoId:'IND']).partyId
    def region=call('zenith.tax.TaxServices.get#PartyTaxRegistration',[partyId:unregistered,countryGeoId:'IND'])
    check('Country filter retains Indian region-only registration',!region.registrationNumber && region.regionGeoId == '27')
    def small=create(unregistered,118G,'2026-04-20')
    check('Unregistered invoice has state without invented GSTIN',!invoice(small).buyerGstin && invoice(small).placeOfSupplyStateCode == '27' && invoice(small).totalIgst == 18G)
    def counted=[full,small]
    def boundary=[99999.99G,100000G,100000.01G].collect { value ->
        def id=create(unregistered,value,'2026-04-20')
        check('Charged threshold value '+value,invoice(id).invoiceTotal == value)
        counted << id
        [id:id,taxable:invoice(id).totalTaxableAmount]
    }
    counted.each { issue(it) }
    def filing=call('zenith.india.Gstr1Services.generate#Gstr1Data',[organizationPartyId:'TAX_QA_A',returnPeriod:'042026'])
    def payload=json(filing)
    check('B2B buyer and invoice appear exactly once',payload.b2b.count { it.ctin == '33AAAPL1234C1Z5' } == 1 && payload.b2b.find { it.ctin == '33AAAPL1234C1Z5' }.inv.size() == 1)
    def large=ec.entity.find('zenith.erp.india.gstr1.Gstr1B2clRecord').condition('filingId',filing.filingId).list()
    check('Only T+0.01 is B2CL',large.size() == 1 && large[0].invoiceId == boundary[2].id && large[0].placeOfSupply == '27')
    check('T-0.01 and T stay B2CS without B2B duplication',payload.b2cs.sum { it.txval } == invoice(small).totalTaxableAmount + boundary[0].taxable + boundary[1].taxable)
    check('Header-only draft excluded',filing.invoiceCount == counted.size())
    ['072024':'2024-07-20','082024':'2024-08-20'].each { period,date ->
        def id=create(unregistered,100100G,date);issue(id)
        def dated=json(call('zenith.india.Gstr1Services.generate#Gstr1Data',[organizationPartyId:'TAX_QA_A',returnPeriod:period]))
        check('Dated threshold '+period,dated.b2cl.size() == (period == '072024' ? 0 : 1) && dated.b2cs.size() == (period == '072024' ? 1 : 0))
    }
    def explicit=header(unregistered)
    call('update#mantle.account.invoice.Invoice',[invoiceId:explicit,placeOfSupplyStateCode:'29'])
    call('zenith.sales.SalesInvoiceServices.initialize#InvoiceGstDetails',[invoiceId:explicit])
    call('zenith.sales.SalesInvoiceServices.add#InvoiceItem',[invoiceId:explicit,productId:'TAX_QA_P18',quantity:1,unitAmount:100G])
    check('Explicit state retained and used for item tax',invoice(explicit).placeOfSupplyStateCode == '29' && invoice(explicit).totalCgst == 9G && invoice(explicit).totalSgst == 9G && invoice(explicit).totalIgst == 0G)
} finally {
    ec.transaction.rollback(began,'Discard disposable GSTR-1 regression fixtures',null)
}
check('Contact fixtures removed',ec.entity.find('mantle.party.Organization').condition('organizationName','like','TAX_QA_G1 %').count() == 0)
// Negative calls get their own transactions: service errors correctly mark their transaction for rollback.
def before=new LinkedHashMap(invoice('TAX_QA_INV_A').getMap())
ec.service.sync().name('zenith.sales.SalesInvoiceServices.initialize#InvoiceGstDetails').parameters([invoiceId:'TAX_QA_INV_A']).call()
check('Issued invoice rejected',ec.message.hasError());ec.message.clearErrors()
check('Issued invoice unchanged',invoice('TAX_QA_INV_A').getMap() == before)
ec.service.sync().name('zenith.sales.SalesInvoiceServices.initialize#InvoiceGstDetails').parameters([invoiceId:'TAX_QA_INV_FOREIGN']).call()
check('Foreign invoice rejected',ec.message.hasError());ec.message.clearErrors()
ec.context.gstr1ClassificationResult=[passed:true,checks:checks]
println('GSTR1_CLASSIFICATION '+groovy.json.JsonOutput.toJson(ec.context.gstr1ClassificationResult))
