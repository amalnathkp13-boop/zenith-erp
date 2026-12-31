const { randomUUID } = require('node:crypto');

// PR #742: with owner stock checks on, a dropped connection must not lock a bill, and a sale that
// was already paid offline must not be refused for stock when it syncs.
module.exports = async function ({a,base,check,q,invoke,post}) {
 const terminalId = 'QA_STOCKPAY_' + randomUUID().slice(0,8);
 await post('PosTerminals','createTerminal',{terminalId,terminalName:'Disposable stock-checked checkout',
  facilityId:'POS_QA_A_FAC',organizationPartyId:'POS_QA_A',stateCode:'33',isActive:'Y'});
 const {sessionId} = await invoke('open',{terminalId,openingCash:'0'});
 const txn = id=>q(`SELECT status_id,payable_amount,stock_posted FROM pos_transaction WHERE transaction_id='${id}'`)[0];
 const paymentCount = id=>Number(q(`SELECT count(*) AS n FROM pos_payment WHERE transaction_id='${id}'`)[0].n);
 const completedCount = ()=>Number(q(`SELECT count(*) AS n FROM pos_transaction WHERE session_id='${sessionId}' AND status_id='PtCompleted'`)[0].n);
 const onHand = id=>Number(q(`SELECT coalesce(sum(quantity_on_hand_total),0) AS n FROM asset WHERE product_id='${id}'
  AND owner_party_id='POS_QA_A' AND facility_id='POS_QA_A_FAC'`)[0].n);
 const policy = async stockCheck=>{
  const response = await post('PosQaAcceptance','stockPolicyProbe',{stockCheck});
  check('stock check set to '+(stockCheck||'legacy'),response.ok()&&(await response.json()).updated);
 };
 const syncSales = async sales=>(await a.c.request.post(base+'/apps/zenith/pos/Terminal/syncOfflineTransactions',
  {data:{terminalId,moquiSessionToken:a.t,transactions:sales.map(sale=>JSON.stringify(sale))}})).json();
 let context;
 try {
  // 1. Sold offline with checks off, synced after the owner turned them on.
  const emptyProduct = 'POS_QA_A_EMPTY';
  const paidOffline = {version:2,offlineId:'OFL-'+randomUUID(),terminalId,sessionId,organizationPartyId:'POS_QA_A',userId:'POS_QA_MANAGER',
   ts:new Date().toISOString(),mode:'RETAIL',taxOn:'N',taxAmount:0,total:100,change:0,paymentMethod:'Cash',payments:[{method:'Cash',amount:100}],
   items:[{productId:emptyProduct,qty:1,price:100,mode:'RETAIL'}]};
  paidOffline.checkoutAttemptId = paidOffline.offlineId;
  const legacyPaid = {offlineId:'OFL-'+randomUUID(),terminalId,sessionId,organizationPartyId:'POS_QA_A',ts:Date.now(),
   taxOn:'N',total:100,paymentMethod:'Cash',items:[{productId:emptyProduct,qty:1,price:100}]};
  await policy('Y');
  const emptyBefore = onHand(emptyProduct);
  const synced = await syncSales([paidOffline,legacyPaid]);
  check('a sale already paid offline is recorded even when stock is short',
   synced.syncedIds.includes(paidOffline.offlineId)&&synced.syncedIds.includes(legacyPaid.offlineId)&&
   completedCount()===2&&onHand(emptyProduct)===emptyBefore-2,synced);
  await syncSales([paidOffline,legacyPaid]);
  check('syncing it again posts no second bill or stock',completedCount()===2&&onHand(emptyProduct)===emptyBefore-2);
  const kitchenSale = {version:2,offlineId:'KOTOFL-'+randomUUID(),operation:'checkout',terminalId,sessionId,organizationPartyId:'POS_QA_A',
   userId:'POS_QA_MANAGER',ts:Date.now(),orderType:'Take Away',mode:'RETAIL',taxOn:'N',taxAmount:0,total:100,change:0,
   paymentMethod:'Cash',payments:[{method:'Cash',amount:100}],items:[{productId:emptyProduct,qty:1,price:100,mode:'RETAIL'}]};
  const syncKitchen = async ()=>(await a.c.request.post(base+'/apps/zenith/kot/KotBilling/syncOfflineSale',
   {form:{moquiSessionToken:a.t,sessionId,saleJson:JSON.stringify(kitchenSale)}})).json();
  const kitchen = [await syncKitchen(),await syncKitchen()];
  check('a kitchen order already paid offline is recorded once even when stock is short',
   kitchen.every(result=>result.success===true)&&completedCount()===3&&onHand(emptyProduct)===emptyBefore-3,kitchen);

  // 2. The live till still refuses a short bill, but lets the cashier lower the quantity.
  await policy('N');
  const short = await invoke('cart',{sessionId,reuseOpenCart:false});
  const line = await invoke('add',{transactionId:short.transactionId,productId:emptyProduct,quantity:'10',salesModeId:'RETAIL',taxOn:'N'});
  await policy('Y');
  const edit = async newQty=>(await (await post('Terminal','ajaxCart',
   {action:'updateQty',transactionId:short.transactionId,itemSeqId:line.itemSeqId,newQty,taxOn:'N'})).json()).success;
  check('a short bill can be reduced but not increased',await edit('8')===true&&await edit('9')===false);
  await invoke('pay',{transactionId:short.transactionId,paymentMethod:'Cash',amount:'800'},true);
  check('a short bill is still refused at the till',txn(short.transactionId).status_id==='PtCreated'&&paymentCount(short.transactionId)===0);
  await invoke('void',{transactionId:short.transactionId});

  // 3. The connection drops during payment.
  const productId = 'POS_QA_A_STOCK';
  for (const kind of ['never sent','lost before the server','lost reply']) {
   if (context) await context.close();
   context = await a.c.browser().newContext({viewport:{width:1366,height:768}});
   const auth = await context.request.get(base+'/apps/zenith/pos/Dashboard',
    {headers:{Authorization:'Basic '+Buffer.from('pos.qa:moqui').toString('base64')}});
   check(kind+': cashier signed in',auth.ok());
   const page = await context.newPage();
   let allowSync = false, sent = null, intercept = true;
   await page.route('**/Terminal/syncOfflineTransactions',route=>allowSync?route.continue():route.abort('internetdisconnected'));
   const goOffline = ()=>page.evaluate(()=>{
    Object.defineProperty(navigator,'onLine',{configurable:true,value:false});
    window.dispatchEvent(new Event('offline'));
   });
   await page.route(/\/Terminal\/payAndComplete(?:\?|$)/,async route=>{
    if (!intercept) return route.continue();
    sent = Object.fromEntries(new URLSearchParams(route.request().postData()));
    if (kind==='lost reply') await route.fetch();
    await goOffline();
    await route.abort('internetdisconnected');
   });
   const before = completedCount(), stockBefore = onHand(productId);
   const {transactionId} = await invoke('cart',{sessionId,reuseOpenCart:false});
   await invoke('add',{transactionId,productId,quantity:'1',salesModeId:'RETAIL',taxOn:'N'});
   await page.goto(base+'/apps/zenith/pos/Terminal?sessionId='+sessionId+'&transactionId='+transactionId+'&taxOn=N&salesModeId=RETAIL',{waitUntil:'commit'});
   await page.waitForFunction(id=>typeof window._posCompleteTender==='function'&&!!window._posOffline?.lookup(id),productId);
   await page.evaluate(()=>window._posRefreshCart());
   check(kind+': the till knows stock checks are on',await page.evaluate(()=>window._posOffline.requiresOnlineStockCheck()));
   if (kind==='never sent') await page.evaluate(()=>{
    const stage = window._posOffline.stageOnlineTender;
    window._posOffline.stageOnlineTender = async function () {
     const sale = await stage.apply(this,arguments);
     window._posOffline.stageOnlineTender = stage;
     Object.defineProperty(navigator,'onLine',{configurable:true,value:false});
     window.dispatchEvent(new Event('offline'));
     return sale;
    };
   });
   await page.locator('#pos-pay-upi').click();
   await page.getByRole('alert').filter({hasText:kind==='never sent'?'Payment was not taken':'Payment could not be confirmed'}).first().waitFor();
   const queued = ()=>page.evaluate(()=>window._posOffline.getQueue());
   if (kind==='never sent') check('a payment that was never sent leaves nothing saved',sent===null&&(await queued()).length===0);
   else {
    const [saved,...others] = await queued();
    check(kind+': one unconfirmed attempt is kept',!others.length&&saved?.checkoutStockChecked===true&&saved.checkoutReconcileOnly===true&&
     saved.sourceTransactionId===transactionId,{saved});
   }
   check(kind+': no completion dialog was shown',await page.locator('#posPayConfirmOverlay').count()===0);
   intercept = false; allowSync = true;
   await page.evaluate(()=>{delete navigator.onLine;window.dispatchEvent(new Event('online'));});
   await page.locator('#pos-connection-status').filter({hasText:/^Online$/}).waitFor();
   const settled = ()=>page.evaluate(async()=>(await window._posOffline.getQueue()).length===0&&!window._posOffline.active());
   for (let tries=0;tries<100&&!await settled();tries++) await page.waitForTimeout(200);
   check(kind+': reconnecting clears the unconfirmed attempt',await settled());
   if (kind==='lost reply') {
    check('a payment the server had accepted is confirmed once',txn(transactionId).status_id==='PtCompleted'&&
     paymentCount(transactionId)===1&&completedCount()===before+1&&onHand(productId)===stockBefore-1);
    continue;
   }
   check(kind+': the bill is still unpaid',txn(transactionId).status_id==='PtCreated'&&paymentCount(transactionId)===0);
   if (sent) {
    // The first request reaches the server only after the cashier was told to take payment again.
    const late = await (await context.request.post(base+'/apps/zenith/pos/Terminal/payAndComplete',{form:sent})).json();
    check('a late copy of the dropped payment is refused',late.success===false&&txn(transactionId).status_id==='PtCreated'&&paymentCount(transactionId)===0,late);
   }
   await page.locator('.pos-cart .aj-qi').first().waitFor();
   await page.locator('#pos-pay-upi').click();
   await page.locator('#posPayConfirmOverlay').waitFor();
   const bill = q(`SELECT transaction_id FROM pos_transaction WHERE session_id='${sessionId}' AND status_id='PtCompleted' ORDER BY completed_date DESC`)[0].transaction_id;
   check(kind+': the same bill can be paid again, once',bill===transactionId&&completedCount()===before+1&&
    paymentCount(transactionId)===1&&onHand(productId)===stockBefore-1);
  }
 } finally {
  if (context) await context.close();
  await policy('');
  for (const bill of q(`SELECT transaction_id FROM pos_transaction WHERE session_id='${sessionId}' AND status_id='PtCreated'`))
   await invoke('void',{transactionId:bill.transaction_id});
  await invoke('close',{sessionId,closingCash:'300'});
 }
};
