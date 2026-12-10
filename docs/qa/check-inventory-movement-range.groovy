import javax.xml.parsers.DocumentBuilderFactory
import java.sql.Timestamp

// Run with Moqui's Groovy classpath: groovy.ui.GroovyMain <this file> <repo>.
// Executes the actual service script, without a database or fixture writes.
def source = new File(args[0], 'component/zenith-erp-inventory/service/zenith/inventory/DashboardServices.xml')
def doc = DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(source)
def action = doc.getElementsByTagName('script').item(0).textContent
def run = { params = [:], zone = 'Asia/Kolkata' ->
    def errors = []
    def ec = [user:[timeZone:TimeZone.getTimeZone(zone), nowTimestamp:Timestamp.from(java.time.Instant.parse('2026-12-09T12:00:00Z'))],
              message:[addError:{ value -> errors.add(value) }]]
    def binding = new Binding([ec:ec, dashDate:null, dashDateTo:null, dateMode:null, dayStart:null, dayEndExcl:null] + params)
    new GroovyShell(binding).evaluate(action)
    binding.variables + [errors:errors]
}
def empty = run([dashDate:'2027-01-01', dashDateTo:'2027-01-07'])
assert empty.errors.isEmpty()
assert empty.startDate == '2027-01-01' && empty.endDate == '2027-01-07'
assert empty.dayStart.toInstant().toString() == '2026-12-31T18:30:00Z'
assert empty.dayEndExcl.toInstant().toString() == '2027-01-07T18:30:00Z'
def reversed = run([dashDate:'2027-01-07', dashDateTo:'2027-01-01'])
assert reversed.dayStart == empty.dayStart && reversed.dayEndExcl == empty.dayEndExcl
assert run([dashDateTo:'2027-01-02']).startDate == '2027-01-02'
assert run([dashDate:'2027-01-02']).endDate == '2027-01-02'
assert run().startDate == '2026-12-09'
assert run([dateMode:'all']).dayStart == null && run([dateMode:'all']).dayEndExcl == null
for (value in ['invalid', '2027-02-30']) assert run([dashDate:value]).errors.size() == 1
for (pair in [['2026-03-08',23L], ['2026-11-01',25L]]) {
    def day = run([dashDate:pair[0]], 'America/New_York')
    assert (day.dayEndExcl.time - day.dayStart.time) / 3600000L == pair[1]
}
assert run([dashDate:'2027-01-01'], 'IST').dayStart == empty.dayStart
println 'PASS movement range: inclusive dates, reversal, missing endpoints, today/all, invalid dates, legacy zone and DST boundaries'
