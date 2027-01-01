// The caller supplies an organization ID resolved from its authorized billing scope or tenant record.
// Voice is on for every shop on every plan. A platform administrator can switch it off for one tenant.
def organizationId = voiceOrganizationPartyId?.toString()
if (!organizationId || organizationId == '_NA_') return [mode:'N', enabled:false]

def mode = 'Y'
if (ec.factory.componentBaseLocations.containsKey('zenith-erp-saas')) {
    def tenants = ec.entity.find('zenith.erp.saas.SaasTenant').condition('organizationPartyId', organizationId)
        .selectField('tenantId').limit(2).disableAuthz().list()
    if (tenants.size() == 1 && ec.entity.find('zenith.erp.saas.SaasTenantConfig')
            .condition([tenantId:tenants[0].tenantId, configKey:'VOICE_BILLING_ENABLED'])
            .useCache(false).disableAuthz().one()?.configValue == 'N') mode = 'N'
}
return [mode:mode, enabled:mode == 'Y']
