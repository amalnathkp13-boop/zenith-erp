const { randomUUID } = require('node:crypto');
const { spawn } = require('node:child_process');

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

  // Invoice sync holds a foreign-key share lock on the org's Party row while it inserts an invoice. Checkout must
  // not wait for that row: it already holds the product the sync needs next, which is a 40P01 deadlock.
  // Holding the same lock from psql makes the race deterministic. Row locks are Postgres-only, so H2 skips this.
  if (!process.env.POS_QA_NATIVE_ROOT) {
   const held = await makeSale();
   const holder = spawn('docker',['compose','-f',process.env.COMPOSE,'exec','-T','db','psql','-U','moqui','-d','moqui','-tAc',
    "SELECT pg_sleep(12) FROM (SELECT party_id FROM party WHERE party_id='POS_QA_A' FOR KEY SHARE) locked"],{stdio:'ignore'});
   const released = new Promise((resolve,reject)=>{holder.on('error',reject);holder.on('exit',resolve);});
   const holding = () => count("SELECT count(*) AS n FROM pg_stat_activity WHERE wait_event='PgSleep' AND query LIKE 'SELECT pg_sleep(12)%'")===1;
   for (let i=0;i<20&&!holding();i++) await new Promise(r=>setTimeout(r,200));
   check('the invoice-style Party lock is held',holding());
   const during = await sync([held]);
   check('checkout finishes while an invoice holds the org Party row',during.body.syncedIds.includes(held.offlineId)&&holding(),during);
   const number = q(`SELECT transaction_number FROM pos_transaction WHERE transaction_id='${held.sourceTransactionId}'`)[0].transaction_number;
   check('that bill used the daily series, the path that takes the org lock',/^POS\/\d{8}\/\d{5}$/.test(number),{number});
   check('the lock holder exited cleanly',await released===0);
  }

  // Queues written before Contacts-only interactive credit entry must remain importable on upgrade.
  const phone='9'+String(Date.now()).slice(-9);
  const legacy=await makeSale({paymentMethod:'Credit',payments:[],customer:{name:'Legacy queued credit',phone}});
  const imported=await sync([legacy]);
  check('legacy credit without a Contacts party id imports automatically',imported.body.syncedIds.includes(legacy.offlineId),imported);
  const creditRows=()=>q(`SELECT transaction_id,customer_party_id FROM pos_transaction WHERE session_id='${sessionId}' AND is_credit='Y' AND status_id='PtCompleted'`);
  check('legacy queued credit reuses the canonical phone-based receivable',creditRows().length===1&&creditRows()[0].customer_party_id===`POSCUST_POS_QA_A_${phone}`,creditRows());
  const legacyReplay=await sync([legacy]);
  check('legacy credit replay is acknowledged without duplicating the bill',legacyReplay.body.syncedIds.includes(legacy.offlineId)&&creditRows().length===1,legacyReplay);

  // 3. Two offline sales sharing one checkoutAttemptId in a single batch: the POS_CHECKOUT_ATTEMPT unique
  //    index lets only the first create a bill; the second is a different offlineId claiming an id another
  //    bill already owns, so the server rejects it as "belongs to another bill" (not acked, retained for
  //    review) — exactly-once with no double bill. This exercises the conflict-rejection path at runtime.
  const shared = randomUUID();
  const dupA = await makeSale({checkoutAttemptId:shared}), dupB = await makeSale({checkoutAttemptId:shared});
  const payBeforeDup = payCount(), compBeforeDup = completedCount();
  const dup = await sync([dupA,dupB]);
  check('a shared checkoutAttemptId acks the first sale and rejects the second as a conflict',dup.status===200&&
   dup.body.syncedIds.includes(dupA.offlineId)&&!dup.body.syncedIds.includes(dupB.offlineId)&&
   (dup.body.failures||[]).some(f=>/another bill/i.test(f.error||'')),dup);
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

