import groovy.json.JsonOutput
import groovy.json.JsonSlurper
import java.net.URLEncoder
import java.sql.Timestamp
import java.time.LocalDate
import org.moqui.entity.EntityCondition

// This final Pipeline action is the single cohort for board, list, KPIs and native exports.
def raw = ec.web?.requestParameters ?: [:]
def orgId = crmOrganization.activeOrgId ?: '__NO_ORGANIZATION__'
def zone = ec.user.timeZone.toZoneId()
def today = ec.user.nowTimestamp.toInstant().atZone(zone).toLocalDate()
def cohortValue = (raw.cohort ?: context.cohort ?: 'open').toString()
if (!(cohortValue in ['open','won','lost','all','recent','potential'])) cohortValue = 'open'
def selectedPeriod = (raw.period ?: 'all').toString()
if (!(selectedPeriod in ['today','week','month','year','custom','all'])) selectedPeriod = 'all'
def errorText = ''
LocalDate fromDay = null
LocalDate throughDay = null
try {
    // The dashboard's "All Time" links carry no dates.
    if ((raw.dashboardRange == 'Y' && raw.period != 'all') || selectedPeriod == 'custom') {
        if (!raw.startDate || !raw.endDate) throw new IllegalArgumentException()
        fromDay = LocalDate.parse(raw.startDate.toString())
        throughDay = LocalDate.parse(raw.endDate.toString())
        if (throughDay < fromDay) throw new IllegalArgumentException()
    } else {
        fromDay = [today:today,week:today.minusDays(today.dayOfWeek.value - 1),month:today.withDayOfMonth(1),year:today.withDayOfYear(1)][selectedPeriod]
        throughDay = fromDay ? today : null
        // Explicit dashboard cohorts retain their through-today contract.
        if ((!raw.cohort || raw.dashboardRange == 'N') && raw.dashboardRange != 'Y') {
            if (selectedPeriod == 'week') throughDay = fromDay.plusWeeks(1).minusDays(1)
            if (selectedPeriod == 'month') throughDay = fromDay.plusMonths(1).minusDays(1)
            if (selectedPeriod == 'year') throughDay = fromDay.plusYears(1).minusDays(1)
        }
    }
} catch (Exception ignored) {
    errorText = 'Choose a valid start and end date in YYYY-MM-DD order.'
    fromDay = today.plusDays(1); throughDay = today
}
def rangeStart = fromDay ? Timestamp.from(fromDay.atStartOfDay(zone).toInstant()) : null
def rangeEnd = throughDay ? Timestamp.from(throughDay.plusDays(1).atStartOfDay(zone).toInstant()) : null
context.period = selectedPeriod
context.cohort = cohortValue
context.periodStart = rangeStart
context.periodEnd = rangeEnd
context.dateRangeLabel = fromDay ? [fromDay,throughDay].unique().collect { ec.l10n.format(Timestamp.from(it.atStartOfDay(zone).toInstant()),'dd MMM yyyy') }.join(' – ') : 'All dates'
context.periodLabel = [today:'Today',week:'This week',month:'This month',year:'This year',custom:'Selected dates',all:'All time'][selectedPeriod]
def mode = (raw.viewMode ?: context.viewMode) == 'list' ? 'list' : 'board'
def search = (raw.searchText ?: context.searchText ?: '').toString().trim().take(100)
def owner = (raw.ownerId ?: context.ownerId ?: '').toString().trim()
def fields = '''salesOpportunityId opportunityName accountPartyId accountName estimatedAmount currencyUomId estimatedProbability
    estimatedCloseDate opportunityStageId pipelineId assignedToUserId expectedRevenue wonDate leadSourceId campaignId
    lostDate lostReason leadId stageName stageSequence'''.tokenize()
