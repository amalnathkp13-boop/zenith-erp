// Last POS CI regression: its explicitly synthetic completed-bill fixtures live only until container teardown.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {request}=require('playwright');
const base=process.env.POS_QA_BASE;
assert(/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(base||''),'Disposable loopback runtime required');
(async()=>{
 const api=await request.newContext();
 try {
  const login=await api.get(base+'/apps/zenith/pos/Terminal',{headers:{Authorization:'Basic '+Buffer.from('pos.qa:moqui').toString('base64')}});
  assert.equal(login.status(),200,'Synthetic POS account authenticated');
  const text=await login.text();
  const token=login.headers().moquisessiontoken || text.match(/name="moquiSessionToken"[^>]*value="([^"]+)"/)?.[1];
  assert(token,'Session CSRF token available');
  const response=await api.post(base+'/apps/zenith/pos/PosQaAcceptance/verifyCreditLocking',{form:{moquiSessionToken:token},timeout:120000});
  assert.equal(response.status(),200,'Concurrent credit regression completed');
  assert.equal((await response.json()).passed,true,'Invoice-sync race, retries, terminal scope and legacy queues passed');
  if(process.env.POS_QA_OUT) fs.writeFileSync(path.join(process.env.POS_QA_OUT,'credit-locking.json'),JSON.stringify({passed:true,productionAccess:false,checks:['invoice-sync collection race','concurrent exactly-once replay','disjoint-reference rejection','terminal isolation','legacy no-ID and walk-in queue import/replay']},null,2));
  console.log('PASS POS credit concurrency, terminal isolation and legacy queue regressions');
 } finally {await api.dispose();}
})().catch(error=>{console.error(error);process.exitCode=1;});
