const {randomUUID} = require('node:crypto');
const path = require('node:path');

const dbName = 'ZenithPosOffline-POS_QA_A';
function offlineValue({dbName, store, key, value, matchRevision, remove}) {
 return new Promise((resolve,reject) => {
  const request = indexedDB.open(dbName,2);
  request.onerror = () => reject(request.error);
  request.onsuccess = () => {
   const db = request.result;
   const txn = db.transaction(store,value || remove ? 'readwrite' : 'readonly');
   const records = txn.objectStore(store);
   const record = value ? records.put(value) : remove ? records.delete(key) : records.get(key);
   txn.oncomplete = () => {
    db.close();
    resolve(matchRevision ? record.result?.value?.sourceRevision : record.result);
   };
   txn.onabort = txn.onerror = () => { db.close(); reject(txn.error); };
  };
 });
}

async function verifyCheckoutRace({a,base,check,q,invoke,post}) {
 const terminalId='QA_RACE_'+randomUUID().slice(0,8);
 await post('PosTerminals','createTerminal',{terminalId,terminalName:'Disposable delayed checkout',
  organizationPartyId:'POS_QA_A',facilityId:'POS_QA_A_FAC',stateCode:'33',isActive:'Y'});
 const {sessionId}=await invoke('open',{terminalId,openingCash:'0'});
 const {transactionId}=await invoke('cart',{sessionId,reuseOpenCart:false});
 await invoke('add',{transactionId,productId:'POS_QA_A_P18',quantity:'1',salesModeId:'RETAIL',taxOn:'N'});
 const context=await a.c.browser().newContext();
 const url=base+'/apps/zenith/pos/Terminal';
 const gate=async operation=>(await post('PosQaAcceptance','checkoutRaceGate',{terminalId,operation})).json();
 let lock, original, attemptId, originalFinished=false, syncFinished=false;
 try {
  await context.request.get(base+'/apps/zenith/pos/Dashboard',{
   headers:{Authorization:'Basic '+Buffer.from('pos.qa:moqui').toString('base64')}});
  const page=await context.newPage();
  await page.goto(url+'?sessionId='+sessionId+'&transactionId='+transactionId+'&taxOn=N&salesModeId=RETAIL');
  await page.waitForFunction(()=>typeof window._posCompleteTender==='function'&&!!window._posOffline?.lookup('POS_QA_A_P18'));
  await page.evaluate(()=>window._posRefreshCart());
  await page.route('**/Terminal/payAndComplete',async route=>{
   const captured=new URLSearchParams(route.request().postData());
   attemptId=captured.get('checkoutAttemptId');
   lock=gate('hold');
   const deadline=Date.now()+5000;
   while(!(await gate('state')).locked) {
    if(Date.now()>=deadline) throw Error('Checkout race did not acquire the terminal lock');
    await new Promise(resolve=>setTimeout(resolve,25));
   }
   original=context.request.post(url+'/payAndComplete',{form:Object.fromEntries(captured)})
    .finally(()=>{originalFinished=true;});
   // The browser loses the original reply. The real checkout stays in flight on the server.
   await route.fulfill({status:200,json:{}});
  },{times:1});
  const syncRequest=page.waitForRequest(request=>request.url().endsWith('/syncOfflineTransactions'));
  const syncReply=page.waitForResponse(response=>response.url().endsWith('/syncOfflineTransactions'))
   .then(response=>{syncFinished=true;return response.json();});
  await page.locator('#pos-pay-card').click();
  const sent=(await syncRequest).postDataJSON();
  const queued=sent.transactions.map(JSON.parse).find(sale=>sale.offlineId===attemptId);
  check('browser sends the exact reconciliation request while original checkout is blocked on the terminal row',
   queued?.checkoutReconcileOnly===true&&queued.sourceTransactionId===transactionId&&
   !!original&&!originalFinished&&!syncFinished&&(await gate('state')).locked);
  await gate('release');
  const [released,online,replay]=await Promise.all([lock,original,syncReply]);
  const receipt=await online.json();
  check('overlapping replay either acknowledges or retains the original pending checkout',
   released.released&&receipt.success&&(replay.syncedIds?.includes(attemptId)||replay.failedCount===1),replay);
  const retry=await a.c.request.post(url+'/syncOfflineTransactions',{
   data:{terminalId,moquiSessionToken:a.t,transactions:[JSON.stringify(queued)]}});
  const acknowledgement=await retry.json();
  const bills=q(`SELECT transaction_id,transaction_number FROM pos_transaction WHERE session_id='${sessionId}' AND status_id='PtCompleted'`);
  const payments=q(`SELECT p.transaction_id,p.payment_method,p.amount FROM pos_payment p
   JOIN pos_transaction t ON t.transaction_id=p.transaction_id WHERE t.session_id='${sessionId}'`);
  const ledger=q(`SELECT status_id,created_transaction_id FROM pos_offline_transaction WHERE terminal_id='${terminalId}'`);
  check('dropped checkout reply and overlapping sync produce one issued bill, one Card payment and one OtSynced row',
   acknowledgement.syncedIds?.includes(attemptId)&&bills.length===1&&bills[0].transaction_id===transactionId&&
   !!bills[0].transaction_number&&bills[0].transaction_number===receipt.bill.number&&payments.length===1&&
   payments[0].transaction_id===transactionId&&payments[0].payment_method==='Card'&&Number(payments[0].amount)===queued.total&&
   ledger.length===1&&ledger[0].status_id==='OtSynced'&&ledger[0].created_transaction_id===transactionId,{bills,payments,ledger});
 } finally {
  await gate('release').catch(()=>{});
  await Promise.allSettled([lock,original]);
  await context.close();
  await invoke('close',{sessionId,closingCash:'0'});
 }
}

