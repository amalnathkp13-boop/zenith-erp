// Disposable loopback database only. Synthetic codes exercise ranking and the real cart boundary.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),{chromium}=require('playwright');
const base=process.env.POS_QA_BASE||'http://127.0.0.1:8081';
assert.match(base,/^http:\/\/(127\.0\.0\.1|localhost):\d+$/);
const out=process.env.POS_QA_OUT||path.resolve('output/code-search');fs.mkdirSync(out,{recursive:true});
const checks=[];
function check(name,ok){checks.push({name,passed:!!ok});console.log((ok?'PASS ':'FAIL ')+name);}
function q(sql){assert.match(sql,/^SELECT /);const db=cp.execFileSync('docker',['compose','-f',process.env.COMPOSE,'ps','-q','db'],{encoding:'utf8'}).trim();assert.ok(db);
 return JSON.parse(cp.execFileSync('docker',['exec',db,'psql','-U','moqui','-d','moqui','-tAc',`SELECT coalesce(json_agg(x),'[]') FROM (${sql}) x`],{encoding:'utf8'}));}
(async()=>{
 const browser=await chromium.launch({headless:process.env.POS_QA_HEADED!=='true',executablePath:process.env.POS_QA_CHROME});
 try{
  const bootstrap=await browser.newContext();await bootstrap.request.get(base+'/apps/zenith/Contacts/Customers',{headers:{Authorization:'Basic '+Buffer.from('john.doe:moqui').toString('base64')}});
  const bp=await bootstrap.newPage();await bp.goto(base+'/apps/zenith/Contacts/Customers',{waitUntil:'domcontentloaded'});const bt=await bp.locator('[name=moquiSessionToken]').first().inputValue();
  if(process.env.POS_QA_SKIP_INITIALIZE!=='true')assert.equal((await (await bootstrap.request.post(base+'/apps/zenith/pos/PosQaAcceptance/initialize',{form:{moquiSessionToken:bt}})).json()).initialized,true);await bootstrap.close();
  const ctx=await browser.newContext({viewport:{width:1440,height:1000},serviceWorkers:'block'});
  await ctx.route('**/qz-tray@*/qz-tray.js',route=>route.fulfill({contentType:'text/javascript',body:'/* no printer */'}));
  await ctx.request.get(base+'/apps/zenith/pos/Terminal',{headers:{Authorization:'Basic '+Buffer.from('pos.qa:moqui').toString('base64')}});
  const page=await ctx.newPage();await page.goto(base+'/apps/zenith/pos/Terminal',{waitUntil:'domcontentloaded'});const token=await page.locator('[name=moquiSessionToken]').first().inputValue();
  async function post(screen,transition,params={},shell='apps'){const r=await ctx.request.post(`${base}/${shell}/zenith/pos/${screen}/${transition}`,{form:{moquiSessionToken:token,...params}});assert.equal(r.status(),200);return r.json();}
  const invoke=async(op,params={})=>{const b=await post('PosQaAcceptance','invoke',{op,...params});assert.ok(!b.errors?.length,JSON.stringify(b));return b.result||{};};
  assert.equal((await post('PosQaAcceptance','seedCodeSearch')).seeded,true);
  const sessionId=(await invoke('open',{terminalId:'POS_QA_A_TERM1',openingCash:'0'})).sessionId;
  const immutable=()=>JSON.stringify(q('SELECT product_id,pseudo_id,product_name,mrp_amount FROM product ORDER BY product_id'));
  const before=immutable();
  for(const shell of ['apps','qapps']){
   for(const [code,id] of [['0','ZERO'],['00','PADDED'],['00m','ALPHANUM'],['11','ELEVEN'],['7','ALIAS']]){
    const rows=await post('Terminal','lookupProducts',{term:code,salesModeId:'RETAIL'},shell);
    check(shell+' exact code '+code+' ranks first',rows[0]?.productId==='CODE_QA_'+id);
   }
   for(const term of ['0','7']){
    let offset=0,ids=[],more=true;
    while(more){const b=await post('Terminal','productGrid',{sessionId,salesModeId:'RETAIL',searchTerm:term,productOffset:String(offset)},shell);assert.ok(b.success);ids.push(...b.products.map(p=>p.productId));more=b.hasMore;assert.ok(b.nextOffset>offset||!more);offset=b.nextOffset;}
    check(shell+' exact tier precedes all name matches for '+term,ids[0]==='CODE_QA_'+(term==='0'?'ZERO':'ALIAS'));
    check(shell+' paging keeps every name-prefix product exactly once for '+term,new Set(ids).size===ids.length&&Array.from({length:70},(_,i)=>'CODE_QA_'+term+'_'+(i+1)).every(id=>ids.includes(id)));
   }
   check(shell+' foreign products never enter search',!(await post('Terminal','lookupProducts',{term:'0'},shell)).some(p=>p.productId==='CODE_QA_FOREIGN'));
  }
  for(const [code,id] of [['0','ZERO'],['00','PADDED'],['00m','ALPHANUM'],['11','ELEVEN'],['7','ALIAS']]){
   const b=await post('Terminal','ajaxCart',{sessionId,action:'scanAdd',cartSearch:code,salesModeId:'RETAIL',taxOn:'N',newCart:'Y'});
   check('exact entry '+code+' adds only its product',b.success&&b.items?.length===1&&b.items[0].pid==='CODE_QA_'+id);
   if(b.transactionId)await invoke('void',{transactionId:b.transactionId});
  }
  const tx=(await invoke('cart',{sessionId,newCart:'Y'})).transactionId;
  const lines=()=>q(`SELECT product_id,quantity FROM pos_transaction_item WHERE transaction_id='${tx}' ORDER BY item_seq_id`);
  const empty=JSON.stringify(lines());
  for(const code of ['SYN_DUP','SYN_DISABLED','SYN_FUTURE','SYN_EXPIRED','0. Sample','00x']){
   const b=await post('Terminal','ajaxCart',{sessionId,transactionId:tx,action:'scanAdd',cartSearch:code,salesModeId:'RETAIL',taxOn:'N'});
   check('ambiguous, unavailable or partial code '+code+' cannot add a product',b.success===false&&JSON.stringify(lines())===empty);
  }
  if(process.env.POS_CODE_BASELINE!=='true'){
   await page.goto(base+'/apps/zenith/pos/Terminal?sessionId='+sessionId+'&transactionId='+tx);
   await page.waitForFunction(()=>typeof window._posScan==='function');
   const field=page.locator('#cartInlineSearch');
   for(const code of ['0','00','00m','11']){
    await field.fill(code);
    const response=page.waitForResponse(r=>r.url().includes('/ajaxCart')&&new URLSearchParams(r.request().postData()||'').get('action')==='scanAdd');
    await field.press('Enter');assert.ok((await (await response).json()).success);
   }
   // The server answers just before it commits, so give the last line a moment to reach the database.
   const wanted=JSON.stringify(['ZERO','PADDED','ALPHANUM','ELEVEN'].map(x=>'CODE_QA_'+x).sort()),saved=()=>JSON.stringify(lines().map(x=>x.product_id).sort());
   let persisted=saved();for(let i=0;i<20&&persisted!==wanted;i++){await page.waitForTimeout(250);persisted=saved();}
   check('browser Enter persists four distinct literal codes',persisted===wanted);
   await field.fill('0');await page.waitForFunction(()=>document.querySelector('.cart-dd-item')?.dataset.pid==='CODE_QA_ZERO');
   await page.screenshot({path:path.join(out,'exact-code-search.png')});
  }
  check('search and entry preserve catalog codes and prices',immutable()===before);
  await invoke('void',{transactionId:tx});await invoke('close',{sessionId,closingCash:'0'});await ctx.close();
 }finally{await browser.close();fs.writeFileSync(path.join(out,'code-search.json'),JSON.stringify(checks,null,2));}
 assert.ok(checks.every(x=>x.passed),'See failed checks');
})().catch(e=>{console.error(e);process.exitCode=1;});
