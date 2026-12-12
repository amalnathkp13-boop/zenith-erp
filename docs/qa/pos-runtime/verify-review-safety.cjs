// Run last: registered server-side review regressions use only disposable synthetic fixtures.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {request}=require('playwright');
const base=process.env.POS_QA_BASE;
assert(/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(base||''),'Disposable loopback runtime required');
const qaRoot=path.dirname(__dirname),cases=[];
for(const entry of fs.readdirSync(qaRoot,{withFileTypes:true}).filter(entry=>entry.isDirectory()&&entry.name.startsWith('pos-'))){
 for(const name of fs.readdirSync(path.join(qaRoot,entry.name)).filter(name=>/^verify-.*\.groovy$/.test(name))){
  const file=path.join(qaRoot,entry.name,name),action=fs.readFileSync(file,'utf8').match(/^\/\/ qa-transition: (verify[A-Za-z0-9]+)\s*$/m)?.[1];
  if(action)cases.push({file:path.relative(qaRoot,file),action});
 }
}
assert(cases.length,'At least one review regression must be registered');
(async()=>{
 const api=await request.newContext(),results=[];
 try {
  const login=await api.get(base+'/apps/zenith/pos/Terminal',{headers:{Authorization:'Basic '+Buffer.from('pos.qa:moqui').toString('base64')}});
  assert.equal(login.status(),200,'Synthetic POS account authenticated');
  const text=await login.text(),token=login.headers().moquisessiontoken || text.match(/name="moquiSessionToken"[^>]*value="([^"]+)"/)?.[1];
  assert(token,'Session CSRF token available');
  for(const test of cases.sort((a,b)=>a.action.localeCompare(b.action))){
   const response=await api.post(base+'/apps/zenith/pos/PosQaAcceptance/'+test.action,{form:{moquiSessionToken:token},timeout:120000});
   assert.equal(response.status(),200,test.action+' completed');
   assert.equal((await response.json()).passed,true,test.action+' passed');
   results.push({...test,passed:true});console.log('PASS '+test.action);
  }
 } finally {
  await api.dispose();
  if(process.env.POS_QA_OUT)fs.writeFileSync(path.join(process.env.POS_QA_OUT,'review-safety.json'),JSON.stringify({productionAccess:false,results},null,2));
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
