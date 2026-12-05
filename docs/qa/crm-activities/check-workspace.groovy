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
} catch(Throwable t) {failed=t;throw t} finally {
 ec.message.clearAll();ec.artifactExecution.disableAuthz()
 // Capture only fixture IDs in this explicitly named disposable organization, including a record created before an assertion.
 def cleanupTx=ec.transaction.begin(null)
 def captured=ec.entity.find('zenith.erp.crm.CrmActivity').condition('organizationPartyId',org).list()*.activityId
 captured.each {id -> ec.entity.find('zenith.erp.crm.CrmAuditEvent').condition([organizationPartyId:org,recordType:'Activity',recordId:id]).list().each {it.delete()};ec.entity.find('zenith.erp.crm.CrmActivity').condition('activityId',id).one()?.delete()}
 ec.entity.find('mantle.party.Party').condition('partyId',org).one()?.delete()
 ec.transaction.commit(cleanupTx)
 if(prior)ec.user.setPreference('ACTIVE_ORGANIZATION',prior)
 ecf.destroy()
}

System.exit(0)
