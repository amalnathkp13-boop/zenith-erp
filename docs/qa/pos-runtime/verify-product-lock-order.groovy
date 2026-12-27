// qa-transition: verifyProductLockOrder
// Run in an initialized disposable Moqui factory with POS fixture/types loaded. Never a live tenant.
// Every POS transaction that touches several products must lock them in product ID order; otherwise two bills
// with the same products in opposite cart order can deadlock (Postgres 40P01) and one of them fails.
import org.moqui.Moqui
import groovy.json.JsonOutput
import java.util.concurrent.*
assert System.getProperty('pos.qa.disposable')=='true'
def factory=Moqui.getExecutionContextFactory(), ec=factory.getExecutionContext()
assert ec.user.username=='pos.qa' && ec.user.getPreference('ACTIVE_ORGANIZATION')=='POS_QA_A'
def org='POS_QA_A', fac='POS_QA_A_FAC', tag='LO'+Long.toString(System.currentTimeMillis(),36).toUpperCase()
def previousShop=ec.user.getPreference('ACTIVE_SHOP')
ec.user.setPreference('ACTIVE_SHOP',fac)
def tx={ Closure action -> def began=ec.transaction.begin(60)
 try { def result=action(); ec.transaction.commit(began); result } catch(Throwable t) { ec.transaction.rollback(began,'QA failure',t); throw t } }
def make={ name,values -> tx { ec.entity.makeValue(name).setAll(values).createOrUpdate() } }
def makeNew={ name,values -> tx { ec.entity.makeValue(name).setAll(values).setSequencedIdPrimary().create() } }
def bill={ id -> ec.entity.find('zenith.erp.pos.PosTransaction').condition('transactionId',id).useCache(false).one() }
def posLines={ id -> ec.entity.find('zenith.erp.pos.PosTransactionItem').condition('transactionId',id).orderBy('itemSeqId').list() }
def invoiceLines={ id -> ec.entity.find('mantle.account.invoice.InvoiceItem').condition('invoiceId',id).orderBy('invoiceItemSeqId').list() }

// Two synthetic tracked products. FIRST sorts before LAST; every bill below puts LAST first in the cart.
def FIRST=tag+'_A', LAST=tag+'_B', cost=[(FIRST):100G,(LAST):30G], opening=500G
cost.each { id,price ->
 make('mantle.product.Product',[productId:id,pseudoId:id,productName:'Synthetic lock order '+id,productTypeEnumId:'PtAsset',
  ownerPartyId:org,amountUomId:'OTH_ea',mrpAmount:price,gstSlabId:'GST_0',inventoryTracked:'Y'])
 make('mantle.product.ProductPrice',[productPriceId:id+'_SELLING',productId:id,vendorPartyId:org,priceTypeEnumId:'PptList',
  price:price,priceUomId:'INR',fromDate:java.sql.Timestamp.valueOf('2020-01-01 00:00:00'),sellingPriceReady:'Y'])
 make('mantle.product.asset.Asset',[assetId:id,assetTypeEnumId:'AstTpInventory',statusId:'AstAvailable',ownerPartyId:org,productId:id,
  facilityId:fac,hasQuantity:'Y',quantityOnHandTotal:opening,availableToPromiseTotal:opening])
}
def terminals=[tag+'_T1',tag+'_T2',tag+'_T3']
def sessions=terminals.collect { terminal ->
 make('zenith.erp.pos.PosTerminal',[terminalId:terminal,organizationPartyId:org,terminalName:'Synthetic lock order '+terminal,
  facilityId:fac,regionGeoId:'33',stateCode:'33',countryGeoId:'IND',isActive:'Y'])
 make('zenith.erp.pos.PosSession',[sessionId:terminal,terminalId:terminal,organizationPartyId:org,operatorPartyId:'POS_QA_MANAGER',
  openDate:ec.user.nowTimestamp,lastActivityDate:ec.user.nowTimestamp,idleAutoClose:'N',openingCash:0G,totalSales:0G,totalReturns:0G,
  totalTransactions:0,statusId:'PsOpen'])
 terminal
}
def cart=[LAST,FIRST], total=130G
def pool=Executors.newCachedThreadPool()
def background={ Closure action -> pool.submit({ ->
 def worker=factory.getExecutionContext()
 try { assert worker.user.loginUser('pos.qa','moqui'):worker.message.errorsString; action(worker) }
 finally { Moqui.destroyActiveExecutionContext() }
} as Callable) }
def call={ worker,name,values ->
 def result=worker.service.sync().name(name).parameters(values).disableAuthz().call()
 assert !worker.message.hasError():name+': '+worker.message.errorsString
 result
}
def sql={ worker,text -> def s=worker.entity.getConnection('transactional').createStatement()
 try { def r=s.executeQuery(text);r.next();r.getObject(1) } finally { s.close() } }
