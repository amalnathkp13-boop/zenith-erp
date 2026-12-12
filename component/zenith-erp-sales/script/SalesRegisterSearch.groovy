import org.moqui.entity.EntityCondition

registerTerm = (registerSearch ?: '').toString().trim().take(120)
registerCondition = null
if (!registerTerm) return

def factory = ec.entity.conditionFactory
def term = "%${registerTerm}%"
def like = { String field, String pattern -> factory.makeCondition(field, EntityCondition.LIKE, pattern).ignoreCase() }
def nameWords = registerTerm.split(/\s+/).collect { word ->
    factory.makeCondition(['organizationName','firstName','lastName','partyId'].collect { field -> like(field, "%${word}%") },
            EntityCondition.OR)
}
def personName = factory.makeCondition(nameWords, EntityCondition.AND)
def matchingCustomers = ec.entity.find('mantle.party.PartyDetail')
        .condition('ownerPartyId', _salesOrgId ?: '__NO_SALES_ORGANIZATION__')
        .condition(personName).selectField('partyId').distinct(true).limit(10001).list()
if (matchingCustomers.size() > 10000) {
    ec.message.addError('Too many matching customers. Enter a more specific name or document reference.')
    registerCondition = factory.makeCondition('orderId',EntityCondition.EQUALS,'__NARROW_CUSTOMER_SEARCH__')
    return
}
def customerIds = matchingCustomers*.partyId

def conditions = ['orderId','displayId','originatingQuoteNumber'].collect { field -> like(field, term) }
if (customerIds) conditions.add(factory.makeCondition('customerPartyId', EntityCondition.IN, customerIds))
if ('walk-in customer'.contains(registerTerm.toLowerCase(Locale.ROOT))) {
    conditions.add(factory.makeCondition('customerPartyId', EntityCondition.EQUALS, null))
}
registerCondition = factory.makeCondition(conditions, EntityCondition.OR)
