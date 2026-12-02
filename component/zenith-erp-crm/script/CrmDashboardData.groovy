import org.moqui.entity.EntityCondition as EC
import java.sql.Timestamp
import java.time.temporal.ChronoUnit

context.defaultPeriod = 'today'
context.throughToday = false
ec.resource.script('component://zenith-erp-crm/script/CrmPeriod.groovy', null)
def org = crmOrganization?.activeOrgId
def now = ec.user.nowTimestamp
def zone = ec.user.timeZone.toZoneId()
def start = context.periodStart
def end = start ? context.periodEnd : null
def first = context.crmRangeStart
def last = context.crmRangeEnd
def dayCount = first && !context.rangeError ? ChronoUnit.DAYS.between(first,last) + 1 : 0
def previous = dayCount ? first.minusDays(dayCount) : null
def previousStart = previous ? Timestamp.from(previous.atStartOfDay(zone).toInstant()) : null
def selection = [period:context.period]
if (first) selection += [startDate:first.toString(), endDate:last.toString()]
// QSPA loads fragments from /apps/...qvt while the visible shell is /qapps.
def root = (sri.renderMode == 'qvt' || ec.web?.request?.requestURI?.contains('/qapps/')) ? '/qapps/zenith' : '/apps/zenith'
def url = { path, params = [:] ->
    def query = params.findAll { k,v -> v != null }.collect { k,v -> k + '=' + URLEncoder.encode(v.toString(), 'UTF-8') }.join('&')
    root + path + (query ? '?' + query : '')
}
def drill = selection + [dashboardRange:'Y']
def pipeline = { extra -> url('/Crm/Pipeline', drill + extra) }
def activity = { view -> url('/Crm/Activities', drill + [view:view, dashboardDue:'Y',asOf:now.time]) }
def links = [dashboard:url('/Crm/Dashboard'), refresh:url('/Crm/Dashboard',selection), leads:url('/Crm/Leads',drill + [cohort:'created']),
             activeDeals:pipeline([cohort:'open']), wonDeals:pipeline([cohort:'won']), recentDeals:pipeline([cohort:'recent',orderByField:'-dealUpdatedDate']),
             overdue:activity('overdue'),upcoming:activity('upcoming'), addLead:url('/Crm/Leads',[_openDialog:'NewLeadDialog']),
             addActivity:url('/Crm/Activities',[_openDialog:'ScheduleActivityDialog']), createDeal:url('/Crm/Pipeline',[_openDialog:'NewOppDialog']),
             addContact:url('/Contacts/FindContact',[_openDialog:'NewPersonDialog'])]
def permissions = [leads:false,deals:false,activities:false,contacts:false,write:false]
def metrics = [newLeads:0,leadComparison:'',activeDeals:0,pipelineValue:'—',wonDeals:0,wonValue:'—',overdue:0]
dash = [range:[period:period,startDate:first?.toString(),endDate:last?.toString(),label:dateRangeLabel,
               comparisonLabel:previous ? "${previous} – ${first.minusDays(1)}" : 'No preceding period'],
        generatedAt:ec.l10n.format(now,'dd MMM yyyy, HH:mm'),error:context.rangeError,missingOrg:!org || org == '_NA_',
        permissions:permissions,kpis:metrics,stages:[],trend:[],upcoming:[],recentDeals:[],insights:[],links:links]
