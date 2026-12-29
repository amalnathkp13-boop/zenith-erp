// First day All Time covers on a dashboard: the earliest dated record, or today when there is none yet.
// recordDates: a list of [entityName, dateField, conditions]. Every caller puts its own organization in the conditions.
import org.moqui.entity.EntityCondition

def zone = ec.user.timeZone.toZoneId()
def today = ec.user.nowTimestamp.toInstant().atZone(zone).toLocalDate()
def first = recordDates.findResults { entityName, dateField, conditions ->
    def row = ec.entity.find(entityName).condition(conditions).condition(dateField, EntityCondition.IS_NOT_NULL, null)
        .selectField(dateField).orderBy(dateField).limit(1).disableAuthz().list()
    row ? row[0][dateField] : null
}.collect { it instanceof java.sql.Date ? it.toLocalDate() : it.toInstant().atZone(zone).toLocalDate() }.min()
return (first && first < today ? first : today).toString()