def deadlocks={ tx { sql(ec,'SELECT deadlocks FROM pg_stat_database WHERE datname=current_database()') as long } }
def waitFor={ String what,Closure<Boolean> ready -> long end=System.currentTimeMillis()+30000L
 while(!ready()) { assert System.currentTimeMillis()<end:'Timed out: '+what; Thread.sleep(50) } }
// Idempotent: waits for a running background sync, and covers imports whose background sync started before they committed.
def invoiced={ id,worker=ec -> call(worker,'zenith.pos.PosSyncServices.sync#PosTransactionInvoice',[transactionId:id]).invoiceId }

def sold=0, bills=[]
// Completed two-line bill that no worker has synced yet.
def completedBill={ String posted ->
 def id=makeNew('zenith.erp.pos.PosTransaction',[organizationPartyId:org,sessionId:sessions[0],transactionType:'Sale',
  statusId:'PtCompleted',entryDate:ec.user.nowTimestamp,completedDate:ec.user.nowTimestamp,subtotal:total,totalTaxAmount:0G,grandTotal:total,
  payableAmount:total,paidAmount:total,changeAmount:0G,additionalFee:0G,discountTotal:0G,roundOff:0G,stockPosted:posted,
  transactionNumber:tag+'-'+UUID.randomUUID()]).transactionId
 cart.eachWithIndex { product,i -> make('zenith.erp.pos.PosTransactionItem',[transactionId:id,itemSeqId:String.format('%05d',i+1),productId:product,
  productName:'Synthetic lock order '+product,quantity:1G,unitPrice:cost[product],taxableAmount:cost[product],totalTaxAmount:0G,lineTotal:cost[product]]) }
 id
}
def offlineSale={ String session -> [offlineId:tag+'-'+UUID.randomUUID(),terminalId:session,sessionId:session,organizationPartyId:org,
 taxOn:'N',total:total,paymentMethod:'Card',items:cart.collect { [productId:it,qty:1,price:cost[it]] }] }
def offlineBill={ sale -> ec.entity.find('zenith.erp.pos.PosOfflineTransaction').condition('terminalId',sale.terminalId).list()
 .find { it.transactionDataJson.contains(sale.offlineId) }.createdTransactionId }

