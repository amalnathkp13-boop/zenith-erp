// The caller supplies an organization ID resolved from its authorized billing scope or tenant record.
def organizationId = voiceOrganizationPartyId?.toString()
if (!organizationId || organizationId == '_NA_') return [mode:'D', enabled:false]

def mode = 'D'
if (ec.factory.componentBaseLocations.containsKey('zenith-erp-saas')) {
    def tenants = ec.entity.find('zenith.erp.saas.SaasTenant').condition('organizationPartyId', organizationId)
        .selectField('tenantId').limit(2).disableAuthz().list()
    if (tenants.size() == 1) {
        def saved = ec.entity.find('zenith.erp.saas.SaasTenantConfig')
            .condition([tenantId:tenants[0].tenantId, configKey:'VOICE_BILLING_ENABLED'])
            .useCache(false).disableAuthz().one()?.configValue
        if (saved in ['Y','N']) mode = saved
    }
}

def serverOrganization = System.getenv('ZENITH_VOICE_BILLING_ORG')?.trim()
return [mode:mode, enabled:mode == 'Y' || (mode == 'D' && organizationId == serverOrganization)]