if (dash.error || dash.missingOrg) return
try {
    def policy = ec.service.sync().name('zenith.base.RoleAccessServices.get#AssignedRoleScope').disableAuthz().call()
    def allowed = { module, route -> policy.restricted == false || policy.legacyModules?.contains(module) || policy.selections?.get(module)?.contains(route) }
    permissions.leads = allowed('crm','/Crm/Leads')
    permissions.deals = allowed('crm','/Crm/Pipeline')
    permissions.activities = allowed('crm','/Crm/Activities')
    permissions.contacts = allowed('contacts','/Contacts/FindContact') &&
        ec.service.sync().name('zenith.base.SecurityServices.check#ModuleWriteAccess').parameter('moduleId','contacts').disableAuthz().call().canWrite == true
    permissions.write = modCanWrite == true
    def linkAccess = [leads:permissions.leads, activeDeals:permissions.deals, wonDeals:permissions.deals, recentDeals:permissions.deals,
        overdue:permissions.activities, upcoming:permissions.activities, addLead:permissions.write && permissions.leads,
        createDeal:permissions.write && permissions.deals, addActivity:permissions.write && permissions.activities,
        addContact:permissions.contacts]
    linkAccess.each { key, visible -> if (!visible) links.remove(key) }
    def calc = ec.resource.script('component://zenith-erp-crm/script/CrmDashboardAggregation.groovy', null)
    def find = { entity -> ec.entity.find(entity).condition('organizationPartyId',org) }
    def ranged = { query, field ->
        if (start) query.condition(field, EC.GREATER_THAN_EQUAL_TO, start).condition(field, EC.LESS_THAN, end)
        query
    }
    def fmt = { amount -> ec.l10n.format(amount,'#,##0.00') }
    if (permissions.leads) {
        def leads = ranged(find('zenith.erp.crm.Lead'),'createdDate').selectFields(['leadId','statusId','createdDate']).list()
        metrics.newLeads = leads.size()
        def conversionComparison = ''
        if (previousStart) {
            def prior = find('zenith.erp.crm.Lead').condition('createdDate',EC.GREATER_THAN_EQUAL_TO,previousStart).condition('createdDate',EC.LESS_THAN,start)
            def old = prior.count()
            if (old) {
                def priorConverted = prior.condition('statusId','LeadConverted').count()
                conversionComparison = " Previous cohort: ${priorConverted}/${old} (${Math.round(priorConverted * 100.0d / old)}%) for ${dash.range.comparisonLabel}."
            } else conversionComparison = ' The preceding period had no leads to compare.'
            def delta = leads.size() - old
            metrics.leadComparison = (delta > 0 ? '+' : '') + delta + ' vs. previous period (' + old + ')'
        } else metrics.leadComparison = 'No preceding period for all time'
        dash.trend = calc.trend(leads,first,last,zone)
        def converted = leads.count { it.statusId == 'LeadConverted' }
        dash.insights << [title:'Lead conversion',body:leads ? "${Math.round(converted * 100.0d / leads.size())}% of leads created in this range are now converted." : 'No leads were created in this range.',
                          evidence:"${converted} converted / ${leads.size()} created." + conversionComparison,url:links.leads]
    }
    def lookup = { entity, field, ids ->
        ids = ids.findAll().unique()
        ids ? find(entity).condition(field, EC.IN, ids).list().collectEntries { [(it[field]):it] } : [:]
    }
    def customers = { ids ->
        if (!allowed('crm','/Crm/Contacts')) return [:]
        ids = ids.findAll().unique()
        ids ? ec.entity.find('zenith.erp.contacts.ContactListView').condition('ownerPartyId',org).condition('partyId', EC.IN,ids)
            .selectFields(['partyId','organizationName','firstName','lastName']).list().collectEntries { [(it.partyId):it.organizationName ?: [it.firstName,it.lastName].findAll().join(' ')] } : [:]
    }
    def currency
    if (permissions.deals) {
        currency = find('zenith.erp.base.CompanySettings').condition('settingKey','CURRENCY_UOM_ID').limit(1).list().find()?.settingValue
        def entity = 'zenith.erp.crm.OpportunityListView'
        def cf = ec.entity.conditionFactory
        def openQuery = ranged(find(entity),'estimatedCloseDate').condition(cf.makeCondition([
            cf.makeCondition('opportunityStageId',EC.NOT_IN,['SoClosedWon','SoClosedLost']),
            cf.makeCondition('opportunityStageId',EC.EQUALS,null)],EC.OR))
        def fields = ['salesOpportunityId','estimatedAmount','currencyUomId','estimatedProbability','opportunityStageId']
        def open = openQuery.selectFields(fields).list()
        def won = ranged(find(entity),'wonDate').condition('opportunityStageId','SoClosedWon').selectFields(fields).list()
        metrics.activeDeals = open.size()
        metrics.pipelineValue = calc.money(open,currency,fmt)
        metrics.wonDeals = won.size()
        metrics.wonValue = calc.money(won,currency,fmt)
        def settings = find('zenith.erp.crm.CrmStageSetting').list().collectEntries { [(it.opportunityStageId):it] }
        def stages = ec.entity.find('mantle.sales.opportunity.SalesOpportunityStage').orderBy('sequenceNum,opportunityStageId').list().collect {
            def setting = settings[it.opportunityStageId]
            [id:it.opportunityStageId,label:setting?.displayName ?: it.description,active:setting?.isActive != 'N',seq:setting?.sequenceNum != null ? setting.sequenceNum : it.sequenceNum]
        }.sort { it.seq ?: 0 }
        def stageNames = stages.collectEntries { [(it.id):it.label] }
        dash.stages = calc.stages(stages,open,currency,fmt)
        dash.stages.each { it.url = pipeline(it.id ? [cohort:'open',stageName:it.id] : [cohort:'open',unstaged:'Y']) }
        def recent = ranged(find(entity),'dealUpdatedDate').selectFields(fields + ['leadId','accountPartyId','leadSourceId','opportunityName','dealUpdatedDate']).orderBy('-dealUpdatedDate,salesOpportunityId').limit(5).list()
        def leadMap = permissions.leads ? lookup('zenith.erp.crm.Lead','leadId',recent*.leadId) : [:]
        def sourceIds = recent.collect { it.leadSourceId ?: leadMap[it.leadId]?.leadSourceId }.findAll().unique()
        def sources = sourceIds ? ec.entity.find('zenith.erp.crm.LeadSource').condition('leadSourceId',EC.IN,sourceIds)
            .condition(cf.makeCondition([cf.makeCondition('organizationPartyId',EC.EQUALS,org),cf.makeCondition('organizationPartyId',EC.EQUALS,null)],EC.OR))
            .list().collectEntries { [(it.leadSourceId):it.description] } : [:]
        def accountNames = customers(recent*.accountPartyId)
        dash.recentDeals = recent.collect { r ->
            def lead = leadMap[r.leadId]
            [id:r.salesOpportunityId,name:r.opportunityName ?: r.salesOpportunityId,customer:accountNames[r.accountPartyId] ?: lead?.companyName ?: '—',
             won:r.opportunityStageId == 'SoClosedWon',source:sources[r.leadSourceId ?: lead?.leadSourceId] ?: 'Unspecified',stage:stageNames[r.opportunityStageId] ?: 'No stage assigned',
             value:calc.money([r],currency,fmt),updatedLabel:ec.l10n.format(r.dealUpdatedDate,'dd MMM yyyy, HH:mm'),
             url:allowed('crm','/Crm/EditOpportunity') ? url('/Crm/EditOpportunity',[salesOpportunityId:r.salesOpportunityId]) : url('/Crm/Pipeline',[salesOpportunityId:r.salesOpportunityId,period:'all'])]
        }
        def potential = open.findAll { it.estimatedProbability != null && it.estimatedProbability >= 0.70G }
        dash.insights << [title:'High-potential deals',body:'Open deals with a recorded win probability of at least 70%.',
            evidence:"${potential.size()} of ${open.size()} open · ${calc.money(potential,currency,fmt)} estimated value",url:pipeline([cohort:'potential'])]
    }
    if (permissions.activities) {
        def scheduled = { ranged(find('zenith.erp.crm.CrmActivity').condition('statusId','Scheduled'),'dueDate') }
        def overdue = scheduled().condition('dueDate',EC.LESS_THAN,now).selectFields(['activityId','priority','salesOpportunityId','leadId']).list()
        metrics.overdue = overdue.size()
        def urgent = overdue.count { it.priority?.toLowerCase(Locale.ROOT) in ['high','urgent'] }
        def overdueEvidence = "${metrics.overdue} overdue · ${urgent} high priority"
        if (permissions.deals) {
            def linked = lookup('mantle.sales.opportunity.SalesOpportunity','salesOpportunityId',overdue*.salesOpportunityId)
                .values().findAll { !(it.opportunityStageId in ['SoClosedWon','SoClosedLost']) }
            if (linked) overdueEvidence += " · ${calc.money(linked,currency,fmt)} across ${linked.size()} linked open deals"
        }
        if (permissions.leads) {
            def linked = lookup('zenith.erp.crm.Lead','leadId',overdue*.leadId).values().findAll { it.estimatedAmount != null }
            if (linked) {
                def values = linked.collect { it.estimatedAmount }.sort()
                def limits = values.first() == values.last() ? fmt(values.first()) : fmt(values.first()) + '–' + fmt(values.last())
                overdueEvidence += " · ${linked.size()} linked leads with recorded estimates of ${limits} (currency unrecorded)"
            }
        }
        def tasks = scheduled().condition('dueDate',EC.GREATER_THAN_EQUAL_TO,now).orderBy('dueDate,activityId').limit(5).list()
        def accounts = customers(tasks*.contactPartyId)
        def leads = permissions.leads ? lookup('zenith.erp.crm.Lead','leadId',tasks*.leadId) : [:]
        def deals = permissions.deals ? lookup('mantle.sales.opportunity.SalesOpportunity','salesOpportunityId',tasks*.salesOpportunityId) : [:]
        def dealCustomers = customers(deals.values()*.accountPartyId)
        dash.upcoming = tasks.collect { r ->
            def lead = leads[r.leadId]
            [id:r.activityId,subject:r.subject ?: r.activityId,customer:accounts[r.contactPartyId] ?: lead?.companyName ?: [lead?.firstName,lead?.lastName].findAll().join(' ') ?: dealCustomers[deals[r.salesOpportunityId]?.accountPartyId] ?: '—',
             type:r.activityType ?: '—',priority:r.priority ?: 'Unspecified',dueLabel:ec.l10n.format(r.dueDate,'dd MMM, HH:mm'),
             url:allowed('crm','/Crm/ActivityDetail') ? url('/Crm/ActivityDetail',[activityId:r.activityId]) : url('/Crm/Activities',[period:'all',activityId:r.activityId])]
        }
        dash.insights << [title:'Overdue follow-ups',body:'Scheduled activities due before the dashboard refresh, within the selected range.',
                          evidence:overdueEvidence,url:links.overdue]
    }
} catch (Exception ex) {
    ec.logger.error('Could not load CRM dashboard', ex)
    dash.error = 'CRM data could not be loaded. Please retry or contact support.'
}
