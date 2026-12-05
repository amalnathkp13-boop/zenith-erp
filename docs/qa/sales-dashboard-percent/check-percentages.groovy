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
def comparison = scripts.find { it.contains('salesDelta = null') }
assert summary && comparison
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
    def currentQuotes = orders.count { row -> row.vendorPartyId == 'QA_ORG' && row.statusId == 'OrderProposed' && row.orderId != 'QA_MIXED' && (!start || row.entryDate >= start) && (!end || row.entryDate < end) }
    def binding = new Binding([ec:ec, orgId:'QA_ORG', _activeShop:shop, dayStart:start, dayEndExcl:end,
        invoiceCurrencyCondition:[currencyUomId:currency], _mixedOrders:[mixedOrderIds:['QA_MIXED']], activeQuotes:currentQuotes,
        totalCustomers:40, salesSpark:'[]', quotesSpark:'[]', custSpark:'[]', invSpark:'[]'])
    def shell = new GroovyShell(this.class.classLoader, binding)
    shell.evaluate(summary)
    shell.evaluate(comparison)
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
assert today.b.salesDelta == 50.0G : "Today must compare selected sales 150 with yesterday 100, got ${today.b.salesDelta}%"
assert today.b.invoicesDelta == 100.0G && today.b.quotesDelta == 100.0G
assert today.b.salesDeltaHtml.contains('50.0%') && today.b.salesDeltaHtml.contains('vs previous day')
assert !today.b.salesDeltaHtml.contains('30 days')
assert today.b.customersDelta == null && today.b.custDeltaHtml.contains('All time total')
assert !today.calls.any { it.name == 'mantle.party.PartyDetailAndRole' } : 'Lifetime customer count has no comparable acquisition delta'
def owner = runDashboard('2026-08-10','2026-08-10','Asia/Kolkata',todayInvoices,todayQuotes,null)
assert owner.b.totalSalesAmount == 150G && owner.b.salesDelta == -99.8G
assert owner.b.invoicesDelta == 0.0G : 'Owner view must include all shops in both periods'
def draft = runDashboard('2026-08-10','2026-08-10','Asia/Kolkata',todayInvoices + [[date:'2026-08-10',amount:999G,statusId:'InvoiceInProcess']],todayQuotes)
assert draft.b.totalSalesAmount == 150G && draft.b.salesDelta == 50.0G
assert draft.b.totalInvoices == 3 && draft.b.invoicesDelta == 200.0G : 'Generated counts include drafts without treating them as revenue'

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
    assert selected.b.salesDelta == 50.0G : "Wrong previous interval for $range"
    assert selected.b.invoicesDelta == 0.0G
    assert selected.b.salesDeltaHtml.contains(days == 1 ? 'vs previous day' : "vs previous $days days")
    assert selected.b.dayStart.toInstant().atZone(ZoneId.of(range[2])).toLocalDate() == from
    assert selected.b.dayEndExcl.toInstant().atZone(ZoneId.of(range[2])).toLocalDate() == through.plusDays(1)
}
def allTime = runDashboard(null,null,'UTC',todayInvoices,todayQuotes)
assert allTime.b.salesDelta == null && allTime.b.invoicesDelta == null && allTime.b.quotesDelta == null
assert allTime.b.salesDeltaHtml.contains('No comparison for all time')
assert allTime.b.invDeltaHtml.contains('No comparison for all time')
assert allTime.b.quotesDeltaHtml.contains('No comparison for all time')
assert allTime.calls.count { it.name == 'zenith.erp.sales.DashboardInvoiceTotals' } == 1
def empty = runDashboard('2026-08-10','2026-08-10')
assert empty.b.salesDelta == null && empty.b.salesDeltaHtml.contains('no prior data')
def newSales = runDashboard('2026-08-10','2026-08-10','UTC',[[date:'2026-08-10',amount:150G]])
assert newSales.b.salesDelta == null && !newSales.b.salesDeltaHtml.contains('Infinity')
def decline = runDashboard('2026-08-10','2026-08-10','UTC',[[date:'2026-08-09',amount:150G]])
assert decline.b.salesDelta == -100.0G && decline.b.invoicesDelta == -100.0G
assert decline.b.salesDeltaHtml.contains('&#8595;')
def large = runDashboard('2026-08-10','2026-08-10','UTC',[[date:'2026-08-10',amount:20001G],[date:'2026-08-09',amount:1G]])
assert large.b.salesDelta == 2000000.0G : 'Legitimate large changes must not be clamped'
def rounding = runDashboard('2026-08-10','2026-08-10','UTC',[[date:'2026-08-10',amount:4G],[date:'2026-08-09',amount:3G]])
assert rounding.b.salesDelta == 33.3G
println 'PASS Sales Dashboard: selected/current and prior calendar periods, historical/week/month/year/30-day ranges, DST/leap/midnight boundaries, zero baselines, decline, large legitimate percentages, rounding, org/shop/currency/status/type filters and all-time customer semantics'
