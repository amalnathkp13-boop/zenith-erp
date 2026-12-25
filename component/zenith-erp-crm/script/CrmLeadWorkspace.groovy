import groovy.json.JsonSlurper
import java.net.URLEncoder
import java.sql.Timestamp
import java.time.LocalDate
import org.moqui.entity.EntityCondition

ec.web?.response?.setHeader('Cache-Control','private, no-store')
// Run after the legacy actions: the native advanced form and exports share this exact query.
def raw = ec.web?.requestParameters ?: [:]
def orgId = crmOrganization.activeOrgId ?: '__NO_ORGANIZATION__'
def zone = ec.user.timeZone.toZoneId()
def today = ec.user.nowTimestamp.toInstant().atZone(zone).toLocalDate()
def endToday = Timestamp.from(today.plusDays(1).atStartOfDay(zone).toInstant())
def requestedPeriod = (raw.period ?: context.period ?: 'all').toString()
def selectedPeriod = requestedPeriod in ['today','week','month','year','custom','all'] ? requestedPeriod : 'all'
def cohortValue = (raw.cohort ?: context.cohort) in ['created','qualified'] ? (raw.cohort ?: context.cohort) : null
def errorText = ''
LocalDate fromDay = null
LocalDate throughDay = null
try {
    // The dashboard's "All Time" links carry no dates.
    if ((raw.dashboardRange == 'Y' && raw.period != 'all') || selectedPeriod == 'custom') {
        if (!raw.startDate || !raw.endDate) throw new IllegalArgumentException('Choose both start and end dates.')
        fromDay = LocalDate.parse(raw.startDate.toString())
        throughDay = LocalDate.parse(raw.endDate.toString())
        if (throughDay < fromDay) throw new IllegalArgumentException('End date must follow the start date.')
    } else {
        fromDay = [today:today,week:today.minusDays(today.dayOfWeek.value - 1),month:today.withDayOfMonth(1),year:today.withDayOfYear(1)][selectedPeriod]
        throughDay = fromDay ? today : null
        if (!cohortValue && selectedPeriod == 'week') throughDay = fromDay.plusDays(6)
        if (!cohortValue && selectedPeriod == 'month') throughDay = fromDay.plusMonths(1).minusDays(1)
        if (!cohortValue && selectedPeriod == 'year') throughDay = fromDay.plusYears(1).minusDays(1)
    }
} catch (Exception ignored) {
    // Invalid explicit ranges must never silently broaden a dashboard or export cohort.
    errorText = 'Choose a valid start and end date in YYYY-MM-DD order.'
    fromDay = today.plusDays(1)
    throughDay = today
}
def rangeStart = fromDay ? Timestamp.from(fromDay.atStartOfDay(zone).toInstant()) : null
def rangeEnd = throughDay ? Timestamp.from(throughDay.plusDays(1).atStartOfDay(zone).toInstant()) : null
context.period = selectedPeriod
context.periodStart = rangeStart
context.periodEnd = rangeEnd
context.cohort = cohortValue
context.dateRangeLabel = fromDay ? [fromDay,throughDay].unique().collect { ec.l10n.format(Timestamp.from(it.atStartOfDay(zone).toInstant()),'dd MMM yyyy') }.join(' – ') : 'All dates'
def view = (raw.workspaceView ?: context.workspaceView ?: [mine:'mine',unassigned:'unassigned'][raw.ownership ?: context.ownership] ?: 'all').toString()
if (!(view in ['all','mine','attention','qualified','unassigned'])) view = 'all'
def mode = (raw.viewMode ?: context.viewMode) == 'board' ? 'board' : 'list'
def search = (raw.searchText ?: context.searchText ?: '').toString().trim().take(100)

// Preserve native Moqui field operators, including dates, while rejecting tenant overrides.
def entityFields = '''leadId firstName lastName companyName email phone mobile city regionCode countryGeoId taxRegistrationNumber
    leadSourceId campaignId sourceDetail utmSource utmMedium utmCampaign utmContent utmTerm firstTouchSourceId
    latestTouchSourceId interestCategory score assignedToUserId estimatedAmount estimatedCloseDate statusId createdDate
    sourceName campaignName'''.tokenize() as Set
def suffixes = ['', '_op','_not','_ic','_from','_thru','_period','_poffset','_pdate']
def nativeFilters = [:]
entityFields.each { field -> suffixes.each { suffix ->
    def key = field + suffix
    if (raw.containsKey(key)) nativeFilters[key] = raw[key]
} }
// Native filters submitted in a form transition can be restored by Moqui into context.
['interestCategory','leadSourceId','firstTouchSourceId','latestTouchSourceId','campaignId','statusId','assignedToUserId'].each { field ->
    if (!nativeFilters.containsKey(field) && context[field]) nativeFilters[field] = context[field]
}
if (raw.orderByField) nativeFilters.orderByField = raw.orderByField

