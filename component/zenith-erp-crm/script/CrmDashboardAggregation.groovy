// Pure calculations shared by the dashboard and its fixture harness.
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit

def money = { rows, currency, format ->
    if (!rows) return (currency ? currency + ' ' : '') + format(0G)
    rows.groupBy { it.currencyUomId ?: 'Unspecified currency' }.sort().collect { code, deals ->
        def known = deals.findAll { it.estimatedAmount != null }
        def value = known ? code + ' ' + format(known.sum { it.estimatedAmount }) : ''
        def missing = deals.size() - known.size()
        [value, missing ? "${missing} unvalued" : ''].findAll().join(' + ')
    }.join(' · ')
}
def stages = { definitions, open, currency, format ->
    def byStage = open.groupBy { it.opportunityStageId }
    def configured = definitions.findAll { !(it.id in ['SoClosedWon','SoClosedLost']) && (it.active || byStage[it.id]) }
    def missing = byStage.keySet().findAll { id -> !configured.any { it.id == id } }
    (configured + missing.collect { [id:it, label:it ?: 'No stage assigned'] }).collect { stage ->
        def deals = byStage[stage.id] ?: []
        [id:stage.id, label:stage.label, count:deals.size(), value:money(deals, currency, format),
         percent:open ? Math.round(deals.size() * 100.0d / open.size()) : 0]
    }
}
def trend = { rows, start, end, zone ->
    def dated = rows.findAll { it.createdDate != null }.collect { it.createdDate.toInstant().atZone(zone).toLocalDate() }
    if (!start && !dated) return []
    start = start ?: dated.min()
    end = end ?: dated.max()
    def dayCount = ChronoUnit.DAYS.between(start, end) + 1
    def span = dayCount <= 14 ? 'day' : dayCount <= 84 ? 'week' : dayCount <= 400 ? 'month' : 'year'
    def years = Math.max(1L, Math.ceil((end.year - start.year + 1) / 12.0d) as long)
    def bucket = { day ->
        switch (span) {
            case 'day': return day
            case 'week': return day.minusDays(day.dayOfWeek.value - 1)
            case 'month': return day.withDayOfMonth(1)
            default: return start.withDayOfYear(1).plusYears((day.year - start.year).intdiv(years) * years)
        }
    }
    def next = { day ->
        switch (span) {
            case 'day': return day.plusDays(1)
            case 'week': return day.plusWeeks(1)
            case 'month': return day.plusMonths(1)
            default: return day.plusYears(years)
        }
    }
    def counts = dated.countBy(bucket)
    def formatter = DateTimeFormatter.ofPattern(dayCount > 365 ? 'dd MMM yyyy' : 'dd MMM', Locale.ENGLISH)
    def result = []
    for (def current = bucket(start); current <= end; current = next(current)) {
        def first = [start,current].max()
        def last = [end,next(current).minusDays(1)].min()
        result << [label:first.format(formatter) + (first != last ? ' – ' + last.format(formatter) : ''),
                   count:counts[current] ?: 0]
    }
    result
}
return [money:money, stages:stages, trend:trend]
