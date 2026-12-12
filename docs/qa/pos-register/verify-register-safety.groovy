// qa-transition: verifyRegisterSafety
// Invoke only in a disposable factory with the standard POS QA fixture.
import org.moqui.Moqui
import java.sql.Timestamp
import java.time.*
assert System.getProperty('pos.qa.disposable')=='true'
def ec=Moqui.getExecutionContext(),factory=Moqui.getExecutionContextFactory()
assert ec.user.username=='pos.qa' && ec.user.getPreference('ACTIVE_ORGANIZATION')=='POS_QA_A'
ec.artifactExecution.disableAuthz()
def good={name,values ->def result=ec.service.sync().name(name).parameters(values).disableAuthz().call();assert !ec.message.hasError():ec.message.errorsString;result}
def zone=ZoneId.of('Asia/Kolkata'),day=ec.user.nowTimestamp.toInstant().atZone(zone).toLocalDate().minusDays(1)
def stamp={date,hour ->Timestamp.from(date.atTime(hour,0).atZone(zone).toInstant())}
def tag=UUID.randomUUID().toString().take(8),prefix='POS/QA_AUDIT_'+tag
def oldShop=ec.user.getPreference('ACTIVE_SHOP')
ec.user.setPreference('ACTIVE_SHOP','POS_QA_A_FAC')
def otherFacility='QA_AUDIT_'+tag
good('create#mantle.facility.Facility',[facilityId:otherFacility,ownerPartyId:'POS_QA_A',facilityTypeEnumId:'FcTpRetailStore',facilityName:'Synthetic audit other shop'])
def session={facility ->
 def terminal=good('create#zenith.erp.pos.PosTerminal',[organizationPartyId:'POS_QA_A',terminalName:'Synthetic audit '+tag,facilityId:facility,countryGeoId:'IND',stateCode:'33',isActive:'Y'])
 def saved=good('create#zenith.erp.pos.PosSession',[organizationPartyId:'POS_QA_A',terminalId:terminal.terminalId,operatorPartyId:'POS_QA_MANAGER',openDate:stamp(day,8),statusId:'PsOpen'])
 assert saved.sessionId && terminal.terminalId
 [sessionId:saved.sessionId,terminalId:terminal.terminalId]
}
def own=session('POS_QA_A_FAC'),other=session(otherFacility)
def bill={s,n,entry,completed,org='POS_QA_A' ->
 good('create#zenith.erp.pos.PosTransaction',[organizationPartyId:org,sessionId:s.sessionId,transactionType:'Sale',transactionNumber:prefix+'/'+n,
  statusId:'PtCompleted',entryDate:entry,completedDate:completed,grandTotal:100.40G,payableAmount:100G,roundOff:-0.40G,paidAmount:100G])
}
def first=bill(own,'00001',stamp(day.minusDays(1),23),stamp(day,0))
bill(other,'00002',stamp(day,1),stamp(day,1))
def last=bill(own,'99999999',stamp(day,2),stamp(day,2))
// A number occupied on another date must never be called unused in this window.
bill(other,'00003',stamp(day.minusDays(2),3),stamp(day.minusDays(2),3))
def report={Map values=[:] ->good('zenith.pos.PosReportServices.get#BillNumberRegister',[period:'custom',fromDate:day.toString(),thruDate:day.toString()]+values)}
def result=report(),data=result.workspace
assert data.tx.find { it.id==first.transactionId }.date==day.toString()
assert data.tx.find { it.id==first.transactionId }.total==100G
assert data.reg.find { it.ref==first.transactionId }.total==100.40G
assert !data.tx.any { it.terminalId==other.terminalId }
def gaps=data.gaps.findAll { it.prefix==prefix }
assert gaps==[[prefix:prefix,first:'4',last:'99999998',count:'99999995']]:gaps
assert data.reg.count { it.sequence==prefix }==3:'Two owned bills plus one summarized range, never 100M rows'
assert data.completeScope
assert result.registerList.find { it.fullNumber==prefix+'/00001' }.entryDate==stamp(day,0)
assert report([viewMode:'gaps']).registerList.every { it.statusLabel.startsWith('UNUSED') }
def previous=good('zenith.pos.PosReportServices.get#BillNumberRegister',[period:'custom',fromDate:day.minusDays(1).toString(),thruDate:day.minusDays(1).toString()])
assert !previous.workspace.tx.any { it.id==first.transactionId }:'Completion day, not cart entry day'
['invalid','2026-02-30'].each { bad ->
 ec.service.sync().name('zenith.pos.PosReportServices.get#BillNumberRegister').parameters([fromDate:bad,period:'custom']).disableAuthz().call()
 assert ec.message.hasError();ec.message.clearErrors()
}
ec.service.sync().name('zenith.pos.PosReportServices.get#BillNumberRegister').parameters([organizationPartyId:'POS_QA_B']).disableAuthz().call()
assert ec.message.hasError();ec.message.clearErrors()
def current=good('zenith.pos.PosReportServices.get#BillNumberRegister',[:]).workspace
assert java.time.temporal.ChronoUnit.DAYS.between(LocalDate.parse(current.fromDate),LocalDate.parse(current.thruDate))==89
current.tx*.id.collate(400).each { ids ->
 assert ec.entity.find('zenith.erp.pos.PosTransaction').condition('transactionId','in',ids).list().every { it.organizationPartyId=='POS_QA_A' }
}
// Check the same audit under a real one-shop manager, without changing the HTTP caller's context.
def managerId='QA_AUDIT_M_'+tag,username='qa.audit.'+tag
good('create#mantle.party.Party',[partyId:managerId,partyTypeEnumId:'PtyPerson'])
good('create#mantle.party.Person',[partyId:managerId,firstName:'Synthetic audit manager'])
def demo=ec.entity.find('moqui.security.UserAccount').condition('userId','EX_JOHN_DOE').one()
def account=[userId:managerId,partyId:managerId,username:username,userFullName:'Synthetic audit manager',disabled:'N',requirePasswordChange:'N',timeZone:'Europe/Berlin']
['currentPassword','passwordSalt','passwordHashType','passwordBase64'].each { account[it]=demo[it] }
good('create#moqui.security.UserAccount',account)
['ZENITH_STORE_MGR','ZENITH_ALL','TENANT_POS_QA_A'].each { group ->good('create#moqui.security.UserGroupMember',[userId:managerId,userGroupId:group,fromDate:Timestamp.valueOf('2020-01-01 00:00:00')]) }
good('create#mantle.party.PartyRelationship',[fromPartyId:managerId,toPartyId:'POS_QA_A',relationshipTypeEnumId:'PrtAgent',toRoleTypeId:'OrgInternal',fromDate:Timestamp.valueOf('2020-01-01 00:00:00')])
good('create#zenith.erp.base.OrganizationUserShopAccess',[organizationPartyId:'POS_QA_A',userId:managerId,shopIdsJson:'["POS_QA_A_FAC"]'])
good('create#moqui.security.UserPreference',[userId:managerId,preferenceKey:'ACTIVE_ORGANIZATION',preferenceValue:'POS_QA_A'])
good('create#zenith.erp.pos.PosTerminalAssignment',[organizationPartyId:'POS_QA_A',userId:managerId,terminalId:own.terminalId])
good('update#zenith.erp.pos.PosSession',[sessionId:own.sessionId,operatorPartyId:managerId])
def managerCheck=factory.workerPool.submit({ ->
 def worker=factory.getExecutionContext()
 try {
  assert worker.user.loginUser(username,'moqui'):worker.message.errorsString
  worker.artifactExecution.disableAuthz()
  worker.user.setPreference('ACTIVE_SHOP','POS_QA_B_FAC')
  def output=worker.service.sync().name('zenith.pos.PosReportServices.get#BillNumberRegister')
      .parameters([period:'custom',fromDate:day.toString(),thruDate:day.toString()]).disableAuthz().call()
  assert !worker.message.hasError():worker.message.errorsString
  assert output.workspace.tx.any { it.id==first.transactionId }
  assert !output.workspace.tx.any { it.terminalId==other.terminalId }
  assert output.workspace.gaps.findAll { it.prefix==prefix }==gaps
  assert output.workspace.completeScope
  true
 } finally {factory.destroyActiveExecutionContext()}
} as java.util.concurrent.Callable)
assert managerCheck.get(45,java.util.concurrent.TimeUnit.SECONDS)
ec.user.setPreference('ACTIVE_SHOP',oldShop)
// Execute the actual snapshot script with the actual framework JSON writer. The servlet edges are
// captured locally so a framework status override fails here without waiting for full browser CI.
def registerScreen=org.moqui.util.MNode.parseText('register-screen',ec.resource.getLocationText('component://zenith-erp-pos/screen/zenith/pos/Pos/BillNumberRegister.xml',false))
['snapshot','printDoc','exportCsv'].each { endpoint ->
 ['2026-02-30',day.toString()].each { selectedDay ->
 def body=new StringWriter(),status=200
 def response=[setStatus:{int value ->status=value},setHeader:{String name,String value ->},
   getCharacterEncoding:{'UTF-8'},setContentType:{String value ->},setContentLength:{int value ->},
   getWriter:{new PrintWriter(body)}] as jakarta.servlet.http.HttpServletResponse
 def request=[getRequestURI:{'/synthetic-register/snapshot'},getPathInfo:{'/synthetic-register/snapshot'},getMethod:{'GET'}] as jakarta.servlet.http.HttpServletRequest
 def web=[parameters:[period:'custom',fromDate:selectedDay,thruDate:selectedDay],response:response]
 web.sendJsonResponse={payload ->org.moqui.impl.context.WebFacadeImpl.sendJsonResponseInternal(payload,ec,request,response,[:])}
 web.sendTextResponse={String text,String contentType,String filename ->org.moqui.impl.context.WebFacadeImpl.sendTextResponseInternal(text,contentType,filename,ec,request,response,[:])}
 def source=endpoint=='snapshot' ? ec.resource.getLocationText('component://zenith-erp-pos/script/TransactionRegister.groovy',false) :
     registerScreen.children('transition').find { it.attribute('name')==endpoint }.first('actions').first('script').text
 new GroovyShell(new Binding([ec:[web:web,service:ec.service,message:ec.message,user:ec.user,entity:ec.entity,l10n:ec.l10n],kitchenModuleId:'pos'])).evaluate(source)
 assert status==(selectedDay=='2026-02-30' ? 400 : 200):[endpoint:endpoint,status:status,body:body.toString().take(500)]
 if (endpoint=='snapshot') {
  def payload=new groovy.json.JsonSlurper().parseText(body.toString())
  assert selectedDay=='2026-02-30' ? payload.error : payload.tx!=null
 } else assert body.toString().contains(selectedDay=='2026-02-30' ? 'Choose valid dates' : endpoint=='printDoc' ? '<!DOCTYPE html>' : 'Store,Sequence,Bill Number')
 assert !ec.message.hasError()
 }
}
println 'PASS actual register bounded huge gap, cross-shop/date occupancy, completion-day window, canonical amounts, validation and org isolation.'
