// Run from the repository root with groovy, or pass the aggregation script as argv[0].
import java.sql.Timestamp
import java.time.LocalDate
import java.time.ZoneId
def calc = new GroovyShell().evaluate(new File(args ? args[0] : 'component/zenith-erp-crm/script/CrmDashboardAggregation.groovy'))
def fmt = { String.format(Locale.ROOT,'%.2f', it as BigDecimal) }
def rows = [[opportunityStageId:'A',estimatedAmount:3G,currencyUomId:'GBP'],[opportunityStageId:'B',estimatedAmount:2G,currencyUomId:'USD'],
            [opportunityStageId:null,estimatedAmount:null,currencyUomId:null]]
assert calc.money([], 'INR',fmt) == 'INR 0.00'
assert calc.money(rows,null,fmt) == 'GBP 3.00 · USD 2.00 · 1 unvalued'
def stages = calc.stages([[id:'A',label:'Active',active:true],[id:'B',label:'Retired',active:false],[id:'C',label:'Hidden',active:false]],rows,null,fmt)
assert stages*.count.sum() == 3 && stages*.id == ['A','B',null]
def zone = ZoneId.of('Europe/London')
def first = LocalDate.parse('2024-03-29')
def stamp = { date -> Timestamp.from(date.atStartOfDay(zone).toInstant()) }
def last = first.plusDays(4)
assert calc.trend([[createdDate:stamp(first)],[createdDate:stamp(last)]],first,last,zone)*.count == [1,0,0,0,1]
assert !calc.trend([],null,null,zone)
assert calc.trend([],first,first.plusYears(2),zone).size() <= 12
println 'PASS currency, missing values, stage coverage, empty and partial date buckets'
def week = calc.trend([[createdDate:stamp(first)]],first,first.plusDays(18),zone)
assert week.first().label == '29 Mar – 31 Mar' && week.first().count == 1
assert week.last().label == '15 Apr – 16 Apr'
def months = calc.trend([],first,first.plusDays(100),zone)
assert months.first().label == '29 Mar – 31 Mar'
assert months[1].label == '01 Apr – 30 Apr'
def periodScript = new File(new File(args ? args[0] : 'component/zenith-erp-crm/script/CrmDashboardAggregation.groovy').parent, 'CrmPeriod.groovy')
def range = { selected, params ->
    def ctx = params + [period:selected,defaultPeriod:'today',throughToday:false]
    ctx.ec = [user:[timeZone:TimeZone.getTimeZone(zone),nowTimestamp:stamp(first)],l10n:[format:{ t,f -> t.toInstant().atZone(zone).toLocalDate().toString() }]]
    ctx.context = ctx
    new GroovyShell(new Binding(ctx)).evaluate(periodScript)
    ctx
}
def dst = range('custom',[startDate:'2024-03-30',endDate:'2024-03-31'])
assert dst.periodEnd.toInstant().epochSecond - dst.periodStart.toInstant().epochSecond == 47 * 3600
assert range('custom',[startDate:'invalid',endDate:'2024-01-01']).rangeError
assert range('custom',[startDate:'2024-02-02',endDate:'2024-01-01']).rangeError
assert range('year',[:]).crmRangeEnd.toString() == '2024-12-31'
assert range('month',[dashboardRange:'Y',startDate:'2024-02-01',endDate:'2024-02-29']).crmRangeEnd.toString() == '2024-02-29'
println 'PASS partial calendar weeks/months, DST, invalid dates, pinned range and year end'
