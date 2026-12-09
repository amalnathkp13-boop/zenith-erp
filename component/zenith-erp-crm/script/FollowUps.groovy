import org.moqui.entity.EntityCondition as EC
import java.sql.Timestamp

drawer = context.drawer == 'schedule' ? 'schedule' : 'detail'
queue = context.queue in ['due','today','overdue','upcoming','all','completed'] ? context.queue : 'due'
ownership = context.ownership == 'mine' ? 'mine' : 'all'
searchText = (context.searchText ?: '').toString().trim().take(120)
ownerId = (context.ownerId ?: '').toString().take(100)
def org = crmOrganization?.activeOrgId ?: '__NO_ORGANIZATION__'
def now = ec.user.nowTimestamp
def zone = ec.user.timeZone.toZoneId()
def day = now.toInstant().atZone(zone).toLocalDate()
def start = Timestamp.from(day.atStartOfDay(zone).toInstant())
def end = Timestamp.from(day.plusDays(1).atStartOfDay(zone).toInstant())
followUpTimezone = ec.user.timeZone.ID
followUpOwnerOptions = ec.entity.find('zenith.erp.crm.LeadFollowUpView').condition('organizationPartyId',org).condition('dueDate',EC.NOT_EQUAL,null)
        .selectFields(['assignedToUserId','assigneeName','assigneeUsername']).distinct(true).orderBy('assigneeName').list()
def base = {
    def q = ec.entity.find('zenith.erp.crm.LeadFollowUpView').condition('organizationPartyId',org).condition('dueDate',EC.NOT_EQUAL,null)
    if (ownership == 'mine') q.condition('assignedToUserId',ec.user.userId)
    if (ownerId) q.condition('assignedToUserId',ownerId)
    searchText.tokenize().each { word ->
        def terms = ['subject','companyName','leadFirstName','leadLastName','mobile'].collect { field ->
            ec.entity.conditionFactory.makeCondition(field, EC.LIKE, '%' + word.replace('%','\\%').replace('_','\\_') + '%').ignoreCase()
        }
        q.condition(ec.entity.conditionFactory.makeCondition(terms,EC.OR))
    }
    q
}
def filtered = { kind ->
    def q=base().condition('statusId',kind == 'completed' ? 'Completed' : 'Scheduled')
    if(kind != 'completed') q.condition('leadStatusId','in',['LeadNew','LeadContacted','LeadQualified'])
    if(kind == 'today') q.condition('dueDate',EC.GREATER_THAN_EQUAL_TO,start).condition('dueDate',EC.LESS_THAN,end)
    if(kind == 'overdue') q.condition('dueDate',EC.LESS_THAN,now)
    if(kind == 'upcoming') q.condition('dueDate',EC.GREATER_THAN_EQUAL_TO,end)
    if(kind == 'due') q.condition('dueDate',EC.LESS_THAN,end)
    q
}
followUpCounts = [:]
['due','today','overdue','upcoming','all','completed'].each {followUpCounts[it]=filtered(it).count()}
followUpCount=followUpCounts[queue]
followUpPage = context.pageIndex?.toString()?.isInteger() ? Math.max(0,Math.min(100000,context.pageIndex.toString().toInteger())) : 0
followUpLastPage=Math.max(0,((followUpCount+24)/25).intValue()-1)
followUpPage=Math.min(followUpPage,followUpLastPage)
followUps=filtered(queue).orderBy(queue=='completed' ? '-completedDate,activityId' : 'dueDate,activityId').offset(followUpPage*25).limit(25).list()
def root=(context.sri?.renderMode=='qvt' || ec.web?.request?.requestURI?.contains('/qapps/')) ? '/qapps/zenith' : '/apps/zenith'
def url={String route, Map params -> root+route+'?'+params.findAll {k,v -> v != null && v.toString()}.collect {k,v -> k+'='+URLEncoder.encode(v.toString(),'UTF-8')}.join('&')}
def selection=[queue:queue,ownership:ownership,searchText:searchText,ownerId:ownerId]
followUpLinks=[previous:url('/Crm/FollowUps',selection+[pageIndex:followUpPage-1]),next:url('/Crm/FollowUps',selection+[pageIndex:followUpPage+1]),close:url('/Crm/FollowUps',selection+[pageIndex:followUpPage]),schedule:url('/Crm/FollowUps',selection+[drawer:'schedule'])]
followUpQueueLinks=[:]
['due','today','overdue','upcoming','all','completed'].each {followUpQueueLinks[it]=url('/Crm/FollowUps',selection+[queue:it])}
followUpGroups=[:]
followUps.each {item ->
    def group=queue=='completed' ? 'Completed' : (item.dueDate < now ? 'Overdue' : (item.dueDate < end ? 'Today' : ec.l10n.format(item.dueDate,'EEE, dd MMM')))
    if(!followUpGroups[group]) followUpGroups[group]=[]
    followUpGroups[group] << [item:item,url:url('/Crm/FollowUps',selection+[selectedActivityId:item.activityId,pageIndex:followUpPage]),tone:queue=='completed' ? 'completed' : (item.dueDate < now ? 'overdue' : (item.dueDate < end ? 'today' : 'upcoming'))]
}
followUpGroups = followUpGroups.collect { title, entries -> [title:title,rows:entries] }
selectedFollowUp = context.selectedActivityId ? ec.entity.find('zenith.erp.crm.LeadFollowUpView').condition('organizationPartyId',org).condition('activityId',context.selectedActivityId).condition('dueDate',EC.NOT_EQUAL,null).limit(1).list().find() : null
followUpHistory=selectedFollowUp ? ec.entity.find('zenith.erp.crm.CrmAuditEvent').condition([organizationPartyId:org,recordType:'Activity',recordId:selectedFollowUp.activityId]).orderBy('-eventDate,-auditEventId').list() : []
followUpMayEdit = selectedFollowUp?.statusId=='Scheduled' && context.modCanWrite && (selectedFollowUp.assignedToUserId==ec.user.userId || ['ADMIN','ZENITH_ADMIN','ZENITH_SALES_MGR'].any {ec.user.isInGroup(it)})
followUpLeadUrl=selectedFollowUp ? url('/Crm/EditLead',[leadId:selectedFollowUp.leadId]) : ''
followUpError = ((ec.web?.savedErrors ?: [])+(ec.web?.savedValidationErrors ?: [])).collect {it instanceof CharSequence ? it.toString() : (it.message ?: it.toString())}.join(' ')

// New audit due values are instants; older values used the JVM's local Timestamp representation.
// Decode the legacy representation before formatting both through the account locale/timezone.
def auditDue = { value ->
    if (!value) return ''
    try {
        def instant
        try { instant=java.time.Instant.parse(value.toString()) }
        catch(java.time.format.DateTimeParseException ignored) { instant=Timestamp.valueOf(value.toString()).toInstant() }
        return ec.l10n.format(Timestamp.from(instant),'dd MMM yyyy HH:mm')
    } catch(IllegalArgumentException ignored) { return value.toString() }
}
followUpHistory = followUpHistory.collect { event ->
    def isDue = event.action in ['Scheduled','Rescheduled']
    [action:event.action,eventDate:event.eventDate,note:event.note,
     previousText:isDue ? auditDue(event.previousValue) : (event.previousValue ?: ''),
     newText:isDue ? auditDue(event.newValue) : (event.newValue ?: '')]
}