// Hold FIRST (or the shop row, which stock transfers lock before products), run the path until it waits,
// then prove it is not already holding LAST.
def failures=[]
def ordered={ String name,boolean shopFirst=false,Closure path ->
 def held=new CountDownLatch(1), release=new CountDownLatch(1)
 def holder=background { worker -> def began=worker.transaction.begin(60)
  try { sql(worker,shopFirst ? "SELECT facility_id FROM facility WHERE facility_id='${fac}' FOR UPDATE" : "SELECT product_id FROM product WHERE product_id='${FIRST}' FOR UPDATE"); held.countDown(); release.await(50,TimeUnit.SECONDS) }
  finally { worker.transaction.commit(began) } }
 def running=null
 try {
  assert held.await(20,TimeUnit.SECONDS)
  running=background(path)
  def began=ec.transaction.begin(60)
  try {
   waitFor(name+' reaches the held product') {
    if(running.isDone()) running.get()
    assert !running.isDone():name+' never waited'
    (sql(ec,"SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock'") as int)>0
   }
   def free=sql(ec,"SELECT count(*) FROM (SELECT 1 FROM product WHERE product_id='${LAST}' FOR UPDATE SKIP LOCKED) x") as int
   println((free ? 'PASS: ' : 'RED: ')+name+(free ? ' waits' : ' holds a later product while waiting')+(shopFirst ? ' for the shop' : ' for the first product'))
   if(!free) failures << name
  } finally { ec.transaction.rollback(began,'lock probe',null) }
 } finally { release.countDown() }
 holder.get(60,TimeUnit.SECONDS)
 running.get(60,TimeUnit.SECONDS)
}
try {
 long before=deadlocks()
 // Invoice sync, including older sales whose stock is still posted by the sync.
 def synced=completedBill('Y'), legacy=completedBill(null)
 [['invoice sync',synced],['invoice sync posting older stock',legacy]].each { name,id ->
  ordered(name) { worker -> call(worker,'zenith.pos.PosSyncServices.sync#PosTransactionInvoice',[transactionId:id]) }
  bills << id
 }
 sold++
 def saleV1=offlineSale(sessions[0])
 ordered('offline sale import') { worker -> call(worker,'zenith.pos.PosServices.import#OfflinePosSale',[terminalId:sessions[0],saleJson:JsonOutput.toJson(saleV1)]) }
 bills << offlineBill(saleV1); sold++
 def saleV2=offlineSale(sessions[0])+[version:2,checkoutAttemptId:UUID.randomUUID().toString(),userId:'POS_QA_MANAGER',ts:ec.user.nowTimestamp.toInstant().toString(),
  mode:'RETAIL',taxAmount:0,change:0,payments:[[method:'Card',amount:total]],items:cart.collect { [productId:it,qty:1,price:cost[it],mode:'RETAIL'] }]
 ordered('offline workspace import') { worker -> call(worker,'zenith.pos.PosServices.import#OfflinePosSale',[terminalId:sessions[0],saleJson:JsonOutput.toJson(saleV2)]) }
 bills << offlineBill(saleV2); sold++
 bills.each { invoiced(it) }

 // Older held bills are rebuilt line by line.
 def heldId=makeNew('zenith.erp.pos.PosHeldTransaction',[sessionId:sessions[0],holdTime:ec.user.nowTimestamp,statusId:'PhHeld',
  itemsJson:JsonOutput.toJson(cart.collect { [productId:it,quantity:1,unitPrice:cost[it],taxOn:'N'] })]).heldId
 def recalled
 ordered('held bill recall') { worker -> recalled=call(worker,'zenith.pos.PosServices.recall#Transaction',[heldId:heldId,sessionId:sessions[0]]).transactionId }
 assert posLines(recalled)*.productId==cart
 call(ec,'zenith.pos.PosServices.void#PosTransaction',[transactionId:recalled])

 def ticket={ session -> makeNew('zenith.erp.pos.KitchenOrderTicket',[organizationPartyId:org,facilityId:fac,terminalId:session,
  kotNumber:tag,kotDate:ec.user.nowTimestamp,statusId:'KotServed',orderReceiptJson:JsonOutput.toJson([bill:[taxOn:'N'],
   summary:[total:total,additionalFee:0],items:cart.collect { [productId:it,qty:1,rate:cost[it],manualPrice:'Y'] }])]).kotId }
 def kotId=ticket(sessions[0])
 ordered('kitchen order billing') { worker -> call(worker,'zenith.pos.KotServices.complete#KotBill',[sessionId:sessions[0],kotId:kotId,paymentMethod:'Card']) }
 def kotBill=ec.entity.find('zenith.erp.pos.KitchenOrderTicket').condition('kotId',kotId).useCache(false).one().transactionId
 bills << kotBill; sold++
 invoiced(kotBill)

 // Ticket and return lines share-lock their products too.
 ordered('kitchen ticket') { worker -> call(worker,'zenith.pos.KotServices.create#KitchenOrderTicket',[posTransactionId:synced,
  items:cart.collect { [productId:it,quantity:1G] }]) }
 ordered('return') { worker -> call(worker,'zenith.pos.PosServices.create#PosReturn',[sessionId:sessions[0],
  items:cart.collect { [productId:it,quantity:1G,unitPrice:cost[it]] }]) }

 // Offline kitchen sale: the import only accepts its own billing URL, so give the worker a request that reports it.
 def request=[getRequestURI:{ '/apps/zenith/kot/KotBilling/syncOfflineSale' },getAttribute:{ key -> null },setAttribute:{ key,value -> }] as jakarta.servlet.http.HttpServletRequest
 [false,true].each { shopFirst ->
  if(shopFirst) { def kot=ticket(sessions[2])
   ordered('kitchen order billing',true) { worker -> call(worker,'zenith.pos.KotServices.complete#KotBill',[sessionId:sessions[2],kotId:kot,paymentMethod:'Card']) }
   bills << ec.entity.find('zenith.erp.pos.KitchenOrderTicket').condition('kotId',kot).useCache(false).one().transactionId; sold++; invoiced(bills[-1]) }
  def kotSale=offlineSale(sessions[1])+[version:2,operation:'checkout',userId:'POS_QA_MANAGER',facilityId:fac,ts:System.currentTimeMillis(),orderType:'Take Away',
   taxAmount:0,change:0,payments:[[method:'Card',amount:total]],items:cart.collect { [productId:it,qty:1,price:cost[it]] }]
  ordered('offline kitchen sale import',shopFirst) { worker ->
   worker.@webFacade=[getRequest:{ request }] as org.moqui.context.WebFacade
   try { call(worker,'zenith.pos.KotOfflineServices.import#KotSale',[sessionId:sessions[1],sale:kotSale]) } finally { worker.@webFacade=null }
  }
  def receipt=ec.entity.find('zenith.erp.pos.KotOfflineSaleSync').condition('offlineId',kotSale.offlineId).disableAuthz().one()
  bills << ec.entity.find('zenith.erp.pos.KitchenOrderTicket').condition('kotId',receipt.kotId).useCache(false).one().transactionId
  sold++; invoiced(bills[-1])
 }

 // Same amounts and line order; only the lock order differs from the cart order.
 def number=bill(synced).transactionNumber, invoiceNumber=ec.entity.find('mantle.account.invoice.Invoice').condition('invoiceId',invoiced(synced)).one().gstInvoiceNumber
 def revise={ worker -> def saved=call(worker,'zenith.pos.PosBillRevisionServices.save#BillRevision',[moduleId:'pos',transactionId:synced,
   editReason:'Synthetic lock order edit',editOps:JsonOutput.toJson([[type:'QTY_CHANGE',seq:'00001',newQty:'1.000']])]).revision
  assert saved.success:saved.error }
 ordered('bill edit',revise)
 assert bill(synced).transactionNumber==number && ec.entity.find('mantle.account.invoice.Invoice').condition('invoiceId',invoiced(synced)).useCache(false).one().gstInvoiceNumber==invoiceNumber

 // Load: opposite carts on one terminal while other terminals replay offline sales and bill kitchen orders.
 int workers=3, rounds=(System.getProperty('pos.qa.lock.rounds') ?: '4') as int
 def start=new CountDownLatch(1), errors=new ConcurrentLinkedQueue(), done=new ConcurrentLinkedQueue()
 def runs=(0..<workers).collect { n -> background { worker -> start.await(20,TimeUnit.SECONDS)
  rounds.times { round -> try {
   def lines=(n+round)%2 ? cart : cart.reverse()
   def id=call(worker,'zenith.pos.PosServices.create#PosTransaction',[sessionId:sessions[0],reuseOpenCart:false]).transactionId
   lines.each { call(worker,'zenith.pos.PosServices.add#PosTransactionItem',[transactionId:id,productId:it,quantity:1G,taxOn:'N']) }
   call(worker,'zenith.pos.PosServices.process#PosPayment',[transactionId:id,paymentMethod:'Card',amount:total])
   call(worker,'zenith.pos.PosServices.complete#PosTransaction',[transactionId:id])
   assert posLines(id)*.productId==lines
   done << id
  } catch(Throwable t) { errors << t.message; worker.message.clearAll() } } } }
 runs << background { worker -> start.await(20,TimeUnit.SECONDS)
  rounds.times { try { def sale=offlineSale(sessions[1])
   call(worker,'zenith.pos.PosServices.import#OfflinePosSale',[terminalId:sessions[1],saleJson:JsonOutput.toJson(sale)])
   def id=offlineBill(sale); invoiced(id,worker); done << id
  } catch(Throwable t) { errors << t.message; worker.message.clearAll() } } }
 def tickets=(1..rounds).collect { ticket(sessions[2]) }
 runs << background { worker -> start.await(20,TimeUnit.SECONDS)
  tickets.each { kot -> try {
   call(worker,'zenith.pos.KotServices.complete#KotBill',[sessionId:sessions[2],kotId:kot,paymentMethod:'Card'])
   def id=worker.entity.find('zenith.erp.pos.KitchenOrderTicket').condition('kotId',kot).useCache(false).one().transactionId
   invoiced(id,worker); done << id
  } catch(Throwable t) { errors << t.message; worker.message.clearAll() } } }
 start.countDown()
 runs.each { it.get(300,TimeUnit.SECONDS) }
 done.each { id -> try { invoiced(id) } catch(AssertionError e) { errors << e.message } }
 bills.addAll(done); sold+=done.size()
 Thread.sleep(1500) // pg_stat_database is refreshed about once a second
 long found=deadlocks()-before
 println "Load: ${done.size()} of ${(workers+2)*rounds} bills completed and invoiced, ${errors.size()} errors, ${found} deadlocks"
 errors.take(3).each { println '  '+it.toString().take(300) }
 if(errors || found) failures << 'load'
 assert !failures:'Product lock order failed: '+failures

 bills.each { id ->
  def pos=posLines(id), lines=invoiceLines(invoiced(id)), figures={ rows -> rows.collect { [it.productId,it.quantity,it.taxableAmount,it.totalTaxAmount] } }
  assert figures(lines)==figures(pos) && lines*.amount==pos*.unitPrice && lines*.invoiceItemSeqId==lines*.invoiceItemSeqId.sort(false):id
  def invoice=ec.entity.find('mantle.account.invoice.Invoice').condition('invoiceId',invoiced(id)).useCache(false).one()
  assert invoice.invoiceTotal==total && bill(id).grandTotal==total && invoice.statusId=='InvoiceFinalized':id
 }
 [FIRST,LAST].each { product ->
  assert ec.entity.find('mantle.product.asset.Asset').condition('productId',product).useCache(false).list().sum { it.quantityOnHandTotal }==opening-sold:product
 }
 println 'PASS: product lock order, bill amounts, invoice line order and stock.'
} finally {
 pool.shutdown()
 terminals.each { make('zenith.erp.pos.PosSession',[sessionId:it,statusId:'PsClosed',closeDate:ec.user.nowTimestamp]); make('zenith.erp.pos.PosTerminal',[terminalId:it,isActive:'N']) }
 ec.user.setPreference('ACTIVE_SHOP',previousShop ?: '')
}
