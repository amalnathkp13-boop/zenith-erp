// Executes the real Sales Dashboard scripts with synthetic entity-query results; no DB/server writes.
// java -cp '<moqui>/WEB-INF/lib/*' groovy.ui.GroovyMain docs/qa/sales-dashboard-percent/check-percentages.groovy [SalesDashboard.xml]
import org.moqui.entity.EntityCondition
import java.sql.Timestamp
import java.time.LocalDate
import java.time.ZoneId

class DashboardQuery {
    String name
    List rows
    List conditions = []
    List selected = []
    def condition(Map values) { values.each { k, v -> condition(k, v) }; this }
    def condition(String field, value) { condition(field, EntityCondition.EQUALS, value) }
    def condition(String field, operator, value) { conditions.add([field, operator, value]); this }
    def selectFields(Collection fields) { selected = fields as List; this }
    def matches() {
        rows.findAll { row -> conditions.every { c ->
            def actual = row[c[0]], wanted = c[2]
            switch (c[1]) {
                case EntityCondition.EQUALS: return actual == wanted
                case EntityCondition.NOT_EQUAL: return actual != wanted
                case EntityCondition.IN: return wanted.contains(actual)
                case EntityCondition.NOT_IN: return !wanted.contains(actual)
                case EntityCondition.GREATER_THAN_EQUAL_TO: return actual != null && actual >= wanted
                case EntityCondition.LESS_THAN: return actual != null && actual < wanted
                default: throw new AssertionError('Unexpected query operator: ' + c[1])
            }
        } }
    }
    def count() { matches().size() as long }
    def list() {
        if (name == 'zenith.erp.sales.DashboardInvoiceTotals') {
            assert selected == ['statusId', 'invoiceCount', 'grossSum']
            return matches().groupBy { it.statusId }.collect { status, invoices ->
                [statusId:status, invoiceCount:invoices.size(), grossSum:invoices.sum(0G) { it.amount }]
            }
        }
        matches()
    }
}

def source = new File(args ? args[0] : 'component/zenith-erp-sales/screen/zenith/sales/SalesDashboard.xml').getText('UTF-8')
def scripts = (source =~ /(?s)<script><!\[CDATA\[(.*?)\]\]><\/script>/).collect { it[1] }
def summary = scripts.find { it.contains('invoiceSummaryFor =') }
def previous = scripts.find { it.contains('comparison = null') }
assert summary && previous
def runDashboard = { String from, String through, String zone = 'Asia/Kolkata', List invoices = [], List quotes = [], String shop = 'QA_SHOP', String currency = 'INR' ->
    def tz = TimeZone.getTimeZone(zone)
    def timestamp = { String date -> Timestamp.from(LocalDate.parse(date).atStartOfDay(tz.toZoneId()).toInstant()) }
    def data = invoices.collect { fields ->
        [fromPartyId:'QA_ORG', facilityId:'QA_SHOP', currencyUomId:'INR', invoiceTypeEnumId:'InvoiceSales',
         statusId:'InvoiceFinalized', amount:100G] + fields + [invoiceDate:timestamp(fields.date)]
    }
    def orders = quotes.collect { fields ->
        [vendorPartyId:'QA_ORG', statusId:'OrderProposed', orderId:'QA_QUOTE'] + fields + [entryDate:timestamp(fields.date)]
    }
    def calls = []
    def ec = [user:[timeZone:tz, nowTimestamp:timestamp('2026-08-10')],
        l10n:[parseTimestamp:{ value, ignored -> timestamp(value.substring(0, 10)) }],
        entity:[find:{ String entity ->
            def rows = entity.endsWith('DashboardInvoiceTotals') ? data : (entity.endsWith('OrderHeaderAndPart') ? orders : [])
            def query = new DashboardQuery(name:entity, rows:rows)
            calls.add(query)
            query
        }]]
    def start = from ? timestamp(from) : null
    def end = through ? timestamp(LocalDate.parse(through).plusDays(1).toString()) : null
    def binding = new Binding([ec:ec, orgId:'QA_ORG', _activeShop:shop, dayStart:start, dayEndExcl:end,
        invoiceCurrencyCondition:[currencyUomId:currency], _mixedOrders:[mixedOrderIds:['QA_MIXED']]])
    def shell = new GroovyShell(this.class.classLoader, binding)
    shell.evaluate(summary)
    shell.evaluate(previous)
    [b:binding, calls:calls]
}

