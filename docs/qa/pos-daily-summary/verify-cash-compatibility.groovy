// qa-transition: verifyDailyCashCompatibility
// Actual-service goldens in a disposable POS fixture. Optionally compare the full master XML action locally.
import org.moqui.Moqui
import org.moqui.util.MNode
import org.moqui.impl.actions.XmlAction
import java.sql.Timestamp
import java.time.*
assert System.getProperty('pos.qa.disposable')=='true'
def factory=Moqui.getExecutionContextFactory(),ec=factory.getExecutionContext()
assert ec.user.username=='pos.qa' && ec.user.getPreference('ACTIVE_ORGANIZATION')=='POS_QA_A'
ec.artifactExecution.disableAuthz()
def call={name,values -> ec.service.sync().name(name).parameters(values).disableAuthz().call()}
def good={name,values -> def result=call(name,values);assert !ec.message.hasError():ec.message.errorsString;result}
def stamp={text -> Timestamp.from(Instant.parse(text))}
def zone=ZoneId.of('Asia/Kolkata')
def today=ec.user.nowTimestamp.toInstant().atZone(zone).toLocalDate()
def day=today.minusDays(1)
def previousShop=ec.user.getPreference('ACTIVE_SHOP')
ec.user.setPreference('ACTIVE_SHOP','POS_QA_A_FAC')
def terminalId='QA_DAILY_'+UUID.randomUUID().toString().take(8)
good('create#zenith.erp.pos.PosTerminal',[terminalId:terminalId,organizationPartyId:'POS_QA_A',terminalName:'Synthetic daily cash compatibility',
 facilityId:'POS_QA_A_FAC',countryGeoId:'IND',stateCode:'33',isActive:'Y'])
def time={LocalDate date,int hour -> Timestamp.from(date.atTime(hour,0).atZone(zone).toInstant())}
def session={String name, BigDecimal opening -> ec.entity.makeValue('zenith.erp.pos.PosSession').setAll([
 organizationPartyId:'POS_QA_A',terminalId:terminalId,operatorPartyId:'POS_QA_MANAGER',openDate:time(day,8),
 openingCash:opening,statusId:'PsOpen']).setSequencedIdPrimary().create()}
def bill={s,BigDecimal total,BigDecimal change=0G,String org='POS_QA_A' ->
 ec.entity.makeValue('zenith.erp.pos.PosTransaction').setAll([organizationPartyId:org,sessionId:s.sessionId,transactionType:'Sale',statusId:'PtCompleted',
  entryDate:time(day,10),completedDate:time(day,10),subtotal:total,totalTaxAmount:0G,grandTotal:total,payableAmount:total,paidAmount:total+change,
  changeAmount:change,discountTotal:0G,additionalFee:0G,transactionNumber:'QA-DAILY-'+UUID.randomUUID()]).setSequencedIdPrimary().create()
}
def pay={b,s,BigDecimal amount,Timestamp date ->ec.entity.makeValue('zenith.erp.pos.PosPayment').setAll([
 transactionId:b.transactionId,collectionSessionId:s.sessionId,paymentMethod:'Cash',amount:amount,paymentDate:date]).setSequencedIdPrimary().create()}