def selectedPipeline = context.pipelineId ?: ''
def nativeFilters = [:]
fields.each { field -> ['', '_op','_not','_ic','_from','_thru','_period','_poffset','_pdate'].each { suffix ->
    def key = field + suffix
    if (field != 'pipelineId' && raw.containsKey(key)) nativeFilters[key] = raw[key]
} }
if (raw.orderByField) nativeFilters.orderByField = raw.orderByField
// Native stage finder may post either a stable ID or an existing description bookmark.
if (nativeFilters.stageName && stages.any { it.opportunityStageId == nativeFilters.stageName }) {
    nativeFilters.opportunityStageId = nativeFilters.stageName
    nativeFilters.remove('stageName')
}
def cf = ec.entity.conditionFactory
def query = { String selectedCohort = cohortValue, boolean applyRange = true ->
    def q = ec.entity.find('zenith.erp.crm.OpportunityListView')
        .searchFormMap(nativeFilters,null,'organizationPartyId','stageSequence,-estimatedAmount',false)
        .condition('organizationPartyId',orgId)
    if (selectedPipeline == 'DefaultPipeline') q.condition(cf.makeCondition([
        cf.makeCondition('pipelineId',EntityCondition.EQUALS,'DefaultPipeline'),
        cf.makeCondition('pipelineId',EntityCondition.EQUALS,null)],EntityCondition.OR))
    else if (selectedPipeline) q.condition('pipelineId',selectedPipeline)
    if (selectedCohort in ['open','potential']) q.condition(cf.makeCondition([
        cf.makeCondition('opportunityStageId',EntityCondition.NOT_IN,['SoClosedWon','SoClosedLost']),
        cf.makeCondition('opportunityStageId',EntityCondition.EQUALS,null)],EntityCondition.OR))
    if (selectedCohort == 'won') q.condition('opportunityStageId','SoClosedWon')
    if (selectedCohort == 'lost') q.condition('opportunityStageId','SoClosedLost')
    if (selectedCohort == 'potential') q.condition('estimatedProbability','greater-equals',0.70G)
    if (raw.unstaged == 'Y') q.condition('opportunityStageId',EntityCondition.EQUALS,null)
    def dateField = selectedCohort == 'recent' ? 'dealUpdatedDate' : selectedCohort == 'won' ? 'wonDate' : (selectedCohort == 'lost' ? 'lostDate' : 'estimatedCloseDate')
    if (applyRange && rangeStart) q.condition(dateField,'greater-equals',rangeStart)
    if (applyRange && rangeEnd) q.condition(dateField,'less',rangeEnd)
    if (owner) q.condition('assignedToUserId',owner)
    if (search) search.tokenize().each { token ->
        q.condition(cf.makeCondition(['opportunityName','accountName','salesOpportunityId'].collect {
            cf.makeCondition(it,EntityCondition.LIKE,'%' + token + '%').ignoreCase()
        },EntityCondition.OR))
    }
    q
}
def allRows = query().list()
def total = allRows.size()
int pageSize = 20
int pageIndex = 0
try { pageSize = Math.max(1,Math.min(100,Integer.parseInt((raw.pageSize ?: context.pageSize ?: '20').toString()))) } catch (Exception ignored) { }
try { pageIndex = Math.max(0,Integer.parseInt((raw.pageIndex ?: context.pageIndex ?: '0').toString())) } catch (Exception ignored) { }
int pageCount = Math.max(1,(int)Math.ceil(total / (double)pageSize))
pageIndex = Math.min(pageIndex,pageCount-1)
// The board and styled list intentionally display the same page of records. Export reruns lift pagination.
def listQuery = query()
if (context.pageNoLimit != true) listQuery.offset(pageIndex * pageSize).limit(pageSize)
oppList = listQuery.list()
context.oppListCount = total
context.oppListPageIndex = pageIndex
context.oppListPageSize = pageSize
context.oppListPageMaxIndex = pageCount-1
context.oppListPageRangeLow = total ? pageIndex * pageSize + 1 : 0
context.oppListPageRangeHigh = Math.min(total,(pageIndex+1)*pageSize)

