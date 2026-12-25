import java.sql.Timestamp
import java.time.LocalDate
import java.time.format.DateTimeParseException

def labels = [today:'Today', week:'This week', month:'This month', year:'This year', custom:'Custom range', all:'All time']
period = labels.containsKey(period) ? period : defaultPeriod
def zone = ec.user.timeZone.toZoneId()
crmToday = ec.user.nowTimestamp.toInstant().atZone(zone).toLocalDate()
def startDay
def endDay
rangeError = null
if (period == 'custom' || (context.dashboardRange == 'Y' && period != 'all')) {
    try {
        startDay = LocalDate.parse(context.startDate?.toString() ?: '')
        endDay = LocalDate.parse(context.endDate?.toString() ?: '')
        if (startDay > endDay || startDay.year < 1 || endDay.year > 9999) rangeError = 'Choose an end date on or after the start date within years 1–9999.'
    } catch (DateTimeParseException ignored) {
        rangeError = 'Choose both a valid start date and a valid end date.'
    }
    if (rangeError) { startDay = crmToday; endDay = crmToday.minusDays(1) }
} else {
    startDay = [today:crmToday, week:crmToday.minusDays(crmToday.dayOfWeek.value - 1), month:crmToday.withDayOfMonth(1),
                year:crmToday.withDayOfYear(1)][period]
    endDay = crmToday
    if (!throughToday && period == 'week') endDay = startDay.plusDays(6)
    if (!throughToday && period == 'month') endDay = startDay.plusMonths(1).minusDays(1)
    if (!throughToday && period == 'year') endDay = startDay.plusYears(1).minusDays(1)
}
periodLabel = labels[period]
def stamp = { LocalDate day -> Timestamp.from(day.atStartOfDay(zone).toInstant()) }
periodStart = startDay ? stamp(startDay) : null
periodEnd = stamp(endDay.plusDays(1))
crmRangeStart = startDay
crmRangeEnd = startDay ? endDay : null
dateRangeLabel = rangeError ?: (startDay ? ec.l10n.format(periodStart, 'dd MMM yyyy') + (endDay == startDay ? '' : ' – ' + ec.l10n.format(stamp(endDay), 'dd MMM yyyy')) : 'All dates')
