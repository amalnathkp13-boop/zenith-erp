// Run only before the HTTP JVM, on the explicitly disposable staging database.
import org.moqui.Moqui
import org.moqui.impl.context.ExecutionContextFactoryImpl
assert System.getProperty('crm.qa.disposable') == 'true'
System.setProperty('moqui.runtime',new File('runtime').absolutePath)
System.setProperty('moqui.conf','conf/MoquiDevConf.xml')
def ecf=new ExecutionContextFactoryImpl(); Moqui.dynamicInit(ecf)
def ec=ecf.executionContext
def ids=[], leadIds=[], orgIds=['QA_FOLLOWUPS','QA_FOLLOWUPS_OTHER']
def priorOrg, failure
def rep='QA_FOLLOWUPS_REP', relationshipId
final def services='zenith.crm.FollowUpWorkspaceServices.'
def tx={ Closure body -> def began=ec.transaction.begin(null); try { def out=body(); ec.transaction.commit(began); out } catch(Throwable t) { ec.transaction.rollback(began,'QA rollback',t); throw t } }
def invoke={ String name, Map values -> ec.message.clearAll(); ec.service.sync().name(services+name).parameters(values).call() }
def ok={ name, values -> def out=invoke(name,values); assert !ec.message.hasError():ec.message.errorsString; out }
def reject={ name,values -> invoke(name,values); assert ec.message.hasError(): 'Expected rejection: '+name; ec.message.clearAll() }
def snapshot={ Map filters -> ec.context.push([crmOrganization:[activeOrgId:orgIds[0]],queue:'due',ownership:'all',searchText:'',ownerId:'']+filters); try {ec.resource.script('component://zenith-erp-crm/script/FollowUps.groovy',null); [counts:new LinkedHashMap(ec.context.followUpCounts),rows:ec.context.followUps.collect {it.activityId},count:ec.context.followUpCount,page:ec.context.followUpPage]} finally {ec.context.pop()} }
try {
 assert ec.user.loginUser('john.doe',System.getenv('CRM_QA_PASSWORD'))
 priorOrg=ec.user.getPreference('ACTIVE_ORGANIZATION'); ec.artifactExecution.disableAuthz()
 tx {orgIds.each {ec.entity.makeValue('mantle.party.Party').setAll([partyId:it,partyTypeEnumId:'PtyOrganization']).create()}}
 ec.user.setPreference('ACTIVE_ORGANIZATION',orgIds[0])
 tx {orgIds.eachWithIndex {org,i -> def row=ec.entity.makeValue('zenith.erp.crm.Lead').setAll([organizationPartyId:org,firstName:'QA Followup '+i,companyName:'QA Queue Company',statusId:'LeadNew']).setSequencedIdPrimary().create(); leadIds << row.leadId}}
 def now=ec.user.nowTimestamp
 def zone=ec.user.timeZone.toZoneId()
 def today=now.toInstant().atZone(zone).toLocalDate()
 def midnight={day -> java.sql.Timestamp.from(day.atStartOfDay(zone).toInstant())}
 def schedule={String subject, due -> def made=ok('schedule#FollowUp',[leadId:leadIds[0],subject:subject,activityType:'Call',dueDate:due,priority:'High',assignedToUserId:ec.user.userId,description:'Original purpose']); ids << made.activityId; made.activityId}
 def overdue=schedule('QA Alpha overdue',new java.sql.Timestamp(now.time-3600000))
 def next=schedule('QA Beta upcoming',midnight(today.plusDays(1)))
 def first=snapshot([:]); assert first.counts.overdue==1 && first.counts.upcoming==1 && first.counts.completed==0
 assert snapshot([queue:'upcoming',searchText:'Beta']).rows==[next]
 assert snapshot([queue:'all',searchText:'  alpha  ']).rows==[overdue]
 assert snapshot([queue:'all',searchText:'no matches']).counts.values().every {it==0}
 assert snapshot([queue:'all',ownership:'mine']).count==2
 assert snapshot([queue:'all',ownerId:'__OTHER_USER__']).count==0
 assert snapshot([queue:'all',pageIndex:'99999']).page==0
 reject('complete#FollowUp',[activityId:overdue,outcome:'Reached',description:'   '])
 assert ec.entity.find('zenith.erp.crm.CrmActivity').condition('activityId',overdue).one().statusId=='Scheduled'
 ok('complete#FollowUp',[activityId:overdue,outcome:'Reached',description:'QA customer confirmed demo'])
 def done=ec.entity.find('zenith.erp.crm.CrmActivity').condition('activityId',overdue).one()
 assert done.statusId=='Completed' && done.leadId==leadIds[0] && done.description=='QA customer confirmed demo'
 assert snapshot([queue:'completed']).rows==[overdue]
 assert snapshot([queue:'all']).rows==[next]
 assert snapshot([:]).counts.completed==1
 // Assignment validates membership before creating anything; the whole operation is atomic.
 def beforeRejected=ec.entity.find('zenith.erp.crm.CrmActivity').condition('organizationPartyId',orgIds[0]).count()
 reject('schedule#FollowUp',[leadId:leadIds[0],subject:'Foreign owner',activityType:'Call',dueDate:now,assignedToUserId:'__FOREIGN__'])
 reject('schedule#FollowUp',[leadId:leadIds[0],subject:'Bad type',activityType:'Invalid',dueDate:now])
 assert ec.entity.find('zenith.erp.crm.CrmActivity').condition('organizationPartyId',orgIds[0]).count()==beforeRejected
 tx {
  ec.entity.makeValue('mantle.party.Party').setAll([partyId:rep,partyTypeEnumId:'PtyPerson']).create()
  def demo=ec.entity.find('moqui.security.UserAccount').condition('userId','EX_JOHN_DOE').one()
  def values=[userId:rep,partyId:rep,username:'qa.followups.rep',userFullName:'QA Followups Rep',disabled:'N',requirePasswordChange:'N']
  ['currentPassword','passwordSalt','passwordHashType','passwordBase64'].each {values[it]=demo.get(it)}
  ec.entity.makeValue('moqui.security.UserAccount').setAll(values).create()
  ec.entity.makeValue('moqui.security.UserGroupMember').setAll([userId:rep,userGroupId:'ZENITH_SALES_EXEC',fromDate:java.sql.Timestamp.from(java.time.Instant.EPOCH)]).create()
  relationshipId=ec.entity.makeValue('mantle.party.PartyRelationship').setAll([fromPartyId:rep,toPartyId:orgIds[0],relationshipTypeEnumId:'PrtAgent',toRoleTypeId:'OrgInternal',fromDate:java.sql.Timestamp.from(java.time.Instant.EPOCH)]).setSequencedIdPrimary().create().partyRelationshipId
 }
 def assigned=ok('schedule#FollowUp',[leadId:leadIds[0],subject:'QA assigned task',activityType:'Task',dueDate:midnight(today),assignedToUserId:rep]).activityId
 ids << assigned
 assert ec.entity.find('zenith.erp.crm.CrmActivity').condition('activityId',assigned).one().assignedToUserId==rep
 assert snapshot([queue:'all',ownerId:rep]).rows==[assigned]
 assert snapshot([queue:'today',ownerId:rep]).rows==[assigned]
 assert snapshot([queue:'upcoming',ownerId:rep]).count==0
 ec.user.logoutUser(); assert ec.user.loginUser('qa.followups.rep',System.getenv('CRM_QA_PASSWORD'))
 ec.user.setPreference('ACTIVE_ORGANIZATION',orgIds[0])
 reject('complete#FollowUp',[activityId:next,outcome:'Reached',description:'Wrong owner'])
 reject('reschedule#FollowUp',[activityId:next,dueDate:now])
 ok('complete#FollowUp',[activityId:assigned,outcome:'Task finished',description:'QA assignee completed'])
 ec.user.logoutUser(); assert ec.user.loginUser('john.doe',System.getenv('CRM_QA_PASSWORD'))
 ec.user.setPreference('ACTIVE_ORGANIZATION',orgIds[0])
 assert snapshot([queue:'completed',ownerId:rep]).rows==[assigned]
 // A closed lead must not erase its completed follow-up history.
 tx {ec.entity.find('zenith.erp.crm.Lead').condition('leadId',leadIds[0]).one().set('statusId','LeadLost').update()}
 assert snapshot([queue:'completed',ownerId:ec.user.userId]).rows==[overdue]
 def newDue=midnight(today.plusDays(2))
 ok('reschedule#FollowUp',[activityId:next,dueDate:newDue,note:'QA customer requested later'])
 def moved=ec.entity.find('zenith.erp.crm.CrmActivity').condition('activityId',next).one()
 assert moved.dueDate==newDue && moved.leadId==leadIds[0]
 assert ec.entity.find('zenith.erp.crm.CrmAuditEvent').condition([recordId:next,action:'Rescheduled']).list().any {it.note=='QA customer requested later'}
 reject('reschedule#FollowUp',[activityId:overdue,dueDate:newDue])
 reject('schedule#FollowUp',[leadId:leadIds[1],subject:'Foreign lead',activityType:'Call',dueDate:newDue])
 ec.user.setPreference('ACTIVE_ORGANIZATION',orgIds[1])
 reject('complete#FollowUp',[activityId:next,outcome:'Reached',description:'Must not change'])
 reject('reschedule#FollowUp',[activityId:next,dueDate:now])
 assert ec.entity.find('zenith.erp.crm.CrmActivity').condition('activityId',next).one().dueDate==newDue
 println 'PASS: Follow-ups counts/search/owner/timezone/paging, schedule, required outcome note, completed closed-lead history, audited reschedule, terminal state and organization isolation'
} catch(Throwable t) { failure=t } finally {
 try {
 ec.message.clearAll()
 if(ec.user.username!='john.doe'){ec.user.logoutUser();ec.user.loginUser('john.doe',System.getenv('CRM_QA_PASSWORD'))}
 if(priorOrg) ec.user.setPreference('ACTIVE_ORGANIZATION',priorOrg)
 tx {
  ids.each { id ->
   ec.entity.find('zenith.erp.crm.CrmAuditEvent').condition([recordType:'Activity',recordId:id]).list().each {it.delete()}
   ec.entity.find('zenith.erp.crm.CrmFollowUpReminder').condition('activityId',id).list().each {it.delete()}
   ec.entity.find('zenith.erp.crm.CrmActivity').condition('activityId',id).one()?.delete()
  }
  leadIds.each {ec.entity.find('zenith.erp.crm.Lead').condition('leadId',it).one()?.delete()}
  ec.entity.find('moqui.security.UserPreference').condition('userId',rep).list().each {it.delete()}
  ec.entity.find('moqui.security.UserGroupMember').condition('userId',rep).list().each {it.delete()}
  ec.entity.find('moqui.security.UserAccount').condition('userId',rep).one()?.delete()
  if(relationshipId) ec.entity.find('mantle.party.PartyRelationship').condition('partyRelationshipId',relationshipId).one()?.delete()
  ec.entity.find('mantle.party.Party').condition('partyId',rep).one()?.delete()
  orgIds.each {ec.entity.find('mantle.party.Party').condition('partyId',it).one()?.delete()}
 }
 assert ids.every {ec.entity.find('zenith.erp.crm.CrmActivity').condition('activityId',it).count()==0}
 println 'PASS: exact fixture cleanup'
 } catch(Throwable t) { failure=failure ?: t } finally { ec.destroy(); ecf.destroy() }
}
if(failure) failure.printStackTrace()
System.exit(failure ? 1 : 0)
