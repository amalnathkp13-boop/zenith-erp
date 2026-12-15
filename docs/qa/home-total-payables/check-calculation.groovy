// Runs the actual screen calculation against synthetic records; no database, network or writes.
import org.moqui.entity.EntityCondition

class PayableQuery {
    String entity; Map records; List calls; String failEntity
    List predicates=[]; List fields=[]; String order; int cap=0; boolean uniqueRows=false
    PayableQuery condition(String field,Object value) { predicates.add({ row -> row[field]==value }); this }
    PayableQuery condition(String field,Object op,Object value) {
        if (op==EntityCondition.NOT_EQUAL) predicates.add({ row -> row[field]!=null && row[field]!=value })
        else if (op=='in') predicates.add({ row -> value.contains(row[field]) })
        else if (op=='greater') predicates.add({ row -> row[field]!=null && row[field]>value })
        else throw new IllegalArgumentException('Unexpected operator '+op)
        this
    }
    PayableQuery selectFields(List names){fields=names;this}
    PayableQuery selectField(String name){fields=[name];this}
    PayableQuery orderBy(String name){order=name;this}
    PayableQuery limit(int amount){cap=amount;this}
    PayableQuery distinct(boolean value){uniqueRows=value;this}
    PayableQuery disableAuthz(){this}
    List list(){
        assert cap>0 && cap<=500 : 'Every new query must be bounded'
        calls.add([entity:entity,limit:cap])
        if(entity==failEntity)throw new IllegalStateException('Synthetic source failure')
        def rows=(records[entity] ?: []).findAll { row -> predicates.every { it(row) } }
        if(order)rows=rows.sort(false){it[order]}
        if(fields)rows=rows.collect { row -> fields.collectEntries { [(it):row[it]] } }
        if(uniqueRows)rows=new LinkedHashSet(rows).toList()
        rows.take(cap)
    }
}
class PayableEntities {
    Map records; List calls; String failEntity
    PayableQuery find(String entity){new PayableQuery(entity:entity,records:records,calls:calls,failEntity:failEntity)}
}

def source=new File('component/zenith-erp-app/screen/zenith/Dashboard.xml').getText('UTF-8')
def start=source.indexOf('// Total Payables is an organization-wide balance')
assert start>0
def block=source.substring(start,source.indexOf('            homeCreditInvoices =',start))
def totalHelper=source.readLines().find { it.trim().startsWith('homeInvoiceTotal =') }
def run={records,org='QA_ORG',failEntity=null ->
    def calls=[],errors=[]
    def binding=new Binding([activeOrgId:org,EC:EntityCondition,homeBd:{v -> v==null?0G:v as BigDecimal},
        ec:[entity:new PayableEntities(records:records,calls:calls,failEntity:failEntity)],
        _read:{label,read -> try {org?read():[]}catch(Exception failure){errors.add(label);[]} }])
    def amount=new GroovyShell(binding).evaluate(totalHelper+'\n'+block+'\nreturn _finPay')
    [amount:amount,calls:calls,errors:errors]
}
def data={parties=[],roles=[],bills=[] -> ['mantle.party.Party':parties,'mantle.party.PartyRole':roles,'mantle.account.invoice.Invoice':bills]}
def party={id,opening,owner='QA_ORG' -> [partyId:id,openingBalance:opening,ownerPartyId:owner]}
def role={id,type='Supplier' -> [partyId:id,roleTypeId:type]}
def bill={id,total,paid=0G,status='InvoiceReceived',supplier='QA_SUPPLIER',owner='QA_ORG',roundOff=0G ->
    [invoiceId:id,invoiceTypeEnumId:'InvoicePurchase',fromPartyId:supplier,toPartyId:owner,statusId:status,
     invoiceTotal:total,appliedPaymentsTotal:paid,roundOffAmount:roundOff,unpaidTotal:0G]}
