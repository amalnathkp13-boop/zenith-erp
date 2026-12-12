// qa-transition: verifyCreditLocking
// Run in an initialized disposable Moqui factory with POS fixture/types loaded. Never a live tenant.
import org.moqui.Moqui
import groovy.json.JsonOutput
import groovy.json.JsonSlurper
import java.util.concurrent.*
assert System.getProperty('pos.qa.disposable')=='true'
def factory=Moqui.getExecutionContextFactory(), ec=factory.getExecutionContext()
assert ec.user.username=='pos.qa' && ec.user.getPreference('ACTIVE_ORGANIZATION')=='POS_QA_A'
def call={ name,values -> ec.service.sync().name(name).parameters(values).disableAuthz().call() }
def good={ name,values -> def result=call(name,values);assert !ec.message.hasError():ec.message.errorsString;result }
def opened=good('zenith.pos.PosServices.open#PosSession',[terminalId:'POS_QA_A_TERM1',openingCash:0G])
def sessionId=opened.sessionId
assert sessionId
def customer='POS_QA_A_CUST_SAME'
def previousShop=ec.user.getPreference('ACTIVE_SHOP')
ec.user.setPreference('ACTIVE_SHOP','POS_QA_A_FAC')
def makeBills={ int count, String sid=sessionId ->
 (1..count).collect {
  def bill=ec.entity.makeValue('zenith.erp.pos.PosTransaction').setAll([organizationPartyId:'POS_QA_A',sessionId:sid,
   transactionType:'Sale',statusId:'PtCompleted',isCredit:'Y',customerPartyId:customer,customerName:'Synthetic POS A SAME',
   entryDate:ec.user.nowTimestamp,completedDate:ec.user.nowTimestamp,subtotal:100G,totalTaxAmount:0G,grandTotal:100G,payableAmount:100G,
   additionalFee:0G,discountTotal:0G,roundOff:0G,stockPosted:'Y',
   paidAmount:0G,changeAmount:0G,transactionNumber:'QA-RACE-'+UUID.randomUUID().toString()]).setSequencedIdPrimary().create()
  ec.entity.makeValue('zenith.erp.pos.PosTransactionItem').setAll([transactionId:bill.transactionId,itemSeqId:'00001',
   productId:'POS_QA_A_P18',productName:'Synthetic race fixture',quantity:1G,unitPrice:100G,taxableAmount:100G,totalTaxAmount:0G,lineTotal:100G]).create()
  bill.transactionId
 }
}
def request={ ids, amount -> [customerPartyId:customer,transactionIds:ids,balances:ids.collectEntries { [(it):'100.00'] },
 payments:[[method:'Card',amount:amount]],settlementId:UUID.randomUUID().toString()] }
