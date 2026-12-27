// Synthetic, exact-ID cleanup on the pre-HTTP disposable CI database only.
import org.moqui.Moqui
import org.moqui.impl.context.ExecutionContextFactoryImpl
assert System.getProperty('crm.qa.disposable')=='true'
System.setProperty('moqui.runtime',new File('runtime').absolutePath)
System.setProperty('moqui.conf','conf/MoquiDevConf.xml')
def ecf=new ExecutionContextFactoryImpl();Moqui.dynamicInit(ecf)
def ec=ecf.executionContext
def org='QA_ACTIVITIES_WORKSPACE',ids=[],prior,failed
try {
 assert ec.user.loginUser('john.doe',System.getenv('CRM_QA_PASSWORD'))
 ec.artifactExecution.disableAuthz();prior=ec.user.getPreference('ACTIVE_ORGANIZATION')
 ec.service.sync().name('create#mantle.party.Party').parameters([partyId:org,partyTypeEnumId:'PtyOrganization']).call()
 ec.user.setPreference('ACTIVE_ORGANIZATION',org)
 def invoke={verb,values -> ec.message.clearAll();ec.service.sync().name('zenith.crm.ActivityWorkspaceServices.'+verb+'#WorkspaceActivity').parameters(values).call()}
 def reject={verb,values -> def before=ec.entity.find('zenith.erp.crm.CrmActivity').condition('organizationPartyId',org).count();invoke(verb,values);assert ec.message.hasError();assert ec.entity.find('zenith.erp.crm.CrmActivity').condition('organizationPartyId',org).count()==before;ec.message.clearAll()}
 def now=ec.user.nowTimestamp
 def values=[activityType:'Call',subject:'QA activity',outcome:'Reached',activityDate:new java.sql.Timestamp(now.time-60000)]
 reject('log',values+[activityDate:new java.sql.Timestamp(now.time+3600000)])
 reject('log',values+[outcome:' '])
 reject('log',values+[assignedToUserId:'__FOREIGN_USER__'])
 reject('log',values+[leadId:'__FOREIGN_LEAD__'])
 reject('schedule',[activityType:'Task',subject:'Past task',dueDate:new java.sql.Timestamp(now.time-60000)])
 def note=invoke('log',values+[activityType:'Note',outcome:'',durationMinutes:8]);assert !ec.message.hasError():ec.message.errorsString;ids<<note.activityId
 def record=ec.entity.find('zenith.erp.crm.CrmActivity').condition('activityId',note.activityId).one()
 assert record.outcome=='Note saved' && record.durationMinutes==null && record.statusId=='Completed'
 assert ec.entity.find('zenith.erp.crm.CrmAuditEvent').condition([organizationPartyId:org,recordType:'Activity',recordId:note.activityId,action:'Logged']).count()==1
 def task=invoke('schedule',[activityType:'Task',subject:'Future task',dueDate:new java.sql.Timestamp(now.time+3600000)]);assert !ec.message.hasError():ec.message.errorsString;ids<<task.activityId
 assert ec.entity.find('zenith.erp.crm.CrmActivity').condition('activityId',task.activityId).one().statusId=='Scheduled'
 ec.message.clearAll();ec.service.sync().name('zenith.crm.ActivityWorkspaceServices.complete#WorkspaceActivity').parameters([activityId:task.activityId,outcome:'Done',description:'QA completion note']).call();assert !ec.message.hasError():ec.message.errorsString
 assert ec.entity.find('zenith.erp.crm.CrmActivity').condition('activityId',task.activityId).one().statusId=='Completed'
 println 'PASS activities workspace: dates, required outcome, owner isolation, related-record isolation, Note normalization, scheduling, completion and audit'
 // Parse-only checks miss runtime Map wrapping. Render the actual production template
 // with the resource facade, including a hidden dashboard filter and escaped text.
 // Saved ordinary errors are Strings; validation errors and mapped messages retain their text.
 ec.message.addValidationError(null,'dueDate','schedule','QA validation < & >',null)
 def errors=[savedErrors:['QA plain < & >',[message:'QA mapped message']],savedValidationErrors:ec.message.validationErrors]
 def renderedError
 ['ActivitiesWorkspace.groovy':'awError','ContactsWorkspace.groovy':'cwError'].each {file,field ->
  def expression=new File('runtime/component/zenith-erp-crm/script/'+file).readLines().find {it.startsWith(field+'=')}
  def binding=new Binding([ec:[web:errors]])
  new GroovyShell(binding).evaluate(expression)
  def text=binding.getVariable(field)
  assert text=='QA plain < & > QA mapped message QA validation < & >'
  renderedError=text
 }
 ec.message.clearErrors()
 ec.context.putAll([awError:renderedError,awCounts:[all:0,scheduled:0,overdue:0,completed:0],
  awTimeline:'/apps/zenith/Crm/Activities',awAgenda:'/apps/zenith/Crm/Activities?activityLayout=agenda',
  period:'all',view:'overdue',awRange:'',awScope:'All time',awNarrowed:true,activityLayout:'timeline',awFilters:[view:'overdue',subject:'QA & <filter>'],
  awHiddenFilters:[[name:'view',value:'overdue',dates:false],[name:'subject',value:'QA & <filter>',dates:false]],
  awBase:'/apps/zenith/Crm/Activities',searchText:'',activityStatus:'',activityOwners:[candidates:[]],
  activityList:[],activityListCount:0,activityListPageRangeLow:0,activityListPageRangeHigh:0,
  activityListPageIndex:0,activityListPageMaxIndex:0,awGroups:[planned:[],history:[]]])
 def output=new StringWriter()
 ec.resource.template('component://zenith-erp-crm/template/crm/ActivitiesWorkspace.ftl',output)
 def html=output.toString()
 assert html.contains('name="subject" value="QA &amp; &lt;filter&gt;"')
 assert html.contains('name="view" value="overdue"')
 assert html.contains('<small>All time</small>')
 assert html.contains('QA plain &lt; &amp; &gt; QA mapped message QA validation &lt; &amp; &gt;')
 assert !html.contains('FTL stack trace') && !html.contains('name="getClass"')
 println 'PASS Activities runtime template: hidden dashboard filters, saved error types, HTML escaping and empty state'

} catch(Throwable t) {failed=t;throw t} finally {
 ec.message.clearAll();ec.artifactExecution.disableAuthz()
 // Capture only fixture IDs in this explicitly named disposable organization, including a record created before an assertion.
 def cleanupTx=ec.transaction.begin(null)
 def captured=ec.entity.find('zenith.erp.crm.CrmActivity').condition('organizationPartyId',org).list()*.activityId
 captured.each {id -> ec.entity.find('zenith.erp.crm.CrmAuditEvent').condition([organizationPartyId:org,recordType:'Activity',recordId:id]).list().each {it.delete()};ec.entity.find('zenith.erp.crm.CrmActivity').condition('activityId',id).one()?.delete()}
 ec.entity.find('mantle.party.Party').condition('partyId',org).one()?.delete()
 ec.transaction.commit(cleanupTx)
 if(prior)ec.user.setPreference('ACTIVE_ORGANIZATION',prior)
 // Moqui fills this HashMap from several threads without a lock, so destroy() can crash on it (#667). Its hit counts are disposable here.
 ecf.@artifactStatsInfoByType.clear();ecf.destroy()
}

System.exit(0)