int checks=0
def expect={records,amount -> assert run(records).amount==amount;checks++}
expect(data(),0G)
expect(data([party('QA_SUPPLIER',100G)],[role('QA_SUPPLIER'),role('QA_SUPPLIER','Vendor')]),100G)
expect(data([party('QA_SUPPLIER',100G),party('QA_CUSTOMER',9000G),party('QA_OTHER',9000G,'OTHER_ORG')],
    [role('QA_SUPPLIER','Vendor'),role('QA_CUSTOMER','Customer'),role('QA_OTHER')],[bill('QA_BILL',50G)]),150G)
expect(data([],[],[bill('QA_BILL',100G,25G,'InvoicePmtSent')]),75G)
expect(data([],[],[bill('QA_BILL',100G,25G,'InvoicePmtRecvd')]),75G)
expect(data([],[],[bill('QA_BILL',100G,25G,'InvoiceReceived','QA_SUPPLIER','QA_ORG',0.50G)]),75.50G)
for(def status in ['InvoiceIncoming','InvoiceInProcess','InvoiceCancelled','InvoiceWriteOff'])expect(data([],[],[bill('QA_BILL',9000G,0G,status)]),0G)
for(def status in ['InvoiceReceived','InvoiceApproved','InvoiceReady','InvoiceFinalized','InvoiceSent','InvoiceAcked','InvoicePmtSent','InvoicePmtRecvd','InvoiceBilledThrough'])
    expect(data([],[],[bill('QA_BILL',100G,25G,status)]),75G)
expect(data([],[],[bill('QA_BILL',100G,150G)]),0G)
expect(data([],[],[bill('QA_BILL',100G,-20G)]),100G)
expect(data([],[],[bill('QA_OTHER',9000G,0G,'InvoiceReceived','QA_SUPPLIER','OTHER_ORG')]),0G)
expect(data([],[],[bill('QA_SALE',9000G)+[invoiceTypeEnumId:'InvoiceSales']]),0G)
expect(data([],[],[bill('QA_FALLBACK',null,5G)+[totalTaxableAmount:50G,totalTaxAmount:10G]]),55G)
expect(data([],[],[bill('QA_NULL',null,null)]),0G)
expect(data([party('QA_SUPPLIER',-40G),party('QA_CREDIT',-9000G)],
    [role('QA_SUPPLIER'),role('QA_CREDIT')],[bill('QA_BILL',100G)]),60G)
expect(data([party('QA_SUPPLIER',-150G),party('QA_OTHER',30G)],
    [role('QA_SUPPLIER'),role('QA_OTHER')],[bill('QA_BILL',100G)]),30G)
def noOrg=run(data([party('QA_SUPPLIER',100G)],[role('QA_SUPPLIER')],[bill('QA_BILL',100G)]),null)
assert noOrg.amount==0G && !noOrg.calls;checks++
for(def entity in ['mantle.party.Party','mantle.party.PartyRole','mantle.account.invoice.Invoice']){
    def failed=run(data([party('QA_SUPPLIER',100G)],[role('QA_SUPPLIER')],[bill('QA_BILL',100G)]),'QA_ORG',entity)
    assert failed.amount==0G && failed.errors==['Payable balances'];checks++
}
def parties=(0..<1101).collect {party(String.format('QA_P_%05d',it),1G)}
def roles=parties.collectMany {[role(it.partyId),role(it.partyId,'Vendor')]}
def bills=(0..<1101).collect {bill(String.format('QA_I_%05d',it),2G,0G,'InvoiceReceived',parties[it].partyId)}
def large=run(data(parties,roles,bills))
assert large.amount==3303G && large.calls.size()==9;checks++
assert large.calls.every {it.limit<=500};checks++
assert source.contains("source:['Payable balances']") : 'Source failures must make the card unavailable'
assert !source.contains('home-kpi-periods') && !source.contains('homeQuickActionSettings') : 'Only the original card UI is retained'
checks+=2
println('HOME_PAYABLE_CALCULATION_CHECKS_PASSED='+checks)