def pool=Executors.newFixedThreadPool(3)
def concurrently={ List actions ->
 def start=new CountDownLatch(1)
 def futures=actions.collect { action -> pool.submit({ ->
  def worker=factory.getExecutionContext()
  try {
   assert worker.user.loginUser('pos.qa','moqui'):worker.message.errorsString
   start.await(10,TimeUnit.SECONDS)
   def result=action(worker)
   assert !worker.message.hasError():worker.message.errorsString
   result
  } finally {Moqui.destroyActiveExecutionContext()}
 } as Callable) }
 start.countDown()
 futures.collect { it.get(45,TimeUnit.SECONDS) }
}
try {
 def ids=makeBills(2), input=request(ids,120G)
 def results=concurrently((1..2).collect { ignored -> { worker -> worker.service.sync().name('zenith.pos.PosCreditServices.settle#PosCustomerCredits').parameters(input).disableAuthz().call() } })
 assert results.every { it.outstanding==80G }
 assert ec.entity.find('zenith.erp.pos.PosPayment').condition('transactionId','in',ids).count()==2
 assert ec.entity.find('zenith.erp.pos.PosTransaction').condition('transactionId','in',ids).list().sum { it.paidAmount }==120G
 // Actual invoice sync and combined collection run in separate execution contexts/transactions.
 def race=makeBills(2), collection=request(race,50G)
 def simultaneous=concurrently([
  { worker -> worker.service.sync().name('zenith.pos.PosSyncServices.sync#PosTransactionInvoice').parameter('transactionId',race[0]).disableAuthz().call() },
  { worker -> worker.service.sync().name('zenith.pos.PosCreditServices.settle#PosCustomerCredits').parameters(collection).disableAuthz().call() }
 ])
 assert simultaneous[0].invoiceId && simultaneous[1].outstanding==150G
 assert ec.entity.find('zenith.erp.pos.PosTransaction').condition('transactionId',race[0]).one().payableAmount==100G
 assert ec.entity.find('zenith.erp.pos.PosPayment').condition('transactionId','in',race).list().sum { it.amount }==50G
 // Reusing a reference for a different selection must fail even when the selections are disjoint.
 def disjoint=makeBills(2)
 call('zenith.pos.PosCreditServices.settle#PosCustomerCredits',request(disjoint,50G)+[settlementId:collection.settlementId])
 assert ec.message.hasError();ec.message.clearErrors()
 assert !ec.entity.find('zenith.erp.pos.PosPayment').condition('transactionId','in',disjoint).count()

 good('zenith.pos.PosAccessServices.save#TerminalAssignment',[userId:'POS_QA_CASHIER',terminalId:'POS_QA_A_TERM1'])
 def restrictedSessions=['POS_QA_A_TERM1','POS_QA_A_TERM2'].collect { terminal ->
  ec.entity.makeValue('zenith.erp.pos.PosSession').setAll([terminalId:terminal,organizationPartyId:'POS_QA_A',operatorPartyId:'POS_QA_CASHIER',
   openedDate:ec.user.nowTimestamp,statusId:'PsOpen',openingCash:0G]).setSequencedIdPrimary().create().sessionId
 }
 def restricted=restrictedSessions.collect { makeBills(1,it)[0] }
 def denied=pool.submit({ ->
  def worker=factory.getExecutionContext()
  try {
   assert worker.user.loginUser('pos.cashier.qa','moqui')
   worker.service.sync().name('zenith.pos.PosCreditServices.settle#PosCustomerCredits').parameters(request(restricted,50G)).disableAuthz().call()
   worker.message.hasError()
  } finally {Moqui.destroyActiveExecutionContext()}
 } as Callable).get(30,TimeUnit.SECONDS)
 assert denied && !ec.entity.find('zenith.erp.pos.PosPayment').condition('transactionId','in',restricted).count()
 // Remove only the deliberately inconsistent negative fixtures before other suite scenarios use these counters.
 ec.entity.find('zenith.erp.pos.PosTransactionItem').condition('transactionId','in',restricted).deleteAll()
 ec.entity.find('zenith.erp.pos.PosTransaction').condition('transactionId','in',restricted).deleteAll()
 ec.entity.find('zenith.erp.pos.PosSession').condition('sessionId','in',restrictedSessions).deleteAll()

 // Legacy offline credits keep the canonical POSCUST_<org>_<phone> receivable, including old shared-walk-in references.
 def walkin='WALKIN_POS_QA_A', phone='0000000233'
 if (!ec.entity.find('mantle.party.Party').condition('partyId',walkin).one()) {
  good('create#mantle.party.Party',[partyId:walkin,partyTypeEnumId:'PtyOrganization',ownerPartyId:'POS_QA_A'])
  good('create#mantle.party.Organization',[partyId:walkin,organizationName:'Walk-in Customer'])
  good('create#mantle.party.PartyRole',[partyId:walkin,roleTypeId:'Customer'])
 }
 def priorWalkinPhones=ec.entity.find('mantle.party.contact.PartyContactMech').condition('partyId',walkin).count()
 def sale={ party -> [version:2,offlineId:'OFL-'+UUID.randomUUID(),checkoutAttemptId:UUID.randomUUID().toString(),terminalId:'POS_QA_A_TERM1',sessionId:sessionId,
  organizationPartyId:'POS_QA_A',userId:'POS_QA_MANAGER',ts:ec.user.nowTimestamp.toInstant().toString(),mode:'RETAIL',taxOn:'N',taxAmount:0,total:100,
  items:[[productId:'POS_QA_A_P18',qty:1,price:100,mode:'RETAIL']],paymentMethod:'Credit',payments:[],change:0,
  customer:[partyId:party,name:'Legacy queued credit',phone:phone]] }
 def raws=[JsonOutput.toJson(sale(null)),JsonOutput.toJson(sale(walkin))]
 raws.each { raw ->
  (1..2).each { good('zenith.pos.PosOfflineServices.import#WorkspaceSale',[terminalId:'POS_QA_A_TERM1',sale:new JsonSlurper().parseText(raw)]) }
 }
 def queued=ec.entity.find('zenith.erp.pos.PosTransaction').condition('organizationPartyId','POS_QA_A').condition('customerPhone',phone).condition('statusId','PtCompleted').list()
 assert queued.size()==2 && queued.every { it.customerPartyId=='POSCUST_POS_QA_A_'+phone }
 assert ec.entity.find('mantle.party.contact.PartyContactMech').condition('partyId',walkin).count()==priorWalkinPhones
 println 'PASS: concurrent exactly-once collection, invoice-sync/collection race, disjoint-reference rejection, legacy offline no-ID/shared-walk-in imports and replay reuse one canonical receivable.'
} finally {pool.shutdownNow();ec.user.setPreference('ACTIVE_SHOP',previousShop ?: '')}
