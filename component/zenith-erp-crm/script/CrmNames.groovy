// Readable names for the ids kept on CRM records. The caller passes only ids found on its own organization's records.
// users(ids) gives [userId:name]; history(events) gives CrmAuditEvent rows with names in place of ids.
def ctx = ec
def orgId = org
def users = { ids ->
    def wanted = ids.findAll { it }.unique()
    wanted ? ctx.entity.find('moqui.security.UserAccount').condition('userId','in',wanted)
            .selectFields(['userId','userFullName','username']).disableAuthz().list()
            .collectEntries { [(it.userId):it.userFullName ?: it.username] } : [:]
}
def lookup = { entity, key, text, ids ->
    ids ? ctx.entity.find(entity).condition(key,'in',ids).list().findAll { !it.isField('organizationPartyId') || it.organizationPartyId in [null,orgId] }
            .collectEntries { [(it.get(key)):it.get(text)] } : [:]
}
def history = { events ->
    def rows = events.collect { it.getMap() }
    def people = users(rows*.actorUserId + rows.findAll { it.action in ['OwnerChange','Reassigned'] }.collectMany { [it.previousValue,it.newValue] })
    def values = { actions -> rows.findAll { it.action in actions }.collectMany { [it.previousValue,it.newValue] }
            .findAll { it }.collectMany { it.split(' / ') as List }.unique() } // SourceCorrection stores "original / latest"
    def named = [OwnerChange:people, Reassigned:people]
    named.StatusChange = lookup('moqui.basic.StatusItem','statusId','description',values(['StatusChange']))
    // Conversion goes from a lead status to the customer it became.
    def converted = values(['Conversion','ConversionOverride'])
    def conversion = lookup('moqui.basic.StatusItem','statusId','description',converted)
    if (converted) ctx.entity.find('mantle.party.PartyDetail').condition('partyId','in',converted).condition('ownerPartyId',orgId).list()
            .each { conversion[it.partyId] = it.organizationName ?: [it.firstName,it.lastName].findAll().join(' ') ?: it.partyId }
    named.Conversion = named.ConversionOverride = conversion
    def sources = lookup('zenith.erp.crm.LeadSource','leadSourceId','description',values(['Captured','NewTouch','SourceCorrection']))
    ['Captured','NewTouch','SourceCorrection'].each { named[it] = sources }
    def stageIds = values(['StageChanged'])
    named.StageChanged = lookup('mantle.sales.opportunity.SalesOpportunityStage','opportunityStageId','description',stageIds)
    if (stageIds) ctx.entity.find('zenith.erp.crm.CrmStageSetting').condition('organizationPartyId',orgId)
            .condition('opportunityStageId','in',stageIds).list().each { if (it.displayName) named.StageChanged[it.opportunityStageId] = it.displayName }
    named.PipelineChanged = lookup('zenith.erp.crm.CrmPipeline','pipelineId','pipelineName',values(['PipelineChanged']))
    def show = { action, value ->
        if (!value) return action in ['OwnerChange','Reassigned'] ? 'Unassigned' : null
        // Due dates are stored as ISO instants.
        if (value ==~ /\d{4}-\d{2}-\d{2}T[\d:.]+Z/)
            return ctx.l10n.format(java.sql.Timestamp.from(java.time.Instant.parse(value)),'dd MMM yyyy HH:mm')
        value.split(' / ').collect { named[action]?.get(it) ?: it }.join(' / ')
    }
    rows.collect { row -> row + [previousValue:show(row.action,row.previousValue), newValue:show(row.action,row.newValue),
            actorName:row.actorUserId ? (people[row.actorUserId] ?: row.actorUserId) : 'System',
            action:row.action?.replaceAll(/(?<=[a-z])(?=[A-Z])/,' ')?.toLowerCase()?.capitalize()] }
}
return [users:users, history:history]