def todayInvoices = [
    [date:'2026-08-10', amount:100G], [date:'2026-08-10', amount:50G, statusId:'InvoicePmtRecvd'],
    [date:'2026-08-09', amount:100G], [date:'2026-08-01', amount:10000G],
    [date:'2026-06-20', amount:10G],
    [date:'2026-08-10', amount:90000G, fromPartyId:'QA_FOREIGN'],
    [date:'2026-08-09', amount:90000G, facilityId:'QA_OTHER_SHOP'],
    [date:'2026-08-10', amount:90000G, statusId:'InvoiceCancelled'],
    [date:'2026-08-10', amount:90000G, currencyUomId:'USD'],
    [date:'2026-08-10', amount:90000G, invoiceTypeEnumId:'InvoiceCreditNote']
]
def todayQuotes = [[date:'2026-08-10'], [date:'2026-08-10'], [date:'2026-08-09'],
                   [date:'2026-08-09',vendorPartyId:'QA_FOREIGN'], [date:'2026-08-09',orderId:'QA_MIXED']]
def today = runDashboard('2026-08-10','2026-08-10','Asia/Kolkata',todayInvoices,todayQuotes)
assert today.b.totalSalesAmount == 150G && today.b.totalInvoices == 2
assert today.b.comparison == [label:'Yesterday', sales:100G, invoices:1, quotes:1] : "Today must show yesterday's figures, got ${today.b.comparison}"
assert !today.calls.any { it.name == 'mantle.party.PartyDetailAndRole' } : 'The customer count covers all time, so it has no earlier figure'
def owner = runDashboard('2026-08-10','2026-08-10','Asia/Kolkata',todayInvoices,todayQuotes,null)
assert owner.b.totalSalesAmount == 150G
assert owner.b.comparison.sales == 90100G && owner.b.comparison.invoices == 2 : 'Owner view must include all shops in both periods'
def draft = runDashboard('2026-08-10','2026-08-10','Asia/Kolkata',todayInvoices + [[date:'2026-08-09',amount:999G,statusId:'InvoiceInProcess']],todayQuotes)
assert draft.b.comparison.sales == 100G && draft.b.comparison.invoices == 2 : 'Invoice counts include drafts without treating them as sales'

// Historical ranges are anchored to the selection, not the current date. Adjacent calendar days
// must stay correct across DST, leap day, month and year boundaries.
for (range in [
    ['2026-08-01','2026-08-07','Asia/Kolkata'], ['2026-08-01','2026-08-10','Asia/Kolkata'],
    ['2026-07-12','2026-08-10','Asia/Kolkata'], ['2026-01-01','2026-08-10','Asia/Kolkata'],
    ['2026-03-08','2026-03-10','America/New_York'], ['2026-11-01','2026-11-03','America/New_York'],
    ['2024-02-29','2024-03-01','UTC'], ['2026-01-01','2026-01-01','UTC']
]) {
    def from = LocalDate.parse(range[0]), through = LocalDate.parse(range[1])
    long days = java.time.temporal.ChronoUnit.DAYS.between(from, through) + 1
    def prior = from.minusDays(days)
    def selected = runDashboard(range[0],range[1],range[2], [
        [date:from.toString(), amount:150G], [date:through.plusDays(1).toString(),amount:999G],
        [date:prior.toString(),amount:100G], [date:prior.minusDays(1).toString(),amount:999G]
    ])
    assert selected.b.totalSalesAmount == 150G
    assert selected.b.comparison.sales == 100G && selected.b.comparison.invoices == 1 : "Wrong previous interval for $range"
    assert selected.b.comparison.label == (days == 1 ? 'Day before' : "Previous $days days")
    assert selected.b.dayStart.toInstant().atZone(ZoneId.of(range[2])).toLocalDate() == from
    assert selected.b.dayEndExcl.toInstant().atZone(ZoneId.of(range[2])).toLocalDate() == through.plusDays(1)
}
def allTime = runDashboard(null,null,'UTC',todayInvoices,todayQuotes)
assert allTime.b.comparison == null : 'All time has no earlier period'
assert allTime.calls.count { it.name == 'zenith.erp.sales.DashboardInvoiceTotals' } == 1
def empty = runDashboard('2026-08-10','2026-08-10')
assert empty.b.totalSalesAmount == 0G && empty.b.comparison == [label:'Yesterday', sales:0G, invoices:0, quotes:0]
println 'PASS Sales Dashboard: today against yesterday, historical/week/month/year/30-day ranges, DST/leap/midnight boundaries, empty periods, org/shop/currency/status/type filters and all time'
