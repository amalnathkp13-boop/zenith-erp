// Shared by the Sales editor, lookup and registers. Callers resolve _salesOrgId server-side.
salesCustomerQuery = {
    ec.entity.find('mantle.party.PartyDetailAndRole').condition('ownerPartyId', _salesOrgId ?: '__NO_SALES_ORG__')
            .condition('roleTypeId', 'Customer').distinct(true)
            .selectFields(['partyId','organizationName','firstName','lastName'])
            .orderBy('organizationName,firstName,lastName')
}
salesWorkspaceRoot = (ec.web.request.servletPath == '/qapps' || ec.web.request.requestURI.startsWith('/qapps/')) ?
        '/qapps/zenith/sales/' : '/apps/zenith/sales/'