def baseline=null
if (System.getProperty('daily.qa.master')) {
 def root=MNode.parseText('master-cash-summary',new File(System.getProperty('daily.qa.master')).text)
 def service=root.children('service').find { it.attribute('verb')=='get' && it.attribute('noun')=='PosSessionCashSummary' }
 baseline=new XmlAction(factory,service.first('actions'),'master-cash-summary')
}
def cash={s,Map values=[:] ->good('zenith.pos.PosServices.get#PosSessionCashSummary',[sessionId:s.sessionId,includeCheckoutSummary:true]+values)}
def compare={s,Map expected ->
 def current=cash(s)
 expected.each { key,value ->assert current[key]==value:[key:key,expected:value,actual:current[key]]}
 if (baseline) {
  ec.context.push([sessionId:s.sessionId,includeCheckoutSummary:true])
  try {
   baseline.run(ec)
   assert !ec.message.hasError():ec.message.errorsString
   ['cashReceived','changeGiven','movementNet','expectedCash','checkoutSummary'].each { key ->assert ec.context[key]==current[key]:[key:key,master:ec.context[key],candidate:current[key]]}
  } finally {ec.context.pop()}
 }
 current
}
def normal=session('normal',1000G),sold=bill(normal,5000G,30G)
pay(sold,normal,5030G,time(day,10))
compare(normal,[cashReceived:5030G,changeGiven:30G,movementNet:0G,expectedCash:6000G])
def beforeReturns=ec.entity.find('zenith.erp.pos.PosTransaction').condition('transactionType','Return').count()
def returned=good('zenith.pos.PosServices.create#PosReturn',[sessionId:normal.sessionId,originalTransactionId:sold.transactionId,
 refundMethod:'Cash',items:[[productId:'POS_QA_A_P18',quantity:8G,unitPrice:100G]]])
good('zenith.pos.PosServices.complete#PosReturn',[returnId:returned.returnId])
assert ec.entity.find('zenith.erp.pos.PosTransaction').condition('transactionType','Return').count()==beforeReturns
// Native returns do not create a second legacy Return bill or a drawer movement.
assert !ec.entity.find('zenith.erp.pos.PosCashManagement').condition('sessionId',normal.sessionId).count()
compare(normal,[cashReceived:5030G,changeGiven:30G,movementNet:0G,expectedCash:6000G])
def refundDay=ec.entity.find('zenith.erp.pos.PosReturn').condition('returnId',returned.returnId).one().returnDate.toInstant().atZone(zone).toLocalDate()
def reconBefore=good('zenith.pos.PosDailySummaryServices.get#DailySummary',[filterDate:refundDay.toString(),terminalId:terminalId]).dailySummary.sessions.find {it.id==normal.sessionId}
assert reconBefore.ledgerExpected==6000G && reconBefore.unledgeredRefunds==800G && reconBefore.expected==5200G
good('zenith.pos.PosServices.record#CashMovement',[sessionId:normal.sessionId,transactionTypeEnumId:'PcmFloatOut',amount:800G,referenceNumber:returned.returnId,reason:'Synthetic cash refund movement'])
compare(normal,[cashReceived:5030G,changeGiven:30G,movementNet:-800G,expectedCash:5200G])
good('zenith.pos.PosServices.close#PosSession',[sessionId:normal.sessionId,closingCash:5200G])
def closed=ec.entity.find('zenith.erp.pos.PosSession').condition('sessionId',normal.sessionId).one()
assert closed.expectedCash==5200G && closed.cashDifference==0G
def reconAfter=good('zenith.pos.PosDailySummaryServices.get#DailySummary',[filterDate:refundDay.toString(),terminalId:terminalId]).dailySummary.sessions.find {it.id==normal.sessionId}
assert reconAfter.ledgerExpected==5200G && reconAfter.unledgeredRefunds==0G && reconAfter.expected==5200G && reconAfter.counted==5200G
compare(normal,[cashReceived:5030G,changeGiven:30G,movementNet:-800G,expectedCash:5200G])

