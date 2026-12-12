// Completed pre-atomic-checkout bills must preserve imported opening balances.
module.exports=async function({a,foreign,base,check,q,invoke,post}) {
 const denied=await post('PosQaAcceptance','legacyStockFixture',{withHistory:'N'},foreign);
 check('legacy stock fixture rejects a foreign tenant',denied.status()===403);
 for(const withHistory of ['Y','N']) {
  const response=await post('PosQaAcceptance','legacyStockFixture',{withHistory});
  check('creates a guarded legacy stock fixture',response.ok());
  const {productId,sku,assetId,transactionId}=await response.json();
  const stock=()=>q(`SELECT quantity_on_hand_total AS physical,available_to_promise_total AS free FROM asset WHERE asset_id='${assetId}'`)[0];
  const bill=()=>q(`SELECT * FROM pos_transaction WHERE transaction_id='${transactionId}'`)[0];
  check('legacy fixture starts at 101 physical and 81 free without posting stock',Number(stock().physical)===101&&Number(stock().free)===81&&bill().stock_posted!=='Y');
  const result=await invoke('sync',{transactionId});
  check('legacy invoice sync deducts two units from the actual opening balance '+withHistory,
   Number(stock().physical)===99&&Number(stock().free)===79&&bill().stock_posted==='Y'&&bill().linked_invoice_id===result.invoiceId);
  const details=()=>q(`SELECT * FROM asset_detail WHERE asset_id='${assetId}' ORDER BY asset_detail_id`);
  const after=JSON.stringify(details());
  check('legacy sale writes a two-unit stock audit',details().some(d=>Number(d.quantity_on_hand_diff)===-2&&Number(d.available_to_promise_diff)===-2));
  const retry=await invoke('sync',{transactionId});
  check('legacy invoice replay does not double deduct '+withHistory,retry.invoiceId===result.invoiceId&&Number(stock().physical)===99&&Number(stock().free)===79&&JSON.stringify(details())===after);
  for(const shell of ['apps','qapps']) {
   const suffix=shell==='qapps'?'.qvt':'';
   const page=await a.c.request.get(`${base}/${shell}/zenith/Inventory/StockLevels${suffix}?facilityId=POS_QA_A_FAC&pseudoId=${encodeURIComponent(sku)}&pseudoId_op=equals`);
   const body=await page.text();
   check(shell+' renders the reconciled legacy stock',page.ok()&&body.includes(sku)&&/\b99(?:\.0+)?\b/.test(body)&&/\b79(?:\.0+)?\b/.test(body));
  }
 }
};