def uri = ec.web?.request?.requestURI ?: '/apps/Crm/Pipeline'
def isQuasar = sri.renderMode == 'qvt' || uri.startsWith('/qapps/')
def base = uri.replaceFirst(/\.(qvt|html|csv|xlsx)$/, '').replaceFirst(/\/exportList$/, '')
if (!base.endsWith('/Pipeline')) base = base.substring(0,base.lastIndexOf('/')+1) + 'Pipeline'
base = base.replaceFirst(/^\/(qapps|apps)\//, isQuasar ? '/qapps/' : '/apps/')
def filters = new LinkedHashMap(crmExportFilters ?: [:])
filters.putAll(nativeFilters)
if (raw.unstaged == 'Y') filters.unstaged = 'Y'
filters.putAll([pipelineId:selectedPipeline,period:selectedPeriod,cohort:cohortValue,ownerId:owner,searchText:search,viewMode:mode,pageSize:pageSize])
filters.dashboardRange = raw.dashboardRange ?: (!raw.cohort ? 'N' : null)
if (raw.startDate) filters.startDate = raw.startDate
if (raw.endDate) filters.endDate = raw.endDate
filters.remove('pageIndex')
context.crmExportFilters = filters
def directUrl = { Map params, String path = base ->
    def qs = params.findAll { k,v -> v != null && v.toString() != '' }.collect { k,v ->
        URLEncoder.encode(k.toString(),'UTF-8') + '=' + URLEncoder.encode(v.toString(),'UTF-8')
    }.join('&')
    path + (qs ? '?' + qs : '')
}
def url = { Map changes = [:], String path = base, boolean inherit = true ->
    def params = inherit ? new LinkedHashMap(filters) : [:]
    params.putAll(changes)
    directUrl(params,path)
}
def ownerIds = ec.entity.find('mantle.sales.opportunity.SalesOpportunity').condition('organizationPartyId',orgId)
    .condition('assignedToUserId','not-equals',null).selectField('assignedToUserId').distinct(true).list().collect { it.assignedToUserId }
def ownerAccounts = ownerIds ? ec.entity.find('moqui.security.UserAccount').condition('userId','in',ownerIds)
    .selectFields(['userId','userFullName','username']).disableAuthz().list() : []
def ownerNames = ownerAccounts.collectEntries { [(it.userId):it.userFullName ?: it.username ?: it.userId] }
def ownerChoices = ownerAccounts.collect { [id:it.userId,label:ownerNames[it.userId]] }.sort { it.label.toString().toLowerCase(Locale.ROOT) }
def ids = oppList.collect { it.salesOpportunityId }
def activities = ids ? ec.entity.find('zenith.erp.crm.CrmActivity').condition('organizationPartyId',orgId)
    .condition('salesOpportunityId','in',ids).condition('statusId','Scheduled').condition('dueDate','not-equals',null).orderBy('dueDate,activityId').list() : []
def nextById = [:]
activities.each { if (!nextById.containsKey(it.salesOpportunityId)) nextById[it.salesOpportunityId] = it }
def rows = oppList.collect { deal ->
    def next = nextById[deal.salesOpportunityId]
    deal.getMap() + [ownerName:ownerNames[deal.assignedToUserId] ?: 'Unassigned',
        nextActivity:next ? [subject:next.subject,dueLabel:ec.l10n.format(next.dueDate,'dd MMM yyyy'),overdue:next.dueDate < ec.user.nowTimestamp] : null,
        amountLabel:(deal.currencyUomId ?: 'Unspecified currency') + ' ' + ec.l10n.format(deal.estimatedAmount ?: 0G,'#,##0.00'),
        probabilityLabel:ec.l10n.format((deal.estimatedProbability ?: 0G)*100,'0') + '%',
        closeLabel:deal.estimatedCloseDate ? ec.l10n.format(deal.estimatedCloseDate,'dd MMM yyyy') : 'No close date',
        stageLabel:stageLabels[deal.opportunityStageId] ?: 'No stage assigned',
        url:directUrl([salesOpportunityId:deal.salesOpportunityId],base.replaceFirst(/Pipeline$/,'EditOpportunity'))]
}
def sumCurrency = { deals, amount ->
    if (!deals) return '0'
    deals.groupBy { it.currencyUomId ?: 'Unspecified currency' }.sort().collect { currency, group ->
        currency + ' ' + ec.l10n.format(group.sum(amount),'#,##0.00')
    }.join(' · ')
}
def amount = { it.estimatedAmount ?: 0G }
// KPIs share the native/owner/search filters. Each forecast uses its own date, independently of the displayed outcome cohort.
def metricRows = query('all',false).list()
def inRange = { date -> (!rangeStart || (date != null && date >= rangeStart)) && (!rangeEnd || (date != null && date < rangeEnd)) }
def openRows = metricRows.findAll { !(it.opportunityStageId in ['SoClosedWon','SoClosedLost']) && inRange(it.estimatedCloseDate) }
def wonRows = metricRows.findAll { it.opportunityStageId == 'SoClosedWon' && inRange(it.wonDate) }
def closingRows = openRows.findAll { it.estimatedCloseDate != null }
openCount = openRows.size()
openValue = sumCurrency(openRows,amount)
weightedValue = sumCurrency(openRows) { (it.estimatedAmount ?: 0G)*(it.estimatedProbability ?: 0G) }
closingValue = sumCurrency(closingRows,amount)
wonValue = sumCurrency(wonRows,amount)
context.closingRows = closingRows
context.wonRows = wonRows
def grouped = rows.groupBy { it.opportunityStageId }
// Cards are one page of records; column counts and totals cover every matching deal.
def allGrouped = allRows.groupBy { it.opportunityStageId }
boardStages = stages.findAll { stage ->
    def isClosed = stage.opportunityStageId in ['SoClosedWon','SoClosedLost']
    (cohortValue in ['open','potential'] ? !isClosed : (cohortValue == 'won' ? stage.opportunityStageId == 'SoClosedWon' : (cohortValue == 'lost' ? stage.opportunityStageId == 'SoClosedLost' : true))) &&
        (stage.isActive == 'Y' || allGrouped[stage.opportunityStageId])
}.collect { stage ->
    def deals = grouped[stage.opportunityStageId] ?: []
    def stageDeals = allGrouped[stage.opportunityStageId] ?: []
    [id:stage.opportunityStageId,name:stage.description,active:stage.isActive == 'Y' && !(stage.opportunityStageId in ['SoClosedWon','SoClosedLost']),
        deals:deals,count:stageDeals.size(),value:sumCurrency(stageDeals,amount)]
}
if (allGrouped[null]) boardStages << [id:null,name:'No stage assigned',active:false,deals:grouped[null] ?: [],count:allGrouped[null].size(),value:sumCurrency(allGrouped[null],amount)]
boardRows = oppList
context.nextActivityByOpportunity = nextById.collectEntries { k,v -> [(k):v.dueDate] }

def access = ec.service.sync().name('zenith.crm.PipelineWorkspaceServices.get#WriteAccess').call()
def handoffLeads = (access.allowed && access.mayReadLeads) ? ec.entity.find('zenith.erp.crm.Lead').condition('organizationPartyId',orgId)
    .condition('statusId','LeadQualified').orderBy('companyName,firstName,leadId').list().collect { l -> [id:l.leadId,label:([l.firstName,l.lastName].findAll { it }.join(' ') + (l.companyName ? ' · '+l.companyName : '') + ' · Qualified')] } : []
def selectedLead = null
def conversionOptions = []
def creation = [:]
def sourceId = (raw.sourceLeadId ?: context.sourceLeadId)?.toString()
if (sourceId && access.allowed && access.mayReadLeads) {
    def lead = ec.entity.find('zenith.erp.crm.Lead').condition('leadId',sourceId).one()
    if (lead && lead.organizationPartyId == orgId && lead.statusId == 'LeadQualified') {
        def leadOwner = lead.assignedToUserId ? ec.entity.find('moqui.security.UserAccount').condition('userId',lead.assignedToUserId).selectFields(['userId','userFullName','username']).disableAuthz().one() : null
        selectedLead = lead.getMap() + [name:[lead.firstName,lead.lastName].findAll { it }.join(' '),business:lead.companyName ?: '',
            converted:lead.statusId == 'LeadConverted',ownerName:leadOwner?.userFullName ?: leadOwner?.username ?: 'Unassigned',contactName:lead.companyName ?: [lead.firstName,lead.lastName].findAll { it }.join(' ')]
        creation = [opportunityName:selectedLead.contactName + ' - Opportunity',accountPartyId:lead.convertedPartyId,
            estimatedAmount:lead.estimatedAmount,estimatedCloseDate:lead.estimatedCloseDate,assignedToUserId:lead.assignedToUserId]
        if (lead.statusId == 'LeadQualified') {
            def review = ec.service.sync().name('zenith.crm.CrmServices.get#LeadCustomerMatches').parameters([leadId:sourceId]).call()
            conversionOptions = review.matches ?: []
            if (conversionOptions && (ec.user.isInGroup('ADMIN') || ec.user.isInGroup('ZENITH_ADMIN')))
                conversionOptions = conversionOptions + [[partyId:'_CREATE_NEW_',label:'Reviewed matches · create a separate customer']]
        }
    } else errorText = 'Select a qualified lead in your organization. For an existing customer, use New deal.'
}
creation.pipelineId = selectedPipeline ?: 'DefaultPipeline'
def creationStages = pipeCtx.openStages.findAll { it.pipelineId == creation.pipelineId }
def firstStage = creationStages ? creationStages[0] : null
creation.opportunityStageId = firstStage?.opportunityStageId
creation.estimatedProbability = firstStage?.probability ?: 0G
creation.probabilityPercent = creation.estimatedProbability * 100G
creation.creationMode = (raw.creationMode ?: context.creationMode) == 'lead' ? 'lead' : 'direct'
creation.sourceLeadId = selectedLead?.leadId
// Owner assignment remains the established manager-only operation.
def assignment = (access.allowed && ['ADMIN','ZENITH_ADMIN','ZENITH_SALES_MGR'].any { ec.user.isInGroup(it) }) ?
    ec.service.sync().name('zenith.crm.CrmServices.get#AssignmentCandidates').parameters([recordType:'Opportunity']).call() : [:]
def savedViews = (savedFilters ?: []).collect { saved ->
    def values = [:]
    try { values = new JsonSlurper().parseText(saved.filterJson) as Map } catch (Exception ignored) { }
    [filterId:saved.filterId,name:saved.filterName,url:directUrl(values+[pageIndex:0])]
}
pws = [filters:[pipelineId:selectedPipeline,period:selectedPeriod,cohort:cohortValue,ownerId:owner,searchText:search,opportunityStageId:nativeFilters.opportunityStageId ?: '',viewMode:mode],
    filterParams:filters,returnState:JsonOutput.toJson(filters+[pageIndex:pageIndex]),
    metrics:[openValue:openValue,openCount:openCount,weightedValue:weightedValue,closingValue:closingValue,closingCount:closingRows.size(),wonValue:wonValue,wonCount:wonRows.size()],
    rows:rows,boards:boardStages,pagination:[pageIndex:pageIndex,pageSize:pageSize,total:total,pageCount:pageCount,
        previousUrl:pageIndex>0 ? url([pageIndex:pageIndex-1]) : null,nextUrl:pageIndex+1<pageCount ? url([pageIndex:pageIndex+1]) : null],
    options:[pipelines:pipeCtx.pipelines,creationStages:creationStages,owners:ownerChoices,stages:stages,qualifiedLeads:handoffLeads,handoffLeads:handoffLeads,assignmentCandidates:assignment.candidates ?: []],
    selectedLead:selectedLead,conversionOptions:conversionOptions,creation:creation,creationMode:creation.creationMode,newOpportunity:raw.newOpportunity == 'Y' || raw._openDialog == 'NewOppDialog',
    savedViews:savedViews,canWrite:access.allowed == true,mayReadLeads:access.mayReadLeads == true,error:errorText,
    urls:[base:base,board:url([viewMode:'board',pageIndex:pageIndex]),list:url([viewMode:'list',pageIndex:pageIndex]),
        newDirect:url([newOpportunity:'Y',creationMode:'direct']),newFromLead:url([newOpportunity:'Y',creationMode:'lead']),
        closeCreate:url([pageIndex:pageIndex]),reset:base,exportCsv:url([format:'csv',dataset:'oppList'],base+'/exportList'),exportXlsx:url([format:'xlsx',dataset:'oppList'],base+'/exportList')]]