def legacy=session('legacy bill org',100G),legacyBill=bill(legacy,90G,10G,null)
pay(legacyBill,legacy,100G,time(day,10))
compare(legacy,[cashReceived:100G,changeGiven:10G,movementNet:0G,expectedCash:190G])
def nullSession=session('unowned legacy session',100G)
nullSession.set('organizationPartyId',null).update()
if (baseline) {
 ec.context.push([sessionId:nullSession.sessionId,includeCheckoutSummary:false])
 try {baseline.run(ec);assert ec.message.hasError();ec.message.clearErrors()} finally {ec.context.pop()}
}
call('zenith.pos.PosServices.get#PosSessionCashSummary',[sessionId:nullSession.sessionId])
assert ec.message.hasError();ec.message.clearErrors()
// Null dates retain each database's existing ORDER BY semantics, and change is deducted exactly once.
def nullCashOne=session('null payment date one',0G),nullCashTwo=session('null payment date two',0G)
def nullCashBill=bill(nullCashOne,100G,10G)
pay(nullCashBill,nullCashOne,60G,null);pay(nullCashBill,nullCashTwo,50G,time(day,10))
assert compare(nullCashOne,[:]).expectedCash + compare(nullCashTwo,[:]).expectedCash==100G
def carry=session('multi-day change',100G),carryBill=bill(carry,150G,20G)
pay(carryBill,carry,120G,time(day,10));pay(carryBill,carry,50G,time(today,10))
compare(carry,[cashReceived:170G,changeGiven:20G,movementNet:0G,expectedCash:250G])
assert cash(carry,[snapshotThruDate:Timestamp.from(today.atStartOfDay(zone).toInstant())]).expectedCash==200G
def missing=session('legacy tender missing',0G),missingBill=bill(missing,120G)
def report={LocalDate date ->good('zenith.pos.PosDailySummaryServices.get#DailySummary',[filterDate:date.toString(),terminalId:terminalId]).dailySummary}
def one=report(day),two=report(today)
assert one.records.find { it.transactionId==carryBill.transactionId }.paid==100G
assert two.records.findAll { it.transactionId==carryBill.transactionId && it.type=='Credit collection' }.sum { it.paid }==50G
def noTender=one.records.find { it.transactionId==missingBill.transactionId }
assert noTender.paid==0G && noTender.unallocatedPaid==120G && noTender.method=='Not recorded'
assert one.summary.unallocatedPaid==120G
assert two.records.count { it.key=='return-'+returned.returnId }==1
assert !two.records.any { it.key=='bill-'+returned.returnId && it.type=='Return' }
// User/server default zones cannot move India-midnight bills to another day.
def boundary=bill(carry,10G)
boundary.setAll([entryDate:time(today,0),completedDate:time(today,0),changeAmount:0G]).update()
pay(boundary,carry,10G,time(today,0))
def user=ec.entity.find('moqui.security.UserAccount').condition('userId','POS_QA_MANAGER').one()
def originalZone=user.timeZone
try {
 user.set('timeZone','Europe/Berlin').update()
 // A fresh user context reads the new timezone without disposing of an enclosing HTTP request.
 def timezoneCheck=factory.workerPool.submit({ ->
  def worker=factory.getExecutionContext()
  try {
   assert worker.user.loginUser('pos.qa','moqui');worker.artifactExecution.disableAuthz()
   assert worker.user.timeZone.ID=='Europe/Berlin'
   def read={date ->
    def result=worker.service.sync().name('zenith.pos.PosDailySummaryServices.get#DailySummary')
        .parameters([filterDate:date.toString(),terminalId:terminalId]).disableAuthz().call()
    assert !worker.message.hasError():worker.message.errorsString
    result.dailySummary
   }
   def currentDay=read(today)
   assert currentDay.businessTimeZone=='Asia/Kolkata'
   assert currentDay.records.any { it.transactionId==boundary.transactionId && it.time=='12:00 AM' }
   assert !read(day).records.any { it.transactionId==boundary.transactionId }
   true
  } finally {factory.destroyActiveExecutionContext()}
 } as java.util.concurrent.Callable)
 assert timezoneCheck.get(45,java.util.concurrent.TimeUnit.SECONDS)
} finally {
 ec.entity.find('moqui.security.UserAccount').condition('userId','POS_QA_MANAGER').one().set('timeZone',originalZone).update()
 ec.user.setPreference('ACTIVE_SHOP',previousShop ?: '')
}
println 'PASS actual cash goldens and master comparison, native-return single path, explicit refund cash-out, multi-day change, missing tenders and India-midnight reporting with a Berlin user.'
