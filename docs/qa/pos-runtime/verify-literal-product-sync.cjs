const {randomUUID}=require('node:crypto');

// Real service boundaries, persisted receipt text, stock and exactly-once recovery.
module.exports=async function({a,foreign,base,check,q,invoke,post,out}) {
 const productId='POS_QA_A_LITERAL';
 const literalName='<b>Literal QA</b> "quoted" & தமிழ் < 5 > 1';
 const terminalId='QA_LITERAL_'+randomUUID().slice(0,8);
 await post('PosTerminals','createTerminal',{terminalId,terminalName:'Disposable literal-name sync',
  facilityId:'POS_QA_A_FAC',stateCode:'33',isActive:'Y'});
 const {sessionId}=await invoke('open',{terminalId,openingCash:'0'});
 const stock=()=>Number(q(`SELECT quantity_on_hand_total AS qty FROM asset WHERE asset_id='POS_QA_LITERAL_STOCK'`)[0].qty);
 const state=()=>JSON.stringify(q(`SELECT transaction_id,status_id,paid_amount FROM pos_transaction WHERE session_id='${sessionId}' ORDER BY transaction_id`));
 const ledger=id=>q(`SELECT transaction_data_json,created_transaction_id FROM pos_offline_transaction
  WHERE terminal_id='${terminalId}' AND transaction_data_json LIKE '%${id}%'`);
 let revisionBill;
 const makeSale=(qty=1)=>({version:2,offlineId:'OFL-'+randomUUID(),terminalId,sessionId,
  organizationPartyId:'POS_QA_A',userId:'POS_QA_MANAGER',ts:new Date().toISOString(),mode:'RETAIL',
  taxOn:'N',taxAmount:0,total:qty*100,paymentMethod:'Cash',payments:[{method:'Cash',amount:qty*100}],change:0,
  items:[{productId,qty,price:100,mode:'RETAIL',name:literalName,printName:literalName}]});
 async function sync(sales,shell='apps',actor=a,csrf=true) {
  const response=await actor.c.request.post(`${base}/${shell}/zenith/pos/Terminal/syncOfflineTransactions`,{
   data:{terminalId,...(csrf?{moquiSessionToken:actor.t}:{}),transactions:sales.map(sale=>typeof sale==='string'?sale:JSON.stringify(sale))},maxRedirects:0});
  return {status:response.status(),body:await response.json().catch(()=>null)};
 }
 let primaryError;
 try {
  for(const shell of ['apps','qapps']) {
   const sale=makeSale(shell==='apps'?20:2);
   const before=stock();
   const result=await sync([sale],shell);
   check(shell+' imports tagged, quoted, ampersand, comparison and Unicode text',result.status===200&&
    result.body?.syncedIds?.includes(sale.offlineId)&&result.body.failedCount===0,result);
   const rows=ledger(sale.offlineId);
   const stored=rows[0]&&JSON.parse(rows[0].transaction_data_json);
   if(shell==='apps') revisionBill=rows[0]?.created_transaction_id;
   check(shell+' retains exact names in the saved JSON without stripping or double escaping',rows.length===1&&
    stored.items[0].name===literalName&&stored.items[0].printName===literalName);
   check(shell+' reduces stock by the billed quantity',stock()===before-sale.items[0].qty,{before,after:stock()});
   const original=state();
   const replay=await sync([sale,sale],shell);
   check(shell+' repeated sync acknowledges without another bill, tender or stock issue',replay.body?.syncedIds?.includes(sale.offlineId)&&
    ledger(sale.offlineId).length===1&&state()===original&&stock()===before-sale.items[0].qty);
  }
  const legacy=makeSale();delete legacy.version;
  const result=await sync([legacy]);
  check('legacy saved bills pass both JSON validation boundaries',result.status===200&&result.body?.syncedIds?.includes(legacy.offlineId),result);
  const legacyRows=ledger(legacy.offlineId);
  check('legacy import preserves literal snapshot text',legacyRows.length===1&&
   JSON.parse(legacyRows[0].transaction_data_json).items[0].name===literalName,{legacyRows});

  const invalid=makeSale();invalid.total=1;
  const valid=makeSale();valid.items[0].name='Encoded &lt;b&gt; text & "quotes"';
  const before=stock();
  const mixed=await sync(['not-json{',invalid,valid]);
  check('malformed JSON and changed totals fail independently while a valid receipt syncs',mixed.status===200&&
   mixed.body?.failedCount===2&&mixed.body.syncedIds.length===1&&mixed.body.syncedIds[0]===valid.offlineId,mixed);
  check('failed receipts do not write ledger rows or consume stock',!ledger(invalid.offlineId).length&&stock()===before-1);
  check('already encoded literal text is not decoded or escaped again',
   JSON.parse(ledger(valid.offlineId)[0].transaction_data_json).items[0].name===valid.items[0].name);

  const uncertain=makeSale();uncertain.checkoutAttemptId=randomUUID();
  uncertain.checkoutWasOnline=true;uncertain.checkoutReconcileOnly=true;
  const priorStock=stock();
  const retained=await sync([uncertain]);
  check('an unconfirmed online payment is retained without applying another tender',retained.body?.failedCount===1&&
   !retained.body.syncedIds.length&&!ledger(uncertain.offlineId).length&&stock()===priorStock);

  const protectedSale=makeSale();
  const unchanged=state(),stockBeforeDenied=stock();
  const denied=await sync([protectedSale],'apps',foreign);
  check('a different organization cannot import the tagged receipt',!denied.body?.syncedIds?.length&&state()===unchanged&&stock()===stockBeforeDenied);
  const noCsrf=await sync([protectedSale],'apps',a,false);
  check('CSRF is still required for tagged receipt synchronization',noCsrf.status!==200&&!ledger(protectedSale.offlineId).length&&stock()===stockBeforeDenied);

  // The authorized revision rebuild must preserve the same text, too. Only a
  // synthetic bill from this disposable session is amended; its number stays fixed.
  await invoke('sync',{transactionId:revisionBill});
  const original=q(`SELECT transaction_number,linked_invoice_id FROM pos_transaction WHERE transaction_id='${revisionBill}'`)[0];
  const beforeRevision=stock();
  const response=await post('Terminal','ajaxCart',{action:'amendBill',editTxId:revisionBill,editType:'QTY_CHANGE',
   editItemSeqId:'00001',newQty:'19',editReason:'Disposable literal description regression'});
  const revision=await response.json();
  check('an authorized synthetic bill revision accepts literal product text',response.status()===200&&revision.success,revision);
  const revised=q(`SELECT t.transaction_number,i.description,i.quantity,v.invoice_total FROM pos_transaction t
   JOIN invoice v ON v.invoice_id=t.linked_invoice_id JOIN invoice_item i ON i.invoice_id=v.invoice_id
   WHERE t.transaction_id='${revisionBill}' AND i.product_id='${productId}'`);
  check('revision retains invoice description and number with the correct updated total',revised.length===1&&
   revised[0].description===literalName&&revised[0].transaction_number===original.transaction_number&&
   Number(revised[0].quantity)===19&&Number(revised[0].invoice_total)===1900);
  check('revision returns only the removed unit to stock',stock()===beforeRevision+1);
  await invoke('sync',{transactionId:revisionBill});
  check('invoice retry after revision does not post stock again',stock()===beforeRevision+1);
 } catch(error) {primaryError=error;throw error;} finally {
  const drawer=q(`SELECT COALESCE(SUM(p.amount),0) AS amount FROM pos_payment p JOIN pos_transaction t
   ON t.transaction_id=p.transaction_id WHERE t.session_id='${sessionId}' AND p.payment_method='Cash'`)[0];
  const change=q(`SELECT COALESCE(SUM(change_amount),0) AS amount FROM pos_transaction WHERE session_id='${sessionId}'`)[0];
  try {await invoke('close',{sessionId,closingCash:String(Number(drawer.amount)-Number(change.amount))});}
  catch(error) {if(!primaryError)throw error;}
 }
 // Exercise all online tenders, requests lost before/after commit, re-authentication,
 // durable browser storage, acknowledgements and exactly-once stock with the same text.
 await require('./verify-checkout-outbox.cjs')({a,base,check,q,invoke,post,out,productId,literalName});
};
