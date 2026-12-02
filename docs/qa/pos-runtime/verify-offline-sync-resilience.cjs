const { randomUUID } = require('node:crypto');

// Issue #323: offline sync must never 500, must stay exactly-once, and must converge on big backlogs.
// CI-deferred: needs the live throwaway-tenant stack (POS_QA_A). Same harness contract as verify-offline-auto-reconcile.cjs.
// `q` is read-only (SELECT only); every fixture below uses the invoke()/sync() POS actions, never a raw SQL write.
module.exports = async function ({a, base, check, q, invoke, post}) {
 const suffix = randomUUID().slice(0,8);
 const terminalId = 'QA_RESIL_'+suffix;
 const product = 'POS_QA_A_P18';
 const mode = 'RETAIL';
 await post('PosTerminals','createTerminal',{terminalId,terminalName:'Disposable sync resilience counter',
  organizationPartyId:'POS_QA_A',facilityId:'POS_QA_A_FAC',stateCode:'33',isActive:'Y'});
 const {sessionId} = await invoke('open',{terminalId,openingCash:'0'});
 const count = (sql) => Number(q(sql)[0].n);
 const txnCount = () => count(`SELECT count(*) AS n FROM pos_transaction WHERE session_id='${sessionId}'`);
 const completedCount = () => count(`SELECT count(*) AS n FROM pos_transaction WHERE session_id='${sessionId}' AND status_id='PtCompleted'`);
 const payCount = () => count(`SELECT count(*) AS n FROM pos_payment p JOIN pos_transaction t ON t.transaction_id=p.transaction_id WHERE t.session_id='${sessionId}'`);
 const line = {productId:product,qty:1,price:100,mode};

 async function makeSale(opts={}) {
  const {transactionId} = await invoke('cart',{sessionId,reuseOpenCart:false});
  await invoke('add',{transactionId,productId:product,quantity:'1',salesModeId:mode,taxOn:'N'});
  const snap = await (await post('Terminal','ajaxCart',{action:'refresh',sessionId,transactionId,taxOn:'N'})).json();
  return {version:2,offlineId:'OFL-'+randomUUID(),checkoutAttemptId:randomUUID(),terminalId,sessionId,organizationPartyId:'POS_QA_A',
   userId:'POS_QA_MANAGER',ts:new Date().toISOString(),mode,taxOn:'N',taxAmount:0,total:100,items:[line],paymentMethod:'Cash',
   payments:[{method:'Cash',amount:100}],change:0,sourceTransactionId:transactionId,sourceRevision:snap.sourceRevision,...opts};
 }
 async function sync(sales, tid=terminalId) {
  const response = await a.c.request.post(`${base}/apps/zenith/pos/Terminal/syncOfflineTransactions`,{
   data:{terminalId:tid,moquiSessionToken:a.t,transactions:sales.map(s=>typeof s==='string'?s:JSON.stringify(s))}});
  return {status:response.status(),body:await response.json().catch(()=>null)};
 }

 try {
  // 1. Forced error (missing terminal, garbage payload): HTTP 200 + structured body, nothing acked.
  const forced = await sync(['not-json{'], '');
  check('endpoint returns 200 with structured JSON on a forced error',forced.status===200&&forced.body&&
   Array.isArray(forced.body.syncedIds)&&forced.body.syncedIds.length===0&&'failedCount' in forced.body,forced);
  const garbage = await sync(['not-json{']);
  check('a malformed sale is a per-sale failure, never a 500 or an ack',garbage.status===200&&garbage.body.failedCount===1&&!garbage.body.syncedIds.length,garbage);

  // 2. Replay of an already-synced batch re-acks with no duplicate bill or payment.
  const s1 = await makeSale(), s2 = await makeSale();
  const first = await sync([s1,s2]);
  check('first sync acks both sales',first.status===200&&first.body.syncedIds.length===2,first);
  const tBefore = txnCount(), pBefore = payCount(), cBefore = completedCount();
  const replay = await sync([s1,s2]);
  check('replay re-acks the same ids',replay.status===200&&replay.body.syncedIds.length===2&&
   [s1.offlineId,s2.offlineId].every(id=>replay.body.syncedIds.includes(id)),replay);
  check('replay creates no duplicate PosTransaction or PosPayment',txnCount()===tBefore&&payCount()===pBefore&&completedCount()===cBefore);

  // 3. Two offline sales sharing one checkoutAttemptId in a single batch collapse to exactly one completed
  //    bill (the POS_CHECKOUT_ATTEMPT unique index) while both are acked. (The voided-owner "belongs to
  //    another bill" path needs a non-PtCompleted bill owning the id, which the read-only harness q() cannot
  //    set up; it stays covered by the #325 code review, deferred to a QA write-op follow-up.)
  const shared = randomUUID();
  const dupA = await makeSale({checkoutAttemptId:shared}), dupB = await makeSale({checkoutAttemptId:shared});
  const payBeforeDup = payCount(), compBeforeDup = completedCount();
  const dup = await sync([dupA,dupB]);
  check('both offline sales sharing a checkoutAttemptId are acked',dup.status===200&&
   [dupA.offlineId,dupB.offlineId].every(id=>dup.body.syncedIds.includes(id)),dup);
  check('a shared checkoutAttemptId creates exactly one completed bill and one payment',
   completedCount()===compBeforeDup+1&&payCount()===payBeforeDup+1,{compBeforeDup,payBeforeDup,completed:completedCount(),paid:payCount()});

  // 4. Large backlog: returns inside the 20s client timeout with partial acks + more:true; draining converges exactly-once.
  const backlog = [];
  for (let i=0;i<30;i++) backlog.push(await makeSale());
  const completedBefore = completedCount();
  const t0 = Date.now();
  const part = await sync(backlog);
  check('30-sale backlog answers within the client timeout',part.status===200&&Date.now()-t0<20000,{ms:Date.now()-t0});
  check('backlog call is capped (<=8) and flags more',part.body.syncedIds.length>0&&part.body.syncedIds.length<=8&&part.body.more===true,part);
  const acked = new Set(part.body.syncedIds);
  for (let guard=0; acked.size<backlog.length && guard<10; guard++) {
   const rest = await sync(backlog.filter(s=>!acked.has(s.offlineId)));
   rest.body.syncedIds.forEach(id=>acked.add(id));
  }
  check('draining the backlog acks every sale exactly once',acked.size===30&&completedCount()===completedBefore+30);
 } finally {
  const summary = await (await post('Terminal','ajaxCart',{action:'sessionSummary',sessionId})).json();
  await invoke('close',{sessionId,closingCash:String(summary.expectedCash||0)});
 }
};
