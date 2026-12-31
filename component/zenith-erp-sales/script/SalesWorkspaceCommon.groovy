// Shared by the Sales editor, lookup and registers. Callers resolve _salesOrgId server-side.
salesReferenceRows = { query ->
    def rows = query.limit(10001).list()
    if (rows.size() > 10000) {
        ec.message.addError('More than 10,000 reference records match. Narrow the selection before continuing; no partial reference list is used.')
        return []
    }
    rows
}
salesCustomerQuery = { String term = '', int limit = 100 ->
    def query = ec.entity.find('mantle.party.PartyDetailAndRole').condition('ownerPartyId', _salesOrgId ?: '__NO_SALES_ORG__')
            .condition('roleTypeId', 'Customer').distinct(true)
            .selectFields(['partyId','organizationName','firstName','lastName'])
            .orderBy('organizationName,firstName,lastName,partyId').limit(limit)
    if (term) {
        def cf = ec.entity.conditionFactory
        // A person's name is split over two fields, so each typed word may match a different one.
        def matches = [cf.makeCondition(term.take(120).trim().split(/\s+/).take(8).collect { word ->
            cf.makeCondition(['partyId','organizationName','firstName','lastName'].collect { field ->
                cf.makeCondition(field,org.moqui.entity.EntityCondition.LIKE,'%' + word + '%').ignoreCase()
            },org.moqui.entity.EntityCondition.OR)
        },org.moqui.entity.EntityCondition.AND)]
        def digits = term ==~ /[\d\s+()-]+/ ? term.replaceAll(/\D/,'') : ''
        if (digits.length() >= 6) {
            // Phone rows carry no owner, so these are only candidates; the ownerPartyId condition above still decides.
            def phoneParties = ec.entity.find('mantle.party.contact.PartyContactMechTelecomNumber')
                .condition('contactNumber','like','%' + (digits.length() > 10 ? digits[-10..-1] : digits) + '%')
                .conditionDate('fromDate','thruDate',ec.user.nowTimestamp).selectField('partyId').distinct(true).list()*.partyId
            if (phoneParties) matches.add(cf.makeCondition('partyId',org.moqui.entity.EntityCondition.IN,phoneParties))
        }
        query.condition(cf.makeCondition(matches,org.moqui.entity.EntityCondition.OR))
    }
    query
}
salesCustomerOptions = { rows, boolean includePhone = false ->
    def phones = includePhone && rows ? ec.entity.find('mantle.party.contact.PartyContactMechTelecomNumber')
        .condition('partyId','in',rows*.partyId).conditionDate('fromDate','thruDate',ec.user.nowTimestamp)
        .orderBy('-contactMechPurposeId,-fromDate').list().groupBy { it.partyId } : [:]
    rows.collect { row ->
        def phone = phones[row.partyId]?.first()
        [id:row.partyId,name:row.organizationName ?: [row.firstName,row.lastName].findAll().join(' ') ?: row.partyId,
            phone:phone?.contactNumber ? (phone.countryCode ? '+' + phone.countryCode + ' ' : '') + phone.contactNumber : '']
    }
}
salesWorkspaceRoot = (ec.web.request.servletPath == '/qapps' || ec.web.request.requestURI.startsWith('/qapps/')) ?
        '/qapps/zenith/sales/' : '/apps/zenith/sales/'
