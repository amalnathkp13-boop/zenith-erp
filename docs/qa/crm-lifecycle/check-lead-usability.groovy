// Disposable runtime only. Synthetic records are removed by captured IDs.
import org.moqui.Moqui
import org.moqui.impl.context.ExecutionContextFactoryImpl
assert System.getProperty('crm.qa.disposable') == 'true'
System.setProperty('moqui.runtime', new File('runtime').absolutePath)
System.setProperty('moqui.conf', 'conf/MoquiDevConf.xml')
def ecf = new ExecutionContextFactoryImpl()
Moqui.dynamicInit(ecf)
def ec = ecf.executionContext
def orgs = [], leads = [], sources = [], activities = []
def supplierId = null, supplierMechId = null
def priorOrg = null
def repId = null, repRelationshipId = null, savedFilterId = null, scoringRuleId = null, customGroupId = null
def regressionFailures = []
def regression = { name, Closure verify -> try { verify(); println 'PASS: ' + name } catch (AssertionError failure) { regressionFailures << name; println 'RED: ' + name + ': ' + failure.message } }
def tx = { Closure action -> def began = ec.transaction.begin(null); try { def result=action(); ec.transaction.commit(began); result } catch(Throwable t) { ec.transaction.rollback(began,'QA failure',t); throw t } }
def call = { name, values -> ec.message.clearAll(); def result = ec.service.sync().name('zenith.crm.CrmServices.' + name).parameters(values).call(); assert !ec.message.hasError(): ec.message.errorsString; result }
def reject = { name, values -> ec.message.clearAll(); ec.service.sync().name('zenith.crm.CrmServices.' + name).parameters(values).call(); assert ec.message.hasError(): 'Expected rejection: ' + name; ec.message.clearAll() }
try {
    assert ec.user.loginUser('john.doe', System.getenv('CRM_QA_PASSWORD'))
    priorOrg = ec.user.getPreference('ACTIVE_ORGANIZATION')
    ec.artifactExecution.disableAuthz()
    def org = 'QA_LEAD_USABILITY', other = 'QA_LEAD_USABILITY_OTHER'
    tx { [org, other].each { ec.entity.makeValue('mantle.party.Party').setAll([partyId:it,partyTypeEnumId:'PtyOrganization']).create(); orgs << it } }
    ec.user.setPreference('ACTIVE_ORGANIZATION',org)
    def foreign = tx { ec.entity.makeValue('zenith.erp.crm.LeadSource').setAll([organizationPartyId:other,description:'Foreign QA source',isActive:'Y']).setSequencedIdPrimary().create() }
    sources << foreign.leadSourceId
    def made = call('create#Lead',[firstName:'QA Sample',companyName:'QA Bakery',mobile:'5550000001',interestCategory:'Software',newSourceName:'QA Direct Visit',externalSubmissionId:'QA_LU_SUBMISSION'])
    leads << made.leadId
    def lead = ec.entity.find('zenith.erp.crm.Lead').condition('leadId',made.leadId).one()
    sources << lead.leadSourceId
    def sourceCountBeforeReplay = ec.entity.find('zenith.erp.crm.LeadSource').condition('organizationPartyId',org).count()
    def replay = call('create#Lead',[firstName:'QA Retry',mobile:'5550000001',newSourceName:'QA Replay Must Not Create',externalSubmissionId:'QA_LU_SUBMISSION'])
    def replaySources = ec.entity.find('zenith.erp.crm.LeadSource').condition([organizationPartyId:org,description:'QA Replay Must Not Create']).list()
    sources.addAll(replaySources*.leadSourceId)
    assert replay.leadId == lead.leadId
    regression('intake replay does not create an unused source') { assert ec.entity.find('zenith.erp.crm.LeadSource').condition('organizationPartyId',org).count() == sourceCountBeforeReplay }
    assert lead.interestCategory == 'Software' && lead.rating == 'Unassessed'
    assert lead.firstTouchSourceId == lead.leadSourceId && lead.latestTouchSourceId == lead.leadSourceId
    def again = call('create#LeadSource',[description:' qa direct visit ']); assert again.leadSourceId == lead.leadSourceId
    reject('create#Lead',[firstName:'QA Bad',mobile:'5550000002',leadSourceId:lead.leadSourceId,interestCategory:'Invalid'])
    reject('create#Lead',[firstName:'QA Duplicate',mobile:'5550000001',leadSourceId:lead.leadSourceId])
    regression('the same phone with or without country code is a duplicate') {
        ['+915550000001','05550000001'].each { reject('create#Lead',[firstName:'QA Same Phone',mobile:it,leadSourceId:lead.leadSourceId]) }
    }
    regression('a foreign number matches with or without the plus sign') {
        leads << call('create#Lead',[firstName:'QA Foreign Phone',mobile:'+15550000021',leadSourceId:lead.leadSourceId]).leadId
        reject('create#Lead',[firstName:'QA Foreign Again',mobile:'15550000021',leadSourceId:lead.leadSourceId])
    }
    regression('a lead sharing a phone with a supplier converts into that contact') {
        tx {
            supplierId = 'QA_LU_SUPPLIER'; supplierMechId = 'QA_LU_SUPPLIER_TEL'
            ec.entity.makeValue('mantle.party.Party').setAll([partyId:supplierId,partyTypeEnumId:'PtyOrganization',ownerPartyId:org]).create()
            ec.entity.makeValue('mantle.party.Organization').setAll([partyId:supplierId,organizationName:'QA Supplier']).create()
            ec.entity.makeValue('mantle.party.PartyRole').setAll([partyId:supplierId,roleTypeId:'Supplier']).create()
            ec.entity.makeValue('mantle.party.contact.ContactMech').setAll([contactMechId:supplierMechId,contactMechTypeEnumId:'CmtTelecomNumber']).create()
            ec.entity.makeValue('mantle.party.contact.TelecomNumber').setAll([contactMechId:supplierMechId,contactNumber:'5550000009']).create()
            ec.entity.makeValue('mantle.party.contact.PartyContactMech').setAll([partyId:supplierId,contactMechId:supplierMechId,
                contactMechPurposeId:'PhonePrimary',fromDate:java.sql.Timestamp.from(java.time.Instant.EPOCH)]).create()
        }
        def shared = call('create#Lead',[firstName:'QA Shared Phone',mobile:'+915550000009',leadSourceId:lead.leadSourceId,allowDuplicate:'Y']).leadId
        leads << shared
        tx { ec.entity.find('zenith.erp.crm.Lead').condition('leadId',shared).one().set('statusId','LeadQualified').update() }
        assert call('get#LeadCustomerMatches',[leadId:shared]).matches*.partyId == [supplierId]
        reject('convert#Lead',[leadId:shared,createOpportunity:'N'])
        assert call('convert#Lead',[leadId:shared,createOpportunity:'N',reusePartyId:supplierId]).partyId == supplierId
        assert ec.entity.find('mantle.party.PartyRole').condition('partyId',supplierId).list()*.roleTypeId.toSet() == ['Supplier','Customer'] as Set
    }
    def beforeCount = ec.entity.find('zenith.erp.crm.LeadSource').condition('organizationPartyId',org).count()
    reject('create#Lead',[firstName:'QA Broken',mobile:'bad',newSourceName:'QA Must Roll Back'])
    assert ec.entity.find('zenith.erp.crm.LeadSource').condition('organizationPartyId',org).count() == beforeCount
    call('update#Lead',[leadId:lead.leadId,interestCategory:'Both'])
    assert ec.entity.find('zenith.erp.crm.LeadListView').condition('leadId',lead.leadId).one().interestCategory == 'Both'
    reject('update#Lead',[leadId:lead.leadId,interestCategory:'Invalid'])
    regression('an administrator can reopen a lost lead and the reason stays in history') {
        call('update#Lead',[leadId:lead.leadId,statusId:'LeadLost',lostReason:'QA no budget'])
        reject('update#Lead',[leadId:lead.leadId,statusId:'LeadQualified'])
        call('update#Lead',[leadId:lead.leadId,statusId:'LeadContacted',lostReason:'QA no budget'])
        def reopened = ec.entity.find('zenith.erp.crm.Lead').condition('leadId',lead.leadId).one()
        assert reopened.statusId == 'LeadContacted' && !reopened.lostReason
        assert ec.entity.find('zenith.erp.crm.CrmAuditEvent').condition([recordId:lead.leadId,action:'StatusChange',newValue:'LeadContacted']).list().any { it.note == 'QA no budget' }
    }
    def dates = [lead.firstTouchDate,lead.latestTouchDate]
    def touches = ec.entity.find('zenith.erp.crm.LeadTouch').condition('leadId',lead.leadId).count()
    scoringRuleId = 'QA_LU_RULE'
    tx { ec.entity.makeValue('zenith.erp.crm.LeadScoringRule').setAll([scoringRuleId:scoringRuleId,ruleName:'QA Source score',fieldName:'latestTouchSourceId',operator:'equals',fieldValue:'Exhibition',scorePoints:7,isActive:'Y']).create() }
    def oldScore = lead.score
    call('correct#LeadSource',[leadId:lead.leadId,leadSourceId:'Exhibition',correctionScope:'Both',note:'QA attribution correction'])
    lead = ec.entity.find('zenith.erp.crm.Lead').condition('leadId',lead.leadId).one()
    regression('source correction recomputes source-dependent score') { assert lead.score == oldScore + 7 }
    assert lead.leadSourceId == 'Exhibition' && lead.firstTouchSourceId == 'Exhibition' && lead.latestTouchSourceId == 'Exhibition'
    assert [lead.firstTouchDate,lead.latestTouchDate] == dates
    assert ec.entity.find('zenith.erp.crm.LeadTouch').condition('leadId',lead.leadId).count() == touches
    assert ec.entity.find('zenith.erp.crm.CrmAuditEvent').condition([recordId:lead.leadId,action:'SourceCorrection']).list().any { it.note == 'QA attribution correction' }
    regression('legacy update cannot clear lead source') { reject('update#Lead',[leadId:lead.leadId,leadSourceId:'']) }
    call('correct#LeadSource',[leadId:lead.leadId,leadSourceId:'Other',correctionScope:'Original',note:'QA original only'])
    regression('lead history shows source names instead of ids') {
        def events = ec.entity.find('zenith.erp.crm.CrmAuditEvent').condition([recordType:'Lead',recordId:lead.leadId,action:'SourceCorrection']).list()
        def shown = ec.resource.script('component://zenith-erp-crm/script/CrmNames.groovy',null,[org:org]).history(events)
        def nameOf = { id -> ec.entity.find('zenith.erp.crm.LeadSource').condition('leadSourceId',id).one().description }
        def original = shown.find { it.note == 'QA original only' }
        assert original.newValue == nameOf('Other') + ' / ' + nameOf('Exhibition')
        assert original.action == 'Source correction' && original.actorName != original.actorUserId
    }
    assert ec.entity.find('zenith.erp.crm.Lead').condition('leadId',lead.leadId).one().latestTouchSourceId == 'Exhibition'
    tx { ec.entity.find('zenith.erp.crm.Lead').condition('leadId',lead.leadId).one().setAll([leadSourceId:'Other',firstTouchSourceId:null,latestTouchSourceId:null]).update() }
    call('correct#LeadSource',[leadId:lead.leadId,leadSourceId:'Exhibition',correctionScope:'Original',note:'QA legacy source correction'])
    def legacyCorrected = ec.entity.find('zenith.erp.crm.Lead').condition('leadId',lead.leadId).one()
    regression('legacy original-only correction preserves effective latest source') {
        assert (legacyCorrected.latestTouchSourceId ?: legacyCorrected.leadSourceId) == 'Other'
        assert [legacyCorrected.firstTouchDate,legacyCorrected.latestTouchDate] == dates
    }
    savedFilterId = call('save#CrmFilter',[screenName:'Leads',filterName:'QA Software Leads',interestCategory:'Software']).filterId
    def saved = ec.entity.find('zenith.erp.crm.CrmSavedFilter').condition('filterId',savedFilterId).one()
    regression('saved category filter round trips') { assert new groovy.json.JsonSlurper().parseText(saved.filterJson).interestCategory == 'Software' }
    def inactiveSourceId = call('create#LeadSource',[description:'QA Inactive Source']).leadSourceId
    sources << inactiveSourceId
    tx { ec.entity.find('zenith.erp.crm.LeadSource').condition('leadSourceId',inactiveSourceId).one().set('isActive','N').update() }
    reject('correct#LeadSource',[leadId:lead.leadId,leadSourceId:inactiveSourceId,correctionScope:'Both'])
    reject('create#Lead',[firstName:'QA Inactive source',mobile:'5550000004',leadSourceId:inactiveSourceId])
    reject('correct#LeadSource',[leadId:lead.leadId,leadSourceId:foreign.leadSourceId,correctionScope:'Both'])
    reject('correct#LeadSource',[leadId:lead.leadId,leadSourceId:'Other',correctionScope:'Invalid'])
    ec.user.setPreference('ACTIVE_ORGANIZATION',other)
    reject('correct#LeadSource',[leadId:lead.leadId,leadSourceId:'Other',correctionScope:'Both'])
    ec.user.setPreference('ACTIVE_ORGANIZATION',org)
    def zone = ec.user.timeZone.toZoneId()
    def today = ec.user.nowTimestamp.toInstant().atZone(zone).toLocalDate()
    def midnight = { day -> java.sql.Timestamp.from(day.atStartOfDay(zone).toInstant()) }
    def tomorrow = midnight(today.plusDays(1))
    def rows = [
        [activityId:'QA_LU_OVERDUE',dueDate:midnight(today.minusDays(1)),assignedToUserId:ec.user.userId],
        [activityId:'QA_LU_TODAY',dueDate:new java.sql.Timestamp(tomorrow.time - 1),assignedToUserId:ec.user.userId],
        [activityId:'QA_LU_TOMORROW',dueDate:tomorrow],
        [activityId:'QA_LU_DONE',dueDate:midnight(today),statusId:'Completed'],
        [activityId:'QA_LU_FOREIGN',dueDate:midnight(today),organizationPartyId:other]]
    tx { rows.each { row ->
        ec.entity.makeValue('zenith.erp.crm.CrmActivity').setAll([organizationPartyId:org,leadId:lead.leadId,
            activityType:'FollowUp',statusId:'Scheduled',subject:'QA Next action'] + row).create()
        activities << row.activityId
    } }
    def screen = { inputs ->
        def result
        ec.context.push([crmOrganization:[activeOrgId:org]] + inputs)
        try {
            ecf.screen.getScreenDefinition('component://zenith-erp-crm/screen/zenith/crm/Crm/FollowUps.xml').rootSection.actions.run(ec)
            result = [ids:ec.context.followUps*.activityId, count:ec.context.followUpCount]
        } finally { ec.context.pop() }
        result
    }
    assert screen([queue:'today']).ids == ['QA_LU_TODAY']
    assert screen([queue:'overdue']).ids == ['QA_LU_OVERDUE']
    assert screen([queue:'upcoming']).ids == ['QA_LU_TOMORROW']
    assert screen([queue:'due']).ids == ['QA_LU_OVERDUE','QA_LU_TODAY']
    assert screen([queue:'all',ownership:'mine']).count == 2
    assert screen([queue:'all',crmOrganization:[activeOrgId:other]]).count == 0 : 'A cross-tenant activity/lead link must not appear'
    tx { (1..30).each { n ->
        def id = 'QA_LU_PAGE_' + n.toString().padLeft(2,'0')
        ec.entity.makeValue('zenith.erp.crm.CrmActivity').setAll([activityId:id,organizationPartyId:org,
            leadId:lead.leadId,activityType:'FollowUp',statusId:'Scheduled',subject:'QA Paged action',dueDate:tomorrow]).create()
        activities << id
    } }
    assert screen([queue:'all',pageIndex:0]).ids.size() == 25
    assert screen([queue:'all',pageIndex:1]).ids.size() == 8
    tx {
        repId = 'QA_LEAD_USABILITY_REP'
        ec.entity.makeValue('mantle.party.Party').setAll([partyId:repId,partyTypeEnumId:'PtyPerson']).create()
        def demo = ec.entity.find('moqui.security.UserAccount').condition('username','john.doe').one()
        def values = [userId:repId,partyId:repId,username:'qa.lead.usability.rep',userFullName:'QA Sales Representative',disabled:'N',requirePasswordChange:'N']
        ['currentPassword','passwordSalt','passwordHashType','passwordBase64'].each { values[it] = demo.get(it) }
        ec.entity.makeValue('moqui.security.UserAccount').setAll(values).create()
        ec.entity.makeValue('moqui.security.UserGroupMember').setAll([userId:repId,userGroupId:'ZENITH_SALES_MGR',fromDate:java.sql.Timestamp.from(java.time.Instant.EPOCH)]).create()
        def rel = ec.entity.makeValue('mantle.party.PartyRelationship').setAll([fromPartyId:repId,toPartyId:org,
            relationshipTypeEnumId:'PrtAgent',toRoleTypeId:'OrgInternal',fromDate:java.sql.Timestamp.from(java.time.Instant.EPOCH)]).setSequencedIdPrimary().create()
        repRelationshipId = rel.partyRelationshipId
    }
    ec.user.logoutUser()
    assert ec.user.loginUser('qa.lead.usability.rep',System.getenv('CRM_QA_PASSWORD'))
    ec.user.setPreference('ACTIVE_ORGANIZATION',org)
    reject('create#LeadSource',[description:'QA Forbidden Source'])
    reject('correct#LeadSource',[leadId:lead.leadId,leadSourceId:'Exhibition',correctionScope:'Both'])
    def repLead = call('create#Lead',[firstName:'QA Representative Lead',mobile:'5550000003',leadSourceId:'Other',interestCategory:'Hardware'])
    leads << repLead.leadId
    regression('a representative cannot reopen a lost lead') {
        call('update#Lead',[leadId:repLead.leadId,statusId:'LeadLost',lostReason:'QA wrong number'])
        reject('update#Lead',[leadId:repLead.leadId,statusId:'LeadContacted'])
    }
    customGroupId = 'ZENITH_ORG_QA_LU'
    tx {
        ec.entity.makeValue('moqui.security.UserGroup').setAll([userGroupId:customGroupId,description:'QA CRM restricted role']).create()
        ec.entity.makeValue('zenith.erp.base.OrganizationAccessRole').setAll([userGroupId:customGroupId,organizationPartyId:org,
            roleName:'QA Follow-up role',nameKey:'qa followup role',selectionsJson:'{"crm":["/Crm/Activities"]}']).create()
        ec.entity.makeValue('moqui.security.UserGroupMember').setAll([userId:repId,userGroupId:customGroupId,fromDate:java.sql.Timestamp.from(java.time.Instant.EPOCH)]).create()
    }
    ec.user.logoutUser()
    assert ec.user.loginUser('qa.lead.usability.rep',System.getenv('CRM_QA_PASSWORD'))
    ec.user.setPreference('ACTIVE_ORGANIZATION',org)
    def scopeFor = { -> ec.service.sync().name('zenith.base.RoleAccessServices.get#AssignedRoleScope').call() }
    def activitiesScope = scopeFor()
    regression('Activities-only role does not acquire independent FollowUps grant') { assert !activitiesScope.selections.crm.contains('/Crm/FollowUps') }
    tx { ec.entity.find('zenith.erp.base.OrganizationAccessRole').condition('userGroupId',customGroupId).one().set('selectionsJson','{"crm":["/Crm/FollowUps"]}').update() }
    def followUpScope = scopeFor()
    regression('FollowUps role can open its activity details') { assert followUpScope.selections.crm.contains('/Crm/ActivityDetail') }
    tx { ec.entity.find('zenith.erp.base.OrganizationAccessRole').condition('userGroupId',customGroupId).one().set('selectionsJson','{"crm":["/Crm/Segments","/Crm/Leads"]}').update() }
    def listScope = scopeFor()
    regression('Segments and Leads roles can open a segment and the lead import') {
        assert listScope.selections.crm.containsAll(['/Crm/EditSegment','/Crm/ImportLeads']) && !listScope.selections.crm.contains('/Crm/ContactDetail')
    }
    tx { ec.entity.find('zenith.erp.base.OrganizationAccessRole').condition('userGroupId',customGroupId).one().set('selectionsJson','{"crm":["/Crm/FollowUps"]}').update() }

    ec.user.logoutUser()
    assert ec.user.loginUser('john.doe',System.getenv('CRM_QA_PASSWORD'))
    ec.user.setPreference('ACTIVE_ORGANIZATION',org)
    tx { ec.entity.find('moqui.security.UserGroupMember').condition([userId:repId,userGroupId:'ZENITH_SALES_MGR']).list().each { it.delete() } }
    regression('FollowUps-only staff remain eligible for activity assignment') {
        def available = call('get#AssignmentCandidates',[recordType:'Activity'])
        assert available.candidates.any { it.userId == repId }
    }
    assert regressionFailures.isEmpty(): regressionFailures
    println 'PASS: salesperson lead capture remains available; source configuration and correction require administrator access.'
    println 'PASS: follow-up timezone boundaries, terminal exclusion, ownership, cross-tenant joins and bounded pagination.'
    println 'PASS: category persistence/validation, source reuse/rollback/isolation, duplicate checks, safe rating and attribution scope/history/dates.'
} finally {
    ec.message.clearAll()
    tx {
        if (scoringRuleId) ec.entity.find('zenith.erp.crm.LeadScoringRule').condition('scoringRuleId',scoringRuleId).deleteAll()
        if (savedFilterId) ec.entity.find('zenith.erp.crm.CrmSavedFilter').condition('filterId',savedFilterId).deleteAll()
        activities.each { ec.entity.find('zenith.erp.crm.CrmActivity').condition('activityId',it).deleteAll() }
        for(id in leads) {
            ec.entity.find('zenith.erp.crm.CrmAuditEvent').condition([recordType:'Lead',recordId:id]).deleteAll()
            ec.entity.find('zenith.erp.crm.LeadSubmission').condition('leadId',id).deleteAll()
            ec.entity.find('zenith.erp.crm.LeadTouch').condition('leadId',id).deleteAll()
            ec.entity.find('zenith.erp.crm.CrmActivity').condition('leadId',id).deleteAll()
            ec.entity.find('zenith.erp.crm.Lead').condition('leadId',id).deleteAll()
        }
        if (supplierId) {
            ec.entity.find('mantle.party.contact.PartyContactMech').condition('partyId',supplierId).deleteAll()
            ec.entity.find('mantle.party.contact.TelecomNumber').condition('contactMechId',supplierMechId).deleteAll()
            ec.entity.find('mantle.party.contact.ContactMech').condition('contactMechId',supplierMechId).deleteAll()
            ec.entity.find('mantle.party.PartyRole').condition('partyId',supplierId).deleteAll()
            ec.entity.find('mantle.party.Organization').condition('partyId',supplierId).deleteAll()
            ec.entity.find('mantle.party.Party').condition('partyId',supplierId).deleteAll()
        }
        if (repRelationshipId) ec.entity.find('mantle.party.PartyRelationship').condition('partyRelationshipId',repRelationshipId).deleteAll()
        if (repId) {
            ec.entity.find('moqui.security.UserGroupMember').condition('userId',repId).deleteAll()
            ec.entity.find('moqui.security.UserPreference').condition('userId',repId).deleteAll()
            ec.entity.find('moqui.security.UserAccount').condition('userId',repId).deleteAll()
            ec.entity.find('mantle.party.Party').condition('partyId',repId).deleteAll()
        }
        if (customGroupId) {
            ec.entity.find('zenith.erp.base.OrganizationAccessRole').condition('userGroupId',customGroupId).deleteAll()
            ec.entity.find('moqui.security.UserGroup').condition('userGroupId',customGroupId).deleteAll()
        }
        sources.each { ec.entity.find('zenith.erp.crm.LeadSource').condition('leadSourceId',it).deleteAll() }
        orgs.each { ec.entity.find('mantle.party.Party').condition('partyId',it).deleteAll() }
    }
    ec.user.setPreference('ACTIVE_ORGANIZATION',priorOrg ?: '_NA_')
    // Moqui fills this HashMap from several threads without a lock, so destroy() can crash on it (#667). Its hit counts are disposable here.
    ecf.@artifactStatsInfoByType.clear();ecf.destroy()
}
System.exit(0)