module.exports = async function ({a,base,check,q,invoke,post,out}) {
 await verifyCheckoutRace({a,base,check,q,invoke,post});
 const terminalId = 'POS_QA_RECONNECT_' + randomUUID().slice(0,8);
 await post('PosTerminals','createTerminal',{terminalId,terminalName:'Disposable reconnect checkout',facilityId:'POS_QA_A_FAC',stateCode:'33',isActive:'Y'});
 const retired = await invoke('open',{terminalId,openingCash:'0'});
 await invoke('close',{sessionId:retired.sessionId,closingCash:'0'});
 const session = await invoke('open',{terminalId,openingCash:'0'});
 const {transactionId} = await invoke('cart',{sessionId:session.sessionId,reuseOpenCart:false});
 await invoke('add',{transactionId,productId:'POS_QA_A_P18',quantity:'1',salesModeId:'RETAIL',taxOn:'N'});

 const context = await a.c.browser().newContext({viewport:{width:1366,height:768}});
 const auth = await context.request.get(base+'/apps/zenith/pos/Dashboard',
  {headers:{Authorization:'Basic '+Buffer.from('pos.qa:moqui').toString('base64')}});
 check('reconnect fixture has a fresh cashier login',auth.ok()&&!auth.url().includes('/Login'));
 await context.addInitScript(() => { window.print = () => {}; });
 const page = await context.newPage();
 const transactions = () => q(`SELECT transaction_id,status_id,payable_amount FROM pos_transaction WHERE session_id='${session.sessionId}'`);
 const payments = () => q(`SELECT amount,reference_number FROM pos_payment WHERE transaction_id='${transactionId}'`);
 const responses = [];
 const olderId = 'QA-RETIRED-TOTAL-' + randomUUID();
 let allowRetry;
 const retryMayComplete = new Promise(resolve => { allowRetry = resolve; });
 let collected = 0;
 try {
  await page.goto(base+'/apps/zenith/pos/Terminal?sessionId='+session.sessionId+'&transactionId='+transactionId+'&taxOn=N&salesModeId=RETAIL', {waitUntil:'commit'});
  await page.waitForFunction(() => !!window._posOffline?.lookup('POS_QA_A_P5'));
  await page.evaluate(() => window._posRefreshCart());
  const userId = await page.locator('#pos-offline-user').inputValue();
  const draftKey = 'draft:'+terminalId+':'+userId;
  let releaseAdd;
  const addMayReturn = new Promise(resolve => { releaseAdd = resolve; });
  const cartRoute = async route => {
   if (new URLSearchParams(route.request().postData()).get('action') !== 'addItem') return route.continue();
   await addMayReturn;
   await route.abort().catch(() => {});
  };
  await page.route('**/Terminal/ajaxCart',cartRoute);
  const inFlightAdd = page.waitForRequest(req => req.url().endsWith('/ajaxCart') &&
   new URLSearchParams(req.postData()).get('action') === 'addItem');
  await page.evaluate(() => window._posAjax('POS_QA_A_P5',200,'Disposable POS A P5'));
  await inFlightAdd;
  await context.setOffline(true);
  const status = page.locator('#pos-connection-status');
  await status.filter({hasText:/^Offline$/}).waitFor();
  await page.waitForFunction(offlineValue,{dbName,store:'state',key:draftKey,matchRevision:true});
  const originalLine = page.locator('.pos-cart tr').filter({hasText:'Disposable POS A P18'});
  await originalLine.locator('.aj-p').fill('137.25');
  await originalLine.locator('.aj-qi').fill('3');
  await page.evaluate(() => window._posOffline.add('POS_QA_A_P5'));
  await page.waitForFunction(() => Array.from(document.querySelectorAll('.pos-cart .aj-qi')).some(field=>field.value==='2'));
  releaseAdd();
  await page.unroute('**/Terminal/ajaxCart',cartRoute);
  const beforeReconnect = q(`SELECT quantity FROM pos_transaction_item WHERE transaction_id='${transactionId}'`);
  check('offline edits have not changed the server cart during the outage',beforeReconnect.length===1&&Number(beforeReconnect[0].quantity)===1);
  await page.evaluate(offlineValue,{dbName,store:'queue',value:{version:2,terminalId,userId,organizationPartyId:'POS_QA_A',
   offlineId:olderId,sessionId:retired.sessionId,mode:'RETAIL',taxOn:'N',ts:new Date().toISOString(),
   items:[{productId:'POS_QA_A_P18',mode:'RETAIL',qty:1,price:100}],total:101,taxAmount:0,
   paymentMethod:'Cash',payments:[{method:'Cash',amount:101}]}});

  await page.route('**/Terminal/restoreOfflineDraft',async route => {
   const response = await route.fetch();
   const body = await response.json().catch(() => ({}));
   responses.push(body);
   if (responses.length===1) {
    if (body.transactionId) return route.fulfill({status:503,json:{}});
    return route.fulfill({response});
   }
   await retryMayComplete;
   return route.fulfill({response});
  });
  const restoreResponse = page.waitForResponse(response => response.url().endsWith('/restoreOfflineDraft'));
  await context.setOffline(false);
  const firstStatus = (await restoreResponse).status();
  check('the server restored the active cart before the first reply was lost',firstStatus===503&&responses[0]?.transactionId===transactionId,
   {firstStatus,restored:responses[0]});
  const stillSaved = await page.evaluate(offlineValue,{dbName,store:'state',key:draftKey});
  check('a lost restore acknowledgement keeps the complete local bill until retry',
   stillSaved?.value?.items.length===2&&(await status.textContent()).trim()!=='Online');
  const retryStarted = page.waitForRequest(req => req.url().endsWith('/restoreOfflineDraft'));
  const sync = page.evaluate(() => window._posOffline.sync());
  await retryStarted;
  await page.evaluate(() => window._posAjax('POS_QA_A_P5',200,'Disposable POS A P5'));
  await page.waitForFunction(() => Array.from(document.querySelectorAll('.pos-cart .aj-qi')).every(field=>field.value==='3'));
  allowRetry();
  await sync;
  await page.waitForFunction(() => window._posOffline && !window._posOffline.active());
  await status.filter({hasText:/^Online$/}).waitFor();
  await page.waitForFunction(id => /total differs/i.test(window._posOffline.reviewReason(id) || ''),olderId);
  const restored = transactions();
  const rows = q(`SELECT product_id,quantity,unit_price FROM pos_transaction_item WHERE transaction_id='${transactionId}'`);
  const edited = rows.find(row => row.product_id==='POS_QA_A_P18');
  check('reconnect retries restore the same unpaid bill with every edit and no duplicate',
   responses.length>=2&&responses.every(response=>response.transactionId===transactionId)&&
   restored.length===1&&restored[0].status_id==='PtCreated'&&rows.length===2&&
   Number(edited?.quantity)===3&&Number(edited?.unit_price)===137.25&&rows.some(row=>row.product_id==='POS_QA_A_P5'&&Number(row.quantity)===3)&&
   payments().length===0,{responses,restored,rows});
  check('the connected checkout displays both restored lines without a saved-workspace flag',
   await page.locator('.pos-cart .aj-qi').count()===2&&
   !/Saved workspace/.test(await page.locator('body').innerText()));

  await page.locator('.nb-power').click();
  const close = page.locator('#posCloseSessionOverlay');
  await close.locator('.pos-close-confirm').waitFor();
  await close.locator('.pos-close-cancel').click();
  check('Close uses the standard review card with an unpaid cart after reconnect',transactions()[0].status_id==='PtCreated');

  collected = Number(restored[0].payable_amount);
  await page.locator('#pos-pay-cash').click();
  const cash = page.locator('.pos-cash-panel,#posCashTenderOverlay');
  await cash.locator('.pos-cash-input,#posCashRecv').fill(String(collected));
  await page.route('**/Terminal/payAndComplete',async route => {
   const response = await route.fetch();
   await page.evaluate(() => {
    Object.defineProperty(navigator,'onLine',{configurable:true,value:false});
    window.dispatchEvent(new Event('offline'));
   });
   await route.fulfill({response});
  },{times:1});
  const onlinePayment = page.waitForResponse(response => response.url().endsWith('/payAndComplete'));
  await cash.locator('.pos-cash-confirm,#posCashConfirm').click();
  const receipt = await (await onlinePayment).json();
  const completion = page.locator('#posPayConfirmOverlay');
  await completion.waitFor();
  await page.locator('.pos-cart .aj-qi').first().waitFor({state:'detached'});
  const recorded = payments();
  const retainedDuringPayment = await page.evaluate(() => window._posOffline.getQueue());
  check('a connection drop while the server saves still reports the actual bill and one exact online cash tender',
   receipt.success&&transactions()[0].status_id==='PtCompleted'&&recorded.length===1&&Number(recorded[0].amount)===collected&&
   !String(recorded[0].reference_number||'').startsWith('OFFLINE:')&&await page.locator('#posOfflineDialog').count()===0&&
   (await completion.innerText()).includes(receipt.bill.number)&&!retainedDuringPayment.some(sale=>sale.sessionId===session.sessionId),
   {collected,recorded});
  await completion.locator('#posPaySave').click();
  const unrelatedId = 'OFL-'+randomUUID();
  await page.evaluate(offlineValue,{dbName,store:'queue',value:{version:2,terminalId,userId,organizationPartyId:'POS_QA_A',
   offlineId:unrelatedId,sessionId:session.sessionId,sourceTransactionId:transactionId,mode:'RETAIL',taxOn:'N',ts:new Date().toISOString(),
   items:[{productId:'POS_QA_A_P18',mode:'RETAIL',qty:1,price:100}],total:100,taxAmount:0,
   paymentMethod:'Card',payments:[{method:'Card',amount:100}]}});
  await page.evaluate(() => { delete navigator.onLine;window.dispatchEvent(new Event('online')); });
  await status.filter({hasText:/^Online$/}).waitFor();
  check('reconnecting cannot restore or pay the already saved bill again',
   await page.locator('.pos-cart .aj-qi').count()===0&&transactions().length===1&&payments().length===1);
  await page.waitForFunction(id=>!!window._posOffline.reviewReason(id),unrelatedId);
  check('an unrelated retained payment from this shift does not put the new cart in review',
   await page.locator('#pos-offline-banner').count()===0&&
   !!await page.evaluate(offlineValue,{dbName,store:'queue',key:unrelatedId}));
  await page.keyboard.press('F10');
  const history = page.locator('#pos-history-overlay');
  const rejected = history.locator('#hist-list > div').filter({hasText:unrelatedId});
  await rejected.getByText('Needs attention',{exact:true}).waitFor();
  check('Bill History explains why the rejected receipt stays on this device',
   (await rejected.innerText()).includes('The original draft has a payment.'));
  await history.locator('#hist-close').click();
  await page.evaluate(offlineValue,{dbName,store:'queue',key:unrelatedId,remove:true});

  const previous = await invoke('cart',{sessionId:session.sessionId,reuseOpenCart:false});
  await invoke('add',{transactionId:previous.transactionId,productId:'POS_QA_A_P18',quantity:'1',salesModeId:'RETAIL',taxOn:'N'});
  await page.reload();
  await page.waitForFunction(() => typeof window._posAjax === 'function');
  check('refreshing the fresh cart keeps an older unpaid draft off the screen',await page.locator('.pos-cart .aj-qi').count()===0);
  const firstAdd = page.waitForResponse(response=>response.url().endsWith('/ajaxCart')&&
   new URLSearchParams(response.request().postData()).get('action')==='addItem');
  await page.evaluate(() => window._posAjax('POS_QA_A_P5',200,'Disposable POS A P5'));
  const newCart = await (await firstAdd).json();
  check('the next bill starts independently and leaves the older draft intact',
   newCart.success&&newCart.transactionId!==previous.transactionId&&newCart.items.length===1&&
   newCart.items[0].pid==='POS_QA_A_P5'&&q("SELECT product_id FROM pos_transaction_item WHERE transaction_id='"+previous.transactionId+"'")[0]?.product_id==='POS_QA_A_P18');

  await page.route('**/Terminal/payAndComplete',route=>route.fulfill({status:200,json:{}}),{times:1});
  const unexpectedResponse = page.waitForResponse(response=>response.url().endsWith('/payAndComplete'));
  await page.locator('#pos-pay-card').click();
  const ambiguousId = new URLSearchParams((await unexpectedResponse).request().postData()).get('checkoutAttemptId');
  await page.waitForFunction(id=>!!window._posOffline.reviewReason(id),ambiguousId);
  const ambiguous = await page.evaluate(offlineValue,{dbName,store:'queue',key:ambiguousId});
  check('an unexpected payment response keeps the unpaid cart and withholds the completion dialog',
   ambiguous?.checkoutReconcileOnly&&await completion.count()===0&&
   transactions().find(row=>row.transaction_id===newCart.transactionId)?.status_id==='PtCreated'&&
   q(`SELECT payment_id FROM pos_payment WHERE transaction_id='${newCart.transactionId}'`).length===0);
  const noAcknowledgement=route=>route.fulfill({status:200,json:{syncedIds:[]}});
  await page.route('**/Terminal/syncOfflineTransactions',noAcknowledgement);
  await page.reload();
  await page.keyboard.press('F10');
  const unconfirmed = history.locator('#hist-list > div').filter({hasText:ambiguousId});
  await unconfirmed.getByText('Needs attention',{exact:true}).waitFor();
  check('a checkout that never completes retains its rejection reason after reload without another sync acknowledgement',
   ambiguous.syncError?.includes('The original payment response could not be confirmed.')&&
   (await unconfirmed.innerText()).includes(ambiguous.syncError.trim()));
  check('history withholds reprinting a payment that has not been confirmed',await unconfirmed.getByRole('button',{name:'Reprint'}).count()===0);
  await history.locator('#hist-close').click();
  await page.evaluate(offlineValue,{dbName,store:'queue',key:ambiguousId,remove:true});
  await page.unroute('**/Terminal/syncOfflineTransactions',noAcknowledgement);

  let closeResult;
  await page.route('**/Terminal/closeSession',async route => {
   const response = await route.fetch();
   closeResult = await response.json();
   await route.fulfill({response});
  });
  await page.locator('.nb-power').click();
  await close.locator('.pos-close-confirm').waitFor();
  check('the online drawer summary includes the real cash tender',Number(await close.locator('#pos-closing-cash').inputValue())===collected);
  await close.locator('.pos-close-confirm').click();
  await page.locator('.pos-no-session').waitFor();
  const drawer = q(`SELECT status_id,closing_cash,expected_cash FROM pos_session WHERE session_id='${session.sessionId}'`)[0];
  const retained = await page.evaluate(offlineValue,{dbName,store:'queue',key:olderId});
  check('a rejected older-session sale stays queued without blocking current online Close',
   closeResult?.success&&drawer.status_id==='PsClosed'&&Number(drawer.closing_cash)===collected&&
   Number(drawer.expected_cash)===collected&&retained?.sessionId===retired.sessionId&&retained?.total===101,{drawer,retained:!!retained});
  check('closing the session retires both unpaid drafts and preserves the completed bill',
   q(`SELECT transaction_id FROM pos_transaction WHERE session_id='${session.sessionId}' AND status_id='PtCreated'`).length===0&&
   transactions().filter(row=>row.status_id==='PtCompleted').length===1&&payments().length===1);
  check('the rejected older-session sale did not add a bill to its retired drawer',
   q(`SELECT transaction_id FROM pos_transaction WHERE session_id='${retired.sessionId}'`).length===0);
 } catch (error) {
  allowRetry();
  if (out) await page.screenshot({path:path.join(out,'reconnect-checkout-failure.png')}).catch(() => {});
  throw error;
 } finally {
  await context.setOffline(false);
  await context.close();
  if (q(`SELECT status_id FROM pos_session WHERE session_id='${session.sessionId}'`)[0]?.status_id==='PsOpen') {
   await invoke('close',{sessionId:session.sessionId,closingCash:String(collected)});
  }
 }
};