// Standalone mode: `node verify-offline-sync-resilience.cjs` runs this test against the already-seeded
// disposable POS_QA_A stack. verify-runtime.cjs's initialize (which seeds the fixtures) runs earlier in the
// pos CI step; this runs as its own process so an unrelated flaky test in the main suite cannot abort it.
// It deliberately does NOT call PosQaAcceptance/initialize (that is one-time per stack).
if (require.main === module) {
  const fs=require('fs'), path=require('path'), cp=require('child_process'), {chromium}=require('playwright');
  const base=process.env.POS_QA_BASE||'http://127.0.0.1:18084';
  if(!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(base)) throw Error('Disposable loopback required');
  const out=process.env.POS_QA_OUT||path.resolve(__dirname,'../../../../../pos-runtime/verified'); fs.mkdirSync(out,{recursive:true});
  let probeClasses; if(process.env.POS_QA_NATIVE_ROOT){probeClasses=path.join(out,'db-probe-resil');fs.mkdirSync(probeClasses,{recursive:true});cp.execFileSync(path.join(path.dirname(process.env.POS_QA_JAVA),'javac.exe'),['-d',probeClasses,path.join(__dirname,'PosDbProbe.java')],{windowsHide:true,timeout:30000});}
  const report={checks:0,failures:[]};
  const check=(name,ok,evidence={})=>{report.checks++;if(!ok){report.failures.push(name);throw Error(name+': '+JSON.stringify(evidence));}};
  const q=(sql)=>{if(!/^SELECT /i.test(sql))throw Error('Read-only SQL required');if(process.env.POS_QA_NATIVE_ROOT){return JSON.parse(cp.execFileSync(process.env.POS_QA_JAVA,['--class-path',path.join(process.env.POS_QA_NATIVE_ROOT,'WEB-INF/lib/h2-2.4.240.jar')+path.delimiter+probeClasses,'PosDbProbe'],{input:sql,encoding:'utf8',windowsHide:true,timeout:30000,env:{...process.env,POS_QA_DB_URL:process.env.POS_QA_DB_URL||'jdbc:h2:tcp://127.0.0.1:19096/mem:pos-qa;IFEXISTS=TRUE'}}));}const db=cp.execFileSync('docker',['compose','-f',process.env.COMPOSE,'ps','-q','db'],{encoding:'utf8'}).trim();if(!db)throw Error('Disposable CI DB missing');return JSON.parse(cp.execFileSync('docker',['exec',db,'psql','-U','moqui','-d','moqui','-tAc',`SELECT coalesce(json_agg(x),'[]') FROM (${sql}) x`],{encoding:'utf8',timeout:30000}));};
  (async()=>{
    const browser=await chromium.launch({executablePath:process.env.POS_QA_CHROME||process.env.PUPPETEER_EXECUTABLE_PATH,headless:true});
    try{
      const c=await browser.newContext({viewport:{width:1366,height:768}});
      const r=await c.request.get(base+'/apps/zenith/pos/Dashboard',{headers:{Authorization:'Basic '+Buffer.from('pos.qa:moqui').toString('base64')}});
      const p=await c.newPage(); await p.goto(base+'/apps/zenith/pos/Terminal');
      const t=await p.locator('[name=moquiSessionToken]').first().inputValue();
      check('pos.qa authenticated POS access',r.status()===200,{status:r.status()});
      const a={c,p,t};
      const post=async(screen,transition,params={},actor=a,csrf=true,shell='apps')=>actor.c.request.post(`${base}/${shell}/zenith/pos/${screen}/${transition}`,{form:{...(csrf?{moquiSessionToken:actor.t}:{}),...params},maxRedirects:0});
      const invoke=async(op,params={},reject=false,actor=a)=>{const resp=await post('PosQaAcceptance','invoke',{op,...params},actor);let bd;try{bd=await resp.json()}catch{bd={errors:[(await resp.text()).slice(0,160)]}}check(op+(reject?' rejected':' succeeded'),reject?(resp.status()===403||bd.errors?.length>0):resp.status()===200&&!bd.errors?.length,{status:resp.status(),...bd});return bd.result||{};};
      await module.exports({a,base,check,q,invoke,post});
      console.log('offline-sync-resilience standalone: '+report.checks+' checks passed');
    } finally { await browser.close(); }
  })().catch(e=>{console.error((e&&e.stack)||String(e));process.exit(1);});
}
