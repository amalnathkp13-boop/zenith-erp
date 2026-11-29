// Execute the real bill-register service script against two synthetic organizations.
import groovy.xml.XmlParser

class RegisterQuery {
    List rows
    RegisterQuery condition(String field, Object value) { rows = rows.findAll { it[field] == value }; this }
    RegisterQuery condition(String field, String operator, Object value) {
        assert operator == 'like' && value == 'POS/%/%'
        rows = rows.findAll { it[field]?.startsWith('POS/') }
        this
    }
    RegisterQuery selectField(String ignored) { this }
    List list() { rows }
    def one() { rows ? rows[0] : null }
}

def source = new XmlParser().parse(new File(args[0]))
def script = source.service.find { it.@verb == 'get' && it.@noun == 'BillNumberRegister' }?.actions?.script?.text()
assert script : 'BillNumberRegister service script not found'

def transactions = [
    [transactionId:'A-1', transactionNumber:'POS/FY2026-27/00001', organizationPartyId:'ORG_A',
        statusId:'PtCompleted', entryDate:java.sql.Timestamp.valueOf('2026-11-01 10:00:00'), grandTotal:10G],
    [transactionId:'B-1', transactionNumber:'POS/FY2026-27/00002', organizationPartyId:'ORG_B',
        statusId:'PtCompleted', entryDate:java.sql.Timestamp.valueOf('2026-11-01 11:00:00'), grandTotal:20G]
]
def run = { authorizedOrg, requestedOrg ->
    def errors = []
    def ec = [
        user:[nowTimestamp:java.sql.Timestamp.valueOf('2026-11-02 12:00:00'), timeZone:TimeZone.getTimeZone('Asia/Kolkata')],
        message:[addError:{ String message -> errors << message }],
        service:[sync:{ -> [name:{ String serviceName ->
            assert serviceName == 'zenith.pos.PosAccessServices.assert#PosAccess'
            [call:{ -> [allowed:authorizedOrg != null, organizationPartyId:authorizedOrg] }]
        }] }],
        entity:[find:{ String entityName ->
            if (entityName == 'zenith.erp.pos.PosTransaction') return new RegisterQuery(rows:new ArrayList(transactions))
            if (entityName == 'mantle.party.Organization') return new RegisterQuery(rows:[
                [partyId:'ORG_A', organizationName:'Organization A'],
                [partyId:'ORG_B', organizationName:'Organization B']])
            throw new AssertionError("Unexpected entity: ${entityName}")
        }]
    ]
    def binding = new Binding([ec:ec, organizationPartyId:requestedOrg, kotOnly:false, period:'all', viewMode:'all'])
    new GroovyShell(binding).evaluate(script)
    [rows:binding.getVariable('registerList'), total:binding.getVariable('grandSalesValue'), errors:errors]
}

def owned = run('ORG_A', null)
assert owned.rows*.fullNumber == ['POS/FY2026-27/00001']
assert owned.total == 10G && !owned.errors

def absent = run(null, null)
assert absent.rows.isEmpty() && absent.total == 0G

def forged = run('ORG_A', 'ORG_B')
assert forged.rows.isEmpty() && forged.total == 0G && forged.errors

println 'PASS: bill register returns only the authorized organization and rejects missing or forged scope'
