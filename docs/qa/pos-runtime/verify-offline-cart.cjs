const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path'),{chromium}=require('playwright');
const staticDir=path.resolve(__dirname,'../../../component/zenith-erp-app/screen/zenithstatic/js');
const source=fs.readFileSync(process.env.POS_QA_SOURCE||path.join(staticDir,'pos-terminal.js'),'utf8');
const till=fs.readFileSync(path.join(staticDir,'pos-till-dialogs.js'),'utf8');
let ackMode='none',calls=0;
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1');
 if(url.pathname==='/offline-module.js'){res.setHeader('Content-Type','application/javascript');res.end(till+'\n'+source);return;}
 if(url.pathname.endsWith('/exportPosCatalog')){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({version:2,userId:'QA_USER',organizationPartyId:'QA_ORG',terminalId:'QA_TERM',canOverride:true,state:'33',modes:[{id:'RETAIL',name:'Retail'},{id:'WHOLESALE',name:'Wholesale'}],products:[{productId:'P1',productName:'Water Cup',printName:'தண்ணீர் கப்',barcode:'WATER',listPrice:100,taxRate:18,taxRates:[9,9],interstateRates:[18],prices:{RETAIL:{price:100,disc:0},WHOLESALE:{price:75,disc:5}},uom:'Nos'},...[["LAMP","0. Sample lamp","LAMP"],["ZERO","Sample zero code","0"],["PADDED","Sample padded code","00"],["ALPHA","Sample alphanumeric code","00M"],["DUPA","Sample duplicate A","DUP"],["DUPB","Sample duplicate B","DUP"]].map(([productId,productName,barcode])=>({productId,productName,barcode,listPrice:20,prices:{RETAIL:{price:20}}}))]}));return;}
 if(url.pathname.endsWith('/posAssetVersion')){res.setHeader('Content-Type','application/json');res.end('{"ver":1}');return;}
 if(url.pathname.endsWith('/restoreOfflineDraft')){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({rejected:true,error:'The matching server cart is unavailable in this fixture.'}));return;}
 if(url.pathname.endsWith('/ajaxCart')){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({success:true,transactionId:'',items:[]}));return;}
 if(url.pathname.endsWith('/syncOfflineTransactions')){let body='';for await(const chunk of req)body+=chunk;const sales=JSON.parse(body).transactions.map(JSON.parse);calls++;res.statusCode=ackMode==='error'?503:200;res.setHeader('Content-Type','application/json');res.end(JSON.stringify(ackMode==='all'?{syncedIds:sales.map(s=>s.offlineId)}:ackMode==='partial'?{syncedIds:[sales[0].offlineId]}:{syncedCount:1,failures:[{index:0,error:'The original draft changed.'}]}));return;}
 res.setHeader('Content-Type','text/html');res.end(`<!doctype html><meta charset="utf-8"><title>Disposable offline storage regression</title><div id="pos-terminal-root" class="pos-checkout-reference"><header class="pos-header"><details class="nb-modes"><summary>Modes</summary><div class="nb-modes__menu">Sales mode</div></details><button id="outside-menu-action">Outside action</button></header><form id="cartInlineAddForm"><input name="posOrganizationPartyId" value="QA_ORG"><input name="posTerminalId" value="QA_TERM"><input name="sessionId" value="QA_SESSION"><input name="salesModeId" value="RETAIL"><input name="transactionId" value="${url.searchParams.get('tx')==='NEW'?'NEW':''}"><input name="moquiSessionToken" value="qa"><input id="pos-offline-user" value="QA_USER"></form><div class="pos-cart" id="cartScroll"><table><tbody></tbody></table></div><div class="pos-summary"></div><input id="cartInlineSearch"></div><script>window._posCurrentTax=()=> 'Y';document.addEventListener('click',e=>{if(e.target.id==='outside-menu-action'){window.outsideActions=(window.outsideActions||0)+1;e.stopImmediatePropagation();}},true);</script><script src="/offline-module.js"></script>`);
});
(async()=>{
 server.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const base='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({executablePath:process.env.POS_QA_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 const context=await browser.newContext();try{
  const page=await context.newPage();await page.goto(base+'/apps/zenith/pos/Terminal');await page.waitForFunction(()=>window._posOffline?.lookup('P1'));
  await context.setOffline(true);await page.waitForFunction(()=>document.querySelector('.pos-reference-payments'));
  for(const [code,name] of [['0','Sample zero code'],['00','Sample padded code'],['00m','Sample alphanumeric code']]){
   await page.evaluate(code=>window._posOffline.scan(code),code);await page.locator('.aj-p').waitFor();
   assert.match(await page.locator('.pos-cart tbody').innerText(),new RegExp(name),'offline scan must use the exact code');
   await page.locator('.aj-rm').click();await page.locator('.aj-p').waitFor({state:'detached'});
  }
  for(const code of ['DUP','Sample','00x']){
   await page.evaluate(code=>window._posOffline.scan(code),code);await page.evaluate(()=>new Promise(requestAnimationFrame));
   assert.equal(await page.locator('.aj-p').count(),0,'ambiguous and partial offline codes must not select a product');
  }
  await page.evaluate(()=>window._posOffline.add('P1'));
  await page.locator('.nb-modes summary').click();
  assert.equal(await page.locator('.nb-modes').evaluate(menu=>menu.open),true);
  await page.locator('#outside-menu-action').click();
  assert.equal(await page.locator('.nb-modes').evaluate(menu=>menu.open),false,'earlier capture handlers cannot strand Modes');
  assert.equal(await page.evaluate(()=>window.outsideActions),1,'the intercepted outside action still executes');
  await page.locator('.nb-modes summary').click();
  await page.locator('.aj-q').last().click();
  assert.equal(await page.locator('.nb-modes').evaluate(menu=>menu.open),false,'offline controls dismiss Modes before intercepting the click');
  assert.equal(await page.locator('.aj-qi').inputValue(),'2','the outside control still performs its normal action');
  await page.locator('.aj-q').first().click();
  await page.locator('.aj-mode').selectOption('WHOLESALE');
  await page.evaluate(()=>{window._posOffline.add('P1');window._posOffline.scan('WATER')});
  assert.equal(await page.locator('.aj-p').count(),1,'offline add and barcode reuse the selected product line');
  assert.equal(await page.locator('.aj-qi').inputValue(),'3');
  assert.equal(await page.locator('.aj-mode').inputValue(),'WHOLESALE');
  assert.equal(await page.locator('.aj-p').inputValue(),'75');
  await page.locator('.aj-p').fill('70');
  await page.evaluate(()=>window._posOffline.add('P1'));
  assert.equal(await page.locator('.aj-qi').inputValue(),'4');
  assert.equal(await page.locator('.aj-p').inputValue(),'70','repeat additions retain manual rate');
  await page.locator('.aj-rm').click();
  await page.evaluate(()=>window._posOffline.add('P1'));
  assert.equal(await page.locator('.aj-mode').inputValue(),'RETAIL','removed product follows bill default on its next addition');
  assert.equal(await page.locator('.aj-p').inputValue(),'100');
  await page.locator('.aj-rm').click();
  await page.evaluate(()=>window._posOffline.add('P1'));await page.locator('.aj-p').waitFor();await page.locator('.aj-p').fill('80');
  await context.setOffline(false);await page.reload();await page.locator('.aj-p').waitFor();assert.equal(await page.locator('.aj-p').inputValue(),'80','local draft survives reload even when server restoration is rejected');
  const second=await context.newPage();await second.goto(base+'/apps/zenith/pos/Terminal');await second.waitForFunction(()=>window._posOffline?.paused());assert.match(await second.locator('body').innerText(),/another tab/);await second.close();
  await context.setOffline(true);
  const qty = page.locator('.aj-qi');
  for (const incomplete of ['', '.']) {
   await qty.fill(incomplete);
   await page.locator('#pos-pay-cash').click();
   assert.equal(await page.locator('#pos-cash-received').count(),0,'incomplete quantity blocks payment');
   assert.equal(await qty.inputValue(),incomplete,'cashier can finish the original quantity');
  }
  await qty.fill('2');
  await page.locator('#cartInlineSearch').focus();await page.keyboard.press('Space');assert.equal(await page.locator('#pos-pay-cash').evaluate(el=>el===document.activeElement),true);
  await page.keyboard.press('Enter');await page.locator('.pos-cash-quick[data-amt="189"]').click();await page.locator('#pos-cash-received').press('Enter');
  await page.locator('#posPaySave').waitFor();
  const cash=(await page.evaluate(()=>window._posOffline.getQueue()))[0];
  assert(cash?.offlineId&&(await page.locator('#posPayConfirmOverlay').innerText()).includes(cash.offlineId),'completion uses the saved offline reference');
  assert.doesNotMatch(await page.locator('#posPayConfirmOverlay').innerText(),/will sync/i,'completion shows only the device-save status');
  await page.locator('#posPaySave').click();await page.locator('#posPayConfirmOverlay').waitFor({state:'hidden'});
  assert.equal((await page.evaluate(()=>window._posOffline.getQueue())).length,1,'confirmed sale is durable');assert.equal(await page.locator('.aj-p').count(),0,'queued sale clears draft');
  await page.evaluate(()=>window._posOffline.add('P1'));await page.locator('#pos-pay-upi').click();
  await page.locator('#posPaySave').waitFor();
  assert.equal((await page.evaluate(()=>window._posOffline.getQueue())).length,2,'UPI queues the sale before offering a receipt');
  await page.locator('#posPaySave').click();
  await page.locator('#posPayConfirmOverlay').waitFor({state:'hidden'});
  assert.equal((await page.evaluate(()=>window._posOffline.getQueue())).length,2);
  assert.equal(await page.locator('#pos-offline-frame').count(),0,'Save queues UPI without printing');
  await context.setOffline(false);await page.waitForFunction(async()=>{const q=await window._posOffline.getQueue();return q.length&&window._posOffline.reviewReason(q[0].offlineId)});assert.equal((await page.evaluate(()=>window._posOffline.getQueue())).length,2,'missing acknowledgement never removes sales');
  await page.reload();await page.waitForFunction(async()=>{const q=await window._posOffline.getQueue();return q.length&&window._posOffline.reviewReason(q[0].offlineId)});
  assert.equal(await page.locator('#pos-offline-banner').count(),0,'pending status is kept in History instead of the billing row');
  assert.doesNotMatch(await page.locator('body').innerText(),/Offline sales retained for review/,'pending sales do not trigger the old opening popup');
  ackMode='partial';assert.equal(await page.evaluate(()=>window._posOffline.sync()),1);assert.equal((await page.evaluate(()=>window._posOffline.getQueue())).length,1);
  ackMode='error';assert.equal(await page.evaluate(()=>window._posOffline.sync()),0);assert.equal((await page.evaluate(()=>window._posOffline.getQueue())).length,1,'HTTP failure retains sale');
  ackMode='all';assert.equal(await page.evaluate(()=>window._posOffline.sync()),1);assert.equal((await page.evaluate(()=>window._posOffline.getQueue())).length,0);assert(calls>=4);
  async function staleSnapshot(tab,id='OLD'){await tab.evaluate(id=>new Promise((resolve,reject)=>{const r=indexedDB.open('ZenithPosOffline-QA_ORG');r.onsuccess=()=>{const tx=r.result.transaction('state','readwrite'),store=tx.objectStore('state'),all=store.getAll();all.onsuccess=()=>{const config=all.result.find(x=>x.key.startsWith('config:')),scope=config.key.slice(7);store.put({key:'draft:'+scope,value:null});store.put({key:'snapshot:'+scope,value:{success:true,transactionId:id,sourceRevision:'saved-revision',paid:0,items:[{pid:'P1',name:id==='OLD'?'PREVIOUS BILL ITEM':'CURRENT BILL ITEM',qty:1,price:id==='OLD'?99:66,mode:'RETAIL',disc:0}]}});};tx.oncomplete=()=>{r.result.close();resolve()};tx.onerror=reject;};r.onerror=reject;}),id);}
  await staleSnapshot(page);await page.close();
  const changed=await context.newPage();await changed.route('**/exportPosCatalog',route=>route.abort());
  const changedBoot=changed.waitForRequest('**/exportPosCatalog');await changed.goto(base+'/apps/zenith/pos/Terminal?tx=NEW');await changedBoot;
  await context.setOffline(true);await changed.waitForFunction(()=>window._posOffline?.paused());
  assert.equal(await changed.evaluate(()=>window._posOffline.paused()),true,'a different bill cannot reuse an older cached snapshot');
  assert.doesNotMatch(await changed.locator('body').innerText(),/PREVIOUS BILL ITEM/);
  assert.equal((await changed.evaluate(()=>window._posOffline.getQueue())).length,0);
  await context.setOffline(false);await staleSnapshot(changed);await changed.close();
  const fresh=await context.newPage();await fresh.route('**/exportPosCatalog',route=>route.abort());
  const freshBoot=fresh.waitForRequest('**/exportPosCatalog');await fresh.goto(base+'/apps/zenith/pos/Terminal');await freshBoot;
  await context.setOffline(true);await fresh.waitForFunction(()=>document.querySelector('.pos-reference-payments'));
  assert.equal(await fresh.locator('.aj-p').count(),0,'a fresh bill starts empty despite an older cached snapshot');
  await fresh.evaluate(()=>window._posOffline.add('P1'));assert.equal(await fresh.locator('.aj-p').count(),1);
  assert.doesNotMatch(await fresh.locator('body').innerText(),/PREVIOUS BILL ITEM/);
  await context.setOffline(false);
  await fresh.waitForFunction(()=>window._posOffline?.connectionState()==='Reconnecting');
  await fresh.getByText('The matching server cart is unavailable in this fixture.',{exact:true}).waitFor();
  await staleSnapshot(fresh,'NEW');await fresh.close();
  const matching=await context.newPage();await matching.route('**/exportPosCatalog',route=>route.abort());
  const matchingBoot=matching.waitForRequest('**/exportPosCatalog');await matching.goto(base+'/apps/zenith/pos/Terminal?tx=NEW');await matchingBoot;
  await context.setOffline(true);
  await matching.waitForFunction(()=>document.querySelector('.aj-p')?.value==='66');
  assert.equal(await matching.evaluate(()=>window._posOffline.paused()),false,'the current bill remains editable using its matching snapshot');
  assert.equal(await matching.locator('.aj-p').inputValue(),'66');assert.match(await matching.locator('body').innerText(),/Water Cup/);
  console.log('PASS offline repeat product/mode/rate, draft reload, single-tab ownership, invalid input, keyboard cash, durable checkout, acknowledgements, retry and current/previous-bill snapshot isolation.');
 }finally{await context.close();await browser.close();server.close();}
})().catch(error=>{console.error(error);server.close();process.exitCode=1;});