def cf = ec.entity.conditionFactory
// A scheduled item without a due date does not provide a dated next action.
def scheduled = ec.entity.find('zenith.erp.crm.CrmActivity').condition('organizationPartyId',orgId)
        .condition('statusId','Scheduled').condition('leadId','not-equals',null)
        .condition('dueDate','not-equals',null).selectFields(['leadId','dueDate']).list()
def scheduledIds = scheduled.collect { it.leadId }.toSet()
def dueIds = scheduled.findAll { it.dueDate != null && it.dueDate < endToday }.collect { it.leadId }.toSet()
def futureOnlyIds = scheduledIds - dueIds
def closedStatuses = ['LeadConverted','LeadLost']

def applyAttention = { query ->
    query.condition('statusId','not-in',closedStatuses)
    if (futureOnlyIds) query.condition('leadId','not-in',futureOnlyIds as List)
    query
}
def query = { ->
    def q = ec.entity.find('zenith.erp.crm.LeadListView')
            .searchFormMap(nativeFilters,null,'organizationPartyId','-createdDate,-leadId',false)
            .condition('organizationPartyId',orgId).useCache(false)
    if (rangeStart) q.condition('createdDate','greater-equals',rangeStart)
    if (rangeEnd) q.condition('createdDate','less',rangeEnd)
    if (cohortValue == 'qualified') q.condition('statusId','in',['LeadQualified','LeadConverted'])
    if (view == 'mine') q.condition('assignedToUserId',ec.user.userId)
    if (view == 'unassigned') q.condition('assignedToUserId',null)
    if (view == 'qualified') q.condition('statusId','LeadQualified')
    if (view == 'attention') applyAttention(q)
    if (search) {
        search.tokenize().each { token ->
            q.condition(cf.makeCondition(['firstName','lastName','companyName','mobile','phone'].collect {
                cf.makeCondition(it,EntityCondition.LIKE,'%' + token + '%').ignoreCase()
            },EntityCondition.OR))
        }
    }
    q
}
int total = 0, attention = 0, qualified = 0
BigDecimal openValue = 0G
// Every card uses the same fresh, unpaginated result after a save.
def metricsCursor = query().selectFields(['leadId','statusId','estimatedAmount']).iterator()
try {
    metricsCursor.each { row ->
        total++
        if (row.statusId == 'LeadQualified') qualified++
        if (row.statusId && !(row.statusId in closedStatuses)) {
            openValue += row.estimatedAmount ?: 0G
            if (!futureOnlyIds.contains(row.leadId)) attention++
        }
    }
} finally { metricsCursor.close() }
int pageSize = 20
try { pageSize = Math.max(1,Math.min(100,Integer.parseInt((raw.pageSize ?: context.pageSize ?: '20').toString()))) } catch (Exception ignored) { }
int pageIndex = 0
try { pageIndex = Math.max(0,Integer.parseInt((raw.pageIndex ?: context.pageIndex ?: '0').toString())) } catch (Exception ignored) { }
int pageCount = Math.max(1,(int)Math.ceil(total / (double)pageSize))
pageIndex = Math.min(pageIndex,pageCount - 1)
def listQuery = query()
if (context.pageNoLimit != true) listQuery.offset(pageIndex * pageSize).limit(pageSize)
leadList = listQuery.list()
context.leadListCount = total
context.leadListPageIndex = pageIndex
context.leadListPageSize = pageSize
context.leadListPageMaxIndex = pageCount - 1
context.leadListPageRangeLow = total ? pageIndex * pageSize + 1 : 0
context.leadListPageRangeHigh = Math.min(total,(pageIndex + 1) * pageSize)

