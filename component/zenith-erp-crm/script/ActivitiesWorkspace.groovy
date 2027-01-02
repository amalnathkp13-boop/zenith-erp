import org.moqui.entity.EntityCondition as EC
import java.net.URLEncoder
// One scoped query drives visible rows, native exports, pagination and counts.
def org = crmOrganization.activeOrgId ?: '__NO_ORGANIZATION__'
def now = ec.user.nowTimestamp
searchText = (context.searchText ?: '').toString().trim().take(120)
activityStatus = context.activityStatus in ['Scheduled','Overdue','Completed','Cancelled'] ? context.activityStatus : ''
activityLayout = context.activityLayout == 'agenda' || view == 'agenda' ? 'agenda' : 'timeline'
def common = {
    def q = ec.entity.find('zenith.erp.crm.CrmActivity').condition('organizationPartyId',org)
        .searchFormMap(ec.web.requestParameters,null,'organizationPartyId','-activityDate,-activityId',false)
    if(periodStart) q.condition('activityDate',EC.GREATER_THAN_EQUAL_TO,periodStart)
    if(periodEnd) q.condition('activityDate',EC.LESS_THAN,periodEnd)
    if(dueStart) q.condition('dueDate',EC.GREATER_THAN_EQUAL_TO,dueStart)
    if(dueEnd) q.condition('dueDate',EC.LESS_THAN,dueEnd)
    if(activityLayout == 'agenda') q.condition('statusId','Scheduled')
    if(statusFilter) q.condition('statusId',statusFilter)
    if(completedCondition) q.condition(completedCondition)
    if(activityTypeFilter) q.condition('activityType',activityTypeFilter)
    if(ownerFilter) q.condition('assignedToUserId',ownerFilter)
    searchText.tokenize().each { word ->
        q.condition(ec.entity.conditionFactory.makeCondition(['subject','description','outcome'].collect { field ->
            ec.entity.conditionFactory.makeCondition(field,EC.LIKE,'%' + word.replace('%','\\%').replace('_','\\_') + '%').ignoreCase()
        },EC.OR))
    }
    q
}
def state = { q, kind ->
    if(kind in ['Scheduled','Overdue']) {
        q.condition('statusId','Scheduled')
        if(kind == 'Overdue') q.condition('dueDate',EC.LESS_THAN,now)
        else q.condition(ec.entity.conditionFactory.makeCondition([
            ec.entity.conditionFactory.makeCondition('dueDate',EC.GREATER_THAN_EQUAL_TO,now),
            ec.entity.conditionFactory.makeCondition('dueDate',EC.EQUALS,null)],EC.OR))
    } else if(kind == 'Completed') q.condition(ec.entity.conditionFactory.makeCondition([
        ec.entity.conditionFactory.makeCondition('statusId',EC.EQUALS,'Completed'),
        ec.entity.conditionFactory.makeCondition([ec.entity.conditionFactory.makeCondition([statusId:null,dueDate:null]),
            ec.entity.conditionFactory.makeCondition('activityDate',EC.NOT_EQUAL,null)],EC.AND)],EC.OR))
    else if(kind) q.condition('statusId',kind)
    q
}
awCounts = [all:common().count(),scheduled:state(common(),'Scheduled').count(),overdue:state(common(),'Overdue').count(),completed:state(common(),'Completed').count()]
def selectedQuery = { state(common(),activityStatus) }
def total = selectedQuery().count()
def index = context.pageIndex?.toString()?.isInteger() ? Math.max(0,context.pageIndex.toString().toInteger()) : 0
index = Math.min(index,Math.max(0,((total+24)/25).intValue()-1))
def q = selectedQuery().orderBy(activityLayout == 'agenda' ? 'dueDate,activityId' : '-activityDate,-activityId')
if(context.pageNoLimit != true) q.offset(index*25).limit(25)
activityList = q.list()
activityListCount=total; activityListPageIndex=index; activityListPageSize=25
activityListPageMaxIndex=Math.max(0,((total+24)/25).intValue()-1)
activityListPageRangeLow=total ? index*25+1 : 0; activityListPageRangeHigh=Math.min(total,(index+1)*25)
agendaDays = view == 'agenda' ? activityList.findAll { it.dueDate }.groupBy { ec.l10n.format(it.dueDate,'dd MMM yyyy') }.collect { day,rows -> [day:day,rows:rows] } : []
def uri=ec.web.request.requestURI
// The Quasar app loads this screen from an /apps URL, so the render mode decides.
awBase=(context.sri?.renderMode=='qvt' || uri.startsWith('/qapps/') ? '/qapps' : '/apps')+'/zenith/Crm/Activities'
awRoot=awBase.replaceFirst(/Activities$/, '')
def allowed=['period','view','activityLayout','dashboardDue','dashboardRange','startDate','endDate','asOf','searchText','activityStatus','activityType','assignedToUserId','subject','outcome','activityDate_from','activityDate_thru','dueDate_from','dueDate_thru']
awFilters=[:]; allowed.each { if(context[it]) awFilters[it]=context[it].toString() }
// Materialize actual entries; the runtime FreeMarker BeansWrapper exposes Map methods as keys.
awHiddenFilters=awFilters.findAll {k,v -> !(k in ['period','activityType','activityStatus','assignedToUserId','searchText'])}.collect {k,v -> [name:k,value:v,dates:k in ['dashboardDue','dashboardRange','startDate','endDate','asOf']]}
// Dates the list covers: the dashboard's range, this month or everything (a saved view such as Overdue ignores the month).
awRange=context.dashboardDue=='Y' && view in ['overdue','upcoming'] && period!='all' ? dateRangeLabel : ''
awScope=awRange ?: (periodStart ? 'This month' : 'All time')
awNarrowed=awFilters.any {k,v -> !(k in ['period','activityLayout']) && !(k=='view' && v in ['all','agenda'])}
crmExportFilters.putAll(awFilters)
def href={ Map changes -> awBase+'?'+(awFilters+[pageIndex:index]+changes).findAll {k,v -> v!=null && v.toString()}.collect {k,v -> URLEncoder.encode(k.toString(),'UTF-8')+'='+URLEncoder.encode(v.toString(),'UTF-8')}.join('&') }
awClose=href([selectedActivityId:''])
awPrevious=href([pageIndex:index-1]);awNext=href([pageIndex:index+1])
awTimeline=href([view:view=='agenda' ? 'all' : view,activityLayout:'timeline',pageIndex:0]);awAgenda=href([activityLayout:'agenda',pageIndex:0])
def ownerIds=activityList.collect {it.assignedToUserId ?: it.performedByUserId}.findAll().unique()
def names=ownerIds ? ec.entity.find('moqui.security.UserAccount').condition('userId','in',ownerIds).selectFields(['userId','userFullName','username']).disableAuthz().list().collectEntries {[(it.userId):it.userFullName ?: it.username]} : [:]
def describe={ item ->
    def lead=item.leadId ? ec.entity.find('zenith.erp.crm.Lead').condition('leadId',item.leadId).condition('organizationPartyId',org).one() : null
    def opportunity=item.salesOpportunityId ? ec.entity.find('mantle.sales.opportunity.SalesOpportunity').condition('salesOpportunityId',item.salesOpportunityId).condition('organizationPartyId',org).one() : null
    [item:item,owner:names[item.assignedToUserId ?: item.performedByUserId] ?: 'Unassigned',
     related:lead ? (lead.companyName ?: [lead.firstName,lead.lastName].findAll().join(' ')) : (opportunity?.opportunityName ?: (item.contactPartyId ? 'Contact '+item.contactPartyId : 'No linked record')),
     date:ec.l10n.format(item.statusId=='Scheduled' ? item.dueDate ?: item.activityDate : item.activityDate,'dd MMM yyyy · HH:mm'),
     state:item.statusId=='Scheduled' ? (item.dueDate && item.dueDate<now ? 'Overdue' : 'Scheduled') : (item.statusId ?: 'Completed'),
     url:href([selectedActivityId:item.activityId])]
}
awGroups=[planned:[],history:[]]
activityList.each { item -> awGroups[item.statusId=='Scheduled' ? 'planned' : 'history'] << describe(item) }
awSelected=context.selectedActivityId ? ec.entity.find('zenith.erp.crm.CrmActivity').condition('activityId',context.selectedActivityId).condition('organizationPartyId',org).one() : null
if(awSelected?.organizationPartyId!=org) awSelected=null
awMayEdit=modCanWrite && awSelected?.statusId=='Scheduled' && (awSelected.assignedToUserId==ec.user.userId || ['ADMIN','ZENITH_ADMIN','ZENITH_SALES_MGR'].any {ec.user.isInGroup(it)})
awHistory=awSelected ? ec.entity.find('zenith.erp.crm.CrmAuditEvent').condition([organizationPartyId:org,recordType:'Activity',recordId:awSelected.activityId]).orderBy('-eventDate,-auditEventId').list() : []
awError=((ec.web?.savedErrors ?: [])+(ec.web?.savedValidationErrors ?: [])).collect {it instanceof CharSequence ? it.toString() : (it.message ?: it.toString())}.join(' ')
