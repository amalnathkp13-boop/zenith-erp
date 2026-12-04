// Real till entry/checkout with a deliberately held catalogue response; never a real tenant.
module.exports=async function({a,base,check,q,invoke,post,out}) {
 const fs=require('node:fs'),path=require('node:path');
 const timings=[];
 for(const shell of ['apps','qapps']) for(const layout of ['normal','advanced']) {
  const label=shell+' '+layout,terminalId='POS_QA_LATENCY_'+Date.now();
  await post('PosTerminals','createTerminal',{terminalId,terminalName:'Disposable latency '+label,
   facilityId:'POS_QA_A_FAC',organizationPartyId:'POS_QA_A',stateCode:'33',isActive:'Y'});
  const {sessionId}=await invoke('open',{terminalId,openingCash:'0'});
  const page=await a.c.newPage();let paymentPosts=0;
  page.on('request',r=>{if(r.method()==='POST'&&/\/(payAndComplete|splitPayAndComplete|completeCredit)$/.test(r.url()))paymentPosts++;});
  async function add(){
   const response=page.waitForResponse(r=>r.url().endsWith('/ajaxCart')&&new URLSearchParams(r.request().postData()||'').get('action')==='addItem');
   await page.evaluate(()=>window._posAjax('POS_QA_A_P18',100,'Disposable POS A P18'));
   const data=await(await response).json();check(label+' product selection persists the draft',data.success===true);
   await page.waitForLoadState('networkidle');return data.transactionId;
  }
  try {
   let terminalUrl=new URL('/apps/zenith/pos/Terminal',base);
   if(shell==='qapps') {
    // Quasar deliberately links billing to the native terminal; do not race its redirect.
    await page.goto(base+'/qapps/zenith/pos/Dashboard',{waitUntil:'networkidle'});
    const href=await page.locator('#zq-subnav a[href*="/Terminal"]').first().getAttribute('href');
    check(label+' uses the registered native billing entry',href.startsWith('/apps/zenith/pos/Terminal'));
    terminalUrl=new URL(href,base);
   }
   terminalUrl.searchParams.set('sessionId',sessionId);terminalUrl.searchParams.set('taxOn','N');
   terminalUrl.searchParams.set('salesModeId','RETAIL');
   await page.goto(terminalUrl.href,{waitUntil:'networkidle'});
   check(label+' opens the native billing terminal',new URL(page.url()).pathname==='/apps/zenith/pos/Terminal');
   await page.locator('.nb-modes summary').click();await page.locator(`[data-pos-layout=${layout}]`).click();
   await page.waitForFunction(()=>typeof window._posAjax==='function'&&window._posOffline?.lookup('POS_QA_A_P18'));
   const tx=await add();
   for(const method of ['Cash','Split']){
    let release,requests=0;const gate=new Promise(resolve=>release=resolve);
    const route=async r=>{
     if(new URLSearchParams(r.request().postData()||'').get('revalidate')==='Y'){requests++;await gate;}
     await r.continue().catch(()=>{});
    };
    await page.route('**/Terminal/catalogRevision',route);
    const before=paymentPosts,start=Date.now();
    const panel=page.locator(method==='Cash'?'.pos-cash-panel,#posCashTenderOverlay':'.pos-split-panel').filter({visible:true});
    try {
     await page.locator(method==='Cash'?'#pos-pay-cash':'#pos-split').click();
     await panel.waitFor();
     timings.push({shell,layout,method,entryMs:Date.now()-start,catalogueRequests:requests});
     check(label+' '+method+' opens while catalogue responses are held',requests===0);
     check(label+' '+method+' entry does not charge or complete a bill',paymentPosts===before&&
      q(`SELECT payment_id FROM pos_payment WHERE transaction_id='${tx}'`).length===0);
     await panel.locator(method==='Cash'?'.pos-cash-cancel,#posCashCancel':'.pos-split-cancel').click();
     await panel.waitFor({state:'hidden'});
    }finally{release();await page.unroute('**/Terminal/catalogRevision',route);}
   }
   // Actual checkout must still verify the catalogue once, then commit exactly once.
   for(const method of ['Cash','Card','UPI']){
    const id=method==='Cash'?tx:await add();let revisions=0;
    const count=r=>{if(r.url().endsWith('/catalogRevision')&&
     new URLSearchParams(r.postData()||'').get('revalidate')==='Y')revisions++;};page.on('request',count);
    const transient=shell==='apps'&&layout==='normal'&&method==='Cash';
    let attempts=0;
    const retry=async route=>{
     if(new URLSearchParams(route.request().postData()||'').get('revalidate')==='Y'&&attempts++===0)
      return route.fulfill({status:503,contentType:'text/plain',body:'Disposable transient price check'});
     return route.continue();
    };
    if(transient)await page.route('**/Terminal/catalogRevision',retry);
    const before=paymentPosts;
    await page.locator('#pos-pay-'+method.toLowerCase()).click();
    if(method==='Cash') {
     await page.locator('.pos-cash-input,#posCashRecv').filter({visible:true}).fill('100');
     await page.locator('.pos-cash-confirm,#posCashConfirm').filter({visible:true}).click();
    }
    await page.locator('#posPayConfirmOverlay').waitFor();page.off('request',count);
    if(transient)await page.unroute('**/Terminal/catalogRevision',retry);
    const saved=q(`SELECT status_id,payable_amount FROM pos_transaction WHERE transaction_id='${id}'`)[0];
    const tenders=q(`SELECT payment_method,amount FROM pos_payment WHERE transaction_id='${id}'`);
    check(label+' '+method+(transient?' retries a transient catalogue failure once':' uses one authoritative catalogue check'),
     revisions===(transient?2:1)&&(!transient||attempts===2),{revisions,attempts});
    check(label+' '+method+' saves exactly one correct tender',paymentPosts===before+1&&saved.status_id==='PtCompleted'&&
     Number(saved.payable_amount)===100&&tenders.length===1&&tenders[0].payment_method===method&&Number(tenders[0].amount)===100);
    await page.locator('#posPaySave').click();
    await page.waitForLoadState('networkidle');
   }
  }catch(error){
   if(out) {
    fs.writeFileSync(path.join(out,'pos-latency-'+shell+'-'+layout+'-failure.txt'),error.stack||String(error));
    await page.screenshot({path:path.join(out,'pos-latency-'+shell+'-'+layout+'-failure.png'),timeout:5000}).catch(()=>{});
   }
   throw error;
  }
  finally{await page.close();await invoke('close',{sessionId,closingCash:'100'});}
 }
 if(out)fs.writeFileSync(path.join(out,'pos-entry-latency.json'),JSON.stringify(timings,null,2));
};