// qvt fragment requests use /apps URLs; render mode identifies the browser's real shell.
def uri = ec.web?.request?.requestURI ?: '/apps/Crm/Leads'
def isQuasar = sri.renderMode == 'qvt' || uri.startsWith('/qapps/')
def base = uri.replaceFirst(/\.(qvt|html|csv|xlsx)$/, '').replaceFirst(/\/exportList$/, '')
if (!base.endsWith('/Leads')) base = base.substring(0,base.lastIndexOf('/') + 1) + 'Leads'
base = base.replaceFirst(/^\/(qapps|apps)\//, isQuasar ? '/qapps/' : '/apps/')
def filters = new LinkedHashMap(crmExportFilters ?: [:])
filters.putAll(nativeFilters)
filters.putAll([period:selectedPeriod,workspaceView:view,viewMode:mode,searchText:search,pageSize:pageSize])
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
def statuses = ec.entity.find('moqui.basic.StatusItem').condition('statusTypeId','CrmLead').orderBy('sequenceNum').list()
def statusNames = statuses.collectEntries { [(it.statusId):it.description] }
def pageIds = leadList.collect { it.leadId }
def pageActivities = pageIds ? ec.entity.find('zenith.erp.crm.CrmActivity').condition('organizationPartyId',orgId)
        .condition('leadId','in',pageIds).condition('statusId','Scheduled').condition('dueDate','not-equals',null).orderBy('dueDate,activityId').list() : []
def nextByLead = [:]
pageActivities.each { if (!nextByLead.containsKey(it.leadId)) nextByLead[it.leadId] = it }
def ownerIds = leadList.collect { it.assignedToUserId }.findAll { it != null }.unique()
def ownerNames = ownerIds ? ec.entity.find('moqui.security.UserAccount').condition('userId','in',ownerIds)
        .selectFields(['userId','userFullName','username']).disableAuthz().list().collectEntries { [(it.userId):it.userFullName ?: it.username] } : [:]
leadOwnerNames = ownerNames

def activityModel = { a ->
    a.getMap() + [dueLabel:a.dueDate ? ec.l10n.format(a.dueDate,'dd MMM yyyy HH:mm') : '',
        dateLabel:ec.l10n.format(a.completedDate ?: a.activityDate,'dd MMM yyyy HH:mm'),overdue:a.dueDate != null && a.dueDate < Timestamp.from(today.atStartOfDay(zone).toInstant())]
}
def rowModel = { l ->
    def next = nextByLead[l.leadId]
    l.getMap() + [name:[l.firstName,l.lastName].findAll { it != null && it != '' }.join(' '),business:l.companyName ?: '',
        statusLabel:statusNames[l.statusId] ?: l.statusId,interest:l.interestCategory ?: '',value:l.estimatedAmount,
        ownerName:ownerNames[l.assignedToUserId] ?: (l.assignedToUserId ? l.assignedToUserId : 'Unassigned'),
        sourceName:sourceNames[l.leadSourceId] ?: l.sourceName ?: '',nextActivity:next ? activityModel(next) : null,
        url:url([selectedLeadId:l.leadId,recordTab:'overview',pageIndex:pageIndex])]
}
def rows = leadList.collect { rowModel(it) }
// Filtering is read access; assignment candidates deliberately remain manager-only.
def visibleOwnerIds = ec.entity.find('zenith.erp.crm.Lead').condition('organizationPartyId',orgId)
    .condition('assignedToUserId','not-equals',null).selectField('assignedToUserId').distinct(true).list()
    .collect { it.assignedToUserId }
def filterOwners = visibleOwnerIds ? ec.entity.find('moqui.security.UserAccount').condition('userId','in',visibleOwnerIds)
    .selectFields(['userId','userFullName','username']).disableAuthz().list().collect { it.getMap() } : []
if (nativeFilters.assignedToUserId && !filterOwners.any { it.userId == nativeFilters.assignedToUserId })
    filterOwners << [userId:nativeFilters.assignedToUserId,userFullName:'Selected owner']
filterOwners.sort { (it.userFullName ?: it.username ?: it.userId).toString().toLowerCase(Locale.ROOT) }
def access = ec.service.sync().name('zenith.crm.LeadWorkspaceServices.get#WriteAccess').call()
def selected = null
def technical = [:]
def activities = []
def selectedStatusChoices = []
def conversionOptions = []
def selectedOwner = null
def selectedId = (raw.selectedLeadId ?: context.selectedLeadId)?.toString()
def canCompleteIds = []
if (selectedId) {
    // A complete-PK lookup ignores additional predicates in Moqui: check tenant after loading.
    def lead = ec.entity.find('zenith.erp.crm.Lead').condition('leadId',selectedId).one()
    if (lead && lead.organizationPartyId == orgId) {
        def map = lead.getMap()
        selected = map + [name:[lead.firstName,lead.lastName].findAll { it != null && it != '' }.join(' '),
            business:lead.companyName ?: '',statusLabel:statusNames[lead.statusId] ?: lead.statusId,
            sourceName:sourceNames[lead.leadSourceId] ?: '',editUrl:base.replaceFirst(/Leads$/, 'EditLead') + '?leadId=' + URLEncoder.encode(selectedId,'UTF-8')]
        def ownedTechnical = ec.entity.find('zenith.erp.crm.LeadTechnicalNeeds').condition('leadId',selectedId).one()
        if (ownedTechnical?.organizationPartyId == orgId) technical = ownedTechnical.getMap()
        technical.leadId = selectedId
        def rawActivities = ec.entity.find('zenith.erp.crm.CrmActivity').condition('organizationPartyId',orgId)
                .condition('leadId',selectedId).orderBy('-activityDate,-activityId').list()
        boolean manager = ['ADMIN','ZENITH_ADMIN','ZENITH_SALES_MGR'].any { ec.user.isInGroup(it) }
        activities = rawActivities.collect { a ->
            boolean canComplete = access.allowed == true && a.statusId == 'Scheduled' && (manager || a.assignedToUserId == ec.user.userId)
            if (canComplete) canCompleteIds.add(a.activityId)
            activityModel(a) + [canComplete:canComplete]
        }
        def next = rawActivities.findAll { it.statusId == 'Scheduled' && it.dueDate != null }.sort { it.dueDate }
        selected.nextActivity = next ? activityModel(next[0]) : null
        selectedOwner = lead.assignedToUserId ? ec.entity.find('moqui.security.UserAccount').condition('userId',lead.assignedToUserId)
                .selectFields(['userId','userFullName','username']).disableAuthz().one()?.getMap() : null
        selected.ownerName = selectedOwner?.userFullName ?: selectedOwner?.username ?: 'Unassigned'
        def transitions = ec.entity.find('moqui.basic.StatusFlowTransition').condition('statusFlowId','Default').condition('statusId',lead.statusId).list()
        def mayMove = lead.statusId != 'LeadLost' || ec.user.isInGroup('ADMIN') || ec.user.isInGroup('ZENITH_ADMIN')
        def ids = [lead.statusId] + (mayMove ? transitions.collect { it.toStatusId }.findAll { it != 'LeadConverted' } : [])
        selectedStatusChoices = statuses.findAll { ids.contains(it.statusId) }
        if (access.allowed && lead.statusId == 'LeadQualified') {
            def review = ec.service.sync().name('zenith.crm.CrmServices.get#LeadCustomerMatches').parameters([leadId:selectedId]).call()
            conversionOptions = review.matches ?: []
            if (conversionOptions && (ec.user.isInGroup('ADMIN') || ec.user.isInGroup('ZENITH_ADMIN')))
                conversionOptions = conversionOptions + [[partyId:'_CREATE_NEW_',label:'Reviewed matches · create a separate customer']]
        }
    } else errorText = 'Lead not found for your organization.'
}
def savedViews = (savedFilters ?: []).collect { saved ->
    def values = [:]
    try { values = new JsonSlurper().parseText(saved.filterJson) as Map } catch (Exception ignored) { }
    [filterId:saved.filterId,name:saved.filterName,url:directUrl(values + [pageIndex:0])]
}
def currencySetting = ec.entity.find('zenith.erp.base.CompanySettings').condition('organizationPartyId',orgId)
        .condition('settingKey','CURRENCY_UOM_ID').one()
def currencyId = currencySetting?.settingValue
ws = [currencyUomId:currencyId,currencyLabel:currencyId ?: 'Currency not recorded',metrics:[total:total,attention:attention,qualified:qualified,openValue:openValue], rows:rows,
    boards:statuses.collect { st -> [statusId:st.statusId,label:st.description,rows:rows.findAll { it.statusId == st.statusId }] },
    pagination:[pageIndex:pageIndex,pageSize:pageSize,total:total,pageCount:pageCount,
        previousUrl:pageIndex > 0 ? url([pageIndex:pageIndex-1,pageSize:pageSize]) : null,
        nextUrl:pageIndex + 1 < pageCount ? url([pageIndex:pageIndex+1,pageSize:pageSize]) : null],
    filters:[workspaceView:view,searchText:search,statusId:nativeFilters.statusId ?: '',leadSourceId:nativeFilters.leadSourceId ?: '',
        interestCategory:nativeFilters.interestCategory ?: '',assignedToUserId:nativeFilters.assignedToUserId ?: '',viewMode:mode],
    urls:[base:base,newLead:url([_openDialog:'NewLeadDialog']),importCsv:base.replaceFirst(/Leads$/, 'ImportLeads'),
        closeDrawer:url([selectedLeadId:null,recordTab:null,pageIndex:pageIndex]),
        exportCsv:url([format:'csv',dataset:'leadList'],base+'/exportList'),exportXlsx:url([format:'xlsx',dataset:'leadList'],base+'/exportList')],
    filterParams:filters,returnState:groovy.json.JsonOutput.toJson(filters + [pageIndex:pageIndex,pageSize:pageSize]),savedViews:savedViews,options:[statuses:statuses,sources:leadSources ?: [],owners:filterOwners],
    selected:selected,technical:technical,activities:activities,selectedStatusChoices:selectedStatusChoices,
    conversionOptions:conversionOptions,selectedOwner:selectedOwner,canWrite:access.allowed == true,
    canCompleteIds:canCompleteIds,recordTab:(raw.recordTab ?: context.recordTab) in ['overview','technical','activity'] ? (raw.recordTab ?: context.recordTab) : 'overview',
    error:errorText,attentionHelp:'Open leads with a scheduled activity due today or overdue, or no scheduled next activity.']
