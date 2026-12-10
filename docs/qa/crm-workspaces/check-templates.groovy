import freemarker.template.Configuration
import freemarker.template.Template
// Parse production templates with the runtime's actual FreeMarker version before HTTP startup.
def cfg=new Configuration(Configuration.VERSION_2_3_31)
['ActivitiesWorkspace.ftl','ActivitiesDetail.ftl','ContactsWorkspace.ftl','ContactsCsv.ftl','CampaignWorkspace.ftl'].each {name ->
 def path=new File('runtime/component/zenith-erp-crm/template/crm/'+name)
 new Template(name,path.getText('UTF-8'),cfg)
 println 'PASS parsed CRM template '+name
}

// Legacy activities may not have a priority. Render the complete production
// workspace so the optional label cannot abort the rest of the queue.
def followUps=new Template('FollowUps',new File('runtime/component/zenith-erp-crm/template/crm/FollowUps.html.ftl').getText('UTF-8'),cfg)
def counts=['due','today','overdue','upcoming','all','completed'].collectEntries {[(it):1]}
def links=counts.keySet().collectEntries {[(it):'/apps/zenith/Crm/FollowUps']}
[[:],[priority:null],[priority:'High']].each { priority ->
 def item=[activityId:'QA_LEGACY_PRIORITY',subject:'Legacy follow-up',activityType:'Call',dueDate:new Date()]+priority
 def data=[drawer:'detail',modCanWrite:false,queue:'due',followUpLinks:[close:links.due,schedule:links.due],
  followUpCounts:counts,followUpQueueLinks:links,followUpCount:1,ownership:'all',ownerId:'',searchText:'',
  followUpOwnerOptions:[],followUpTimezone:'UTC',followUps:[item],followUpGroups:[[title:'Today',rows:[[item:item,tone:'today',url:links.due]]]],
  followUpPage:0,followUpLastPage:0,ec:[l10n:new FollowUpQaFormatter()]]
 def writer=new StringWriter();followUps.process(data,writer)
 def html=writer.toString()
 assert html.contains('Legacy follow-up') && html.contains(priority.priority=='High' ? 'High priority' : 'Normal priority')
 assert html.contains('zfu-high') == (priority.priority=='High')
}
println 'PASS complete follow-up workspace renders missing, null and High priorities'

class FollowUpQaFormatter {
 String format(Object value,String pattern) { '01 Jan · 10:00' }
}
