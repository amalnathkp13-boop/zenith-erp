ec.resource.script('component://zenith-erp-sales/script/SalesWorkspaceCommon.groovy', null)
import org.moqui.entity.EntityCondition
import java.time.LocalDate
import java.sql.Timestamp

registerFilterErrors = []
registerFilterValues = [:]
def keys = ['quoteNoSearch','filterCustomer','quoteStatus','filterDateFrom','filterDateTo','filterTotalFrom','filterTotalTo',
            'filterRevision','filterValidity','filterValidUntilFrom','filterValidUntilTo','filterRequiredFrom','filterRequiredTo']
keys.each { registerFilterValues[it] = ec.web.parameters[it]?.toString()?.trim()?.take(120) ?: '' }
if (registerFilterValues.filterTotalFrom || registerFilterValues.filterTotalTo) {
    def now = java.time.LocalDate.parse(ec.l10n.format(ec.user.nowTimestamp,'yyyy-MM-dd'))
    try {
        if (!registerFilterValues.filterDateFrom && !registerFilterValues.filterDateTo) registerFilterValues.filterDateTo = now.toString()
        if (!registerFilterValues.filterDateFrom) registerFilterValues.filterDateFrom = LocalDate.parse(registerFilterValues.filterDateTo).minusDays(89).toString()
        if (!registerFilterValues.filterDateTo) registerFilterValues.filterDateTo = LocalDate.parse(registerFilterValues.filterDateFrom).plusDays(89).toString()
        if (java.time.temporal.ChronoUnit.DAYS.between(LocalDate.parse(registerFilterValues.filterDateFrom),LocalDate.parse(registerFilterValues.filterDateTo)) > 365)
            registerFilterErrors.add('Amount filters support at most 366 days. Select a narrower quotation-date range.')
    } catch (Exception ignored) { /* The normal date validator below reports invalid input. */ }
}
registerFilterCount = registerFilterValues.values().count { it }
def factory = ec.entity.conditionFactory
def conditions = []
def add = { String field, Object operator, Object value -> conditions.add(factory.makeCondition(field,operator,value)) }
// Converted rows show the quotation's Converted status regardless of the resulting order status.
if (registerFilterValues.quoteStatus && registerFilterValues.quoteStatus != 'Converted') {
    conditions.add(factory.makeCondition([
            factory.makeCondition('documentType', EntityCondition.NOT_EQUAL, 'SALES_ORDER'),
            factory.makeCondition('documentType', EntityCondition.EQUALS, null)
    ], EntityCondition.OR))
}
def day = { String key ->
    def raw = registerFilterValues[key]
    if (!raw) return null
    try { return LocalDate.parse(raw) }
    catch (Exception ignored) { registerFilterErrors.add('Enter a valid date for ' + key.replace('filter','').replaceAll(/([A-Z])/,' $1').trim() + '.') }
    return null
}
def stamp = { LocalDate date -> Timestamp.from(date.atStartOfDay(ec.user.timeZone.toZoneId()).toInstant()) }
[['entryDate','filterDateFrom','filterDateTo'],['validThruDate','filterValidUntilFrom','filterValidUntilTo'],
 ['shipBeforeDate','filterRequiredFrom','filterRequiredTo']].each { fields ->
    def from = day(fields[1]); def thru = day(fields[2])
    if (from && thru && from > thru) registerFilterErrors.add('The start date must be on or before the end date.')
    if (from) add(fields[0],EntityCondition.GREATER_THAN_EQUAL_TO,stamp(from))
    if (thru) add(fields[0],EntityCondition.LESS_THAN,stamp(thru.plusDays(1)))
}
registerTotalFrom = null; registerTotalTo = null
['filterTotalFrom','filterTotalTo'].each { key ->
    if (registerFilterValues[key]) {
        try {
            def amount = new BigDecimal(registerFilterValues[key])
            if (amount < 0 || amount > 1000000000000G) throw new IllegalArgumentException()
            if (key == 'filterTotalFrom') registerTotalFrom = amount else registerTotalTo = amount
        } catch (Exception ignored) { registerFilterErrors.add('Enter a valid non-negative total amount.') }
    }
}
if (registerTotalFrom != null && registerTotalTo != null && registerTotalFrom > registerTotalTo)
    registerFilterErrors.add('The minimum total must be less than or equal to the maximum total.')
registerAmountFilter = registerTotalFrom != null || registerTotalTo != null
if (registerFilterValues.filterRevision) {
    try {
        int revision = Integer.parseInt(registerFilterValues.filterRevision)
        if (revision < 1) throw new IllegalArgumentException()
        def equal = factory.makeCondition('orderRevision',EntityCondition.EQUALS,revision)
        conditions.add(revision == 1 ? factory.makeCondition([equal,factory.makeCondition('orderRevision',EntityCondition.EQUALS,null)],EntityCondition.OR) : equal)
    } catch (Exception ignored) { registerFilterErrors.add('Revision must be a positive whole number.') }
}
def customer = registerFilterValues.filterCustomer
if (customer == '__WALK_IN__') add('customerPartyId',EntityCondition.EQUALS,null)
else if (customer) {
    boolean allowed = _salesOrgId && ec.entity.find('mantle.party.Party').condition('ownerPartyId',_salesOrgId).condition('partyId',customer).count() > 0
    add('customerPartyId',EntityCondition.EQUALS,allowed ? customer : '__NO_MATCHING_CUSTOMER__')
}
def today = LocalDate.parse(ec.l10n.format(ec.user.nowTimestamp,'yyyy-MM-dd'))
switch (registerFilterValues.filterValidity) {
    case 'expired': add('validThruDate',EntityCondition.LESS_THAN,stamp(today)); break
    case 'current':
        conditions.add(factory.makeCondition([factory.makeCondition('validFromDate',EntityCondition.EQUALS,null),factory.makeCondition('validFromDate',EntityCondition.LESS_THAN,stamp(today.plusDays(1)))],EntityCondition.OR))
        conditions.add(factory.makeCondition([factory.makeCondition('validThruDate',EntityCondition.EQUALS,null),factory.makeCondition('validThruDate',EntityCondition.GREATER_THAN_EQUAL_TO,stamp(today))],EntityCondition.OR)); break
    case 'none': add('validThruDate',EntityCondition.EQUALS,null); break
    case '': break
    default: registerFilterErrors.add('Choose a valid validity filter.')
}
if (registerFilterErrors) add('orderId',EntityCondition.EQUALS,'__INVALID_QUOTATION_FILTER__')
registerAdvancedCondition = conditions ? factory.makeCondition(conditions,EntityCondition.AND) : null
def choices = _salesOrgId ? salesCustomerQuery().list() : []
if (customer && customer != '__WALK_IN__' && !choices.any { it.partyId == customer }) {
    choices.addAll(salesCustomerQuery().condition('partyId',customer).limit(1).list())
}
registerFilterCustomers = salesCustomerOptions(choices)
registerFilterParameters = ([registerSearch:registerTerm] + registerFilterValues).findAll { key,value -> value != '' && value != null }
if (ec.web.parameters.pageSize) {
    try { registerFilterParameters.pageSize = Math.max(1,Math.min(100,Integer.parseInt(ec.web.parameters.pageSize.toString()))) } catch (Exception ignored) { }
}
registerFilterQuery = registerFilterParameters.collect { key,value -> java.net.URLEncoder.encode(key,'UTF-8') + '=' + java.net.URLEncoder.encode(value.toString(),'UTF-8') }.join('&')
