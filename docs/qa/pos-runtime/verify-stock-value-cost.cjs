// Existing disposable B-shop fixture. Exercise the real company opt-in and product editor.
module.exports=async function({foreign,base,check,q}) {
 if(!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(base))throw Error('Disposable loopback required');
 const id='POS_QA_B_A4',facility='POS_QA_B_FAC',key='STOCK_VALUE_PURCHASE_PRICE';
 const product=()=>q(`SELECT product_id,purchase_price,mrp_amount FROM product WHERE product_id='${id}'`)[0];
 const assets=()=>q(`SELECT asset_id,quantity_on_hand_total,available_to_promise_total,acquire_cost,valuation_rate FROM asset WHERE product_id='${id}' ORDER BY asset_id`);
 const policy=org=>q(`SELECT setting_value FROM company_settings WHERE organization_party_id='${org}' AND setting_key='${key}'`)[0]?.setting_value;
 const original=product(),originalPolicy=policy('POS_QA_B'),otherPolicy=policy('POS_QA_A'),snapshot=JSON.stringify(assets());
 const cost=Number(original.mrp_amount)/2;
 check('stock-value fixture has known selling and receipt prices',Number(original.mrp_amount)===100&&cost===50&&assets().some(a=>a.asset_id==='POS_QA_B_A4_STOCK'&&Number(a.valuation_rate)===80&&Number(a.acquire_cost)===70));
 const postPolicy=async value=>foreign.c.request.post(`${base}/apps/zenith/Settings/CompanySetup/saveStockValuationPolicy`,{
  form:{moquiSessionToken:foreign.t,stockValuePurchasePrice:value,organizationPartyId:'POS_QA_A'},maxRedirects:0});
 const setPolicy=async value=>{
  const r=await postPolicy(value);
  check('company valuation policy is saved through its native administrator workflow',[200,302,303].includes(r.status())&&policy('POS_QA_B')===value,{status:r.status(),value});
  check('posted organization cannot change another company policy',policy('POS_QA_A')===otherPolicy);
 };
 const save=async value=>{
  const r=await foreign.c.request.post(`${base}/apps/zenith/Inventory/EditProduct/updateProduct`,{
   form:{moquiSessionToken:foreign.t,productId:id,purchasePrice:value==null?'':String(value)},maxRedirects:0});
  check('purchase price is saved through the native product editor',[200,302,303].includes(r.status()),{status:r.status()});
 };
 const amount=text=>Number(text.replace(/[^0-9.-]/g,''));
 const page=await foreign.c.newPage();
 try {
  await setPolicy('N');
  await postPolicy('invalid');
  check('invalid policy does not enable purchase-price valuation',policy('POS_QA_B')==='N');
  for(const enabled of [false,true]) {
   await setPolicy(enabled?'Y':'N');
   for(const price of [cost,0,null]) {
    await save(price);
    check('stored purchase price retains zero versus missing',price==null?product().purchase_price==null:Number(product().purchase_price)===price);
    const quantity=assets().reduce((n,a)=>n+Math.max(0,Number(a.quantity_on_hand_total)),0);
    const expected=quantity*(enabled&&price>0?price:80);
    const positive=field=>`CASE WHEN ${field}>0 THEN ${field} ELSE NULL END`;
    const optedRate='coalesce('+['p.purchase_price','a.valuation_rate','a.acquire_cost','a.mrp_amount','p.mrp_amount'].map(positive).join(',')+',0)';
    const total=Number(q(enabled?
     `SELECT coalesce(sum(a.quantity_on_hand_total*${optedRate}),0) AS stock_value FROM asset a LEFT JOIN product p ON p.product_id=a.product_id AND p.owner_party_id='POS_QA_B' WHERE a.owner_party_id='POS_QA_B' AND a.asset_type_enum_id='AstTpInventory' AND a.quantity_on_hand_total>0`:
     `SELECT coalesce(sum(coalesce(a.quantity_on_hand_total,0)*coalesce(p.mrp_amount,0)),0) AS stock_value FROM product p LEFT JOIN asset a ON a.product_id=p.product_id WHERE p.owner_party_id='POS_QA_B' AND p.product_type_enum_id='PtAsset'`)[0].stock_value);
    for(const shell of ['apps','qapps']) {
     await page.goto(`${base}/${shell}/zenith/Inventory/StockLevels?facilityId=${facility}&pseudoId=${id}&pseudoId_op=equals`,{waitUntil:'networkidle'});
     const table=page.locator('table, .table').filter({has:page.getByText(id,{exact:true})}).first();await table.waitFor();
     const headers=await table.locator(shell==='apps'?'thead tr:last-child th':'.thead .th').allTextContents();
     const column=headers.findIndex(t=>/Stock Value/.test(t));
     const rows=table.locator(shell==='apps'?'tbody tr':'.tbody .tr').filter({hasText:id});
     check(`${shell} Stock Levels exposes its value column`,column>=0&&await rows.count()===1,{headers});
     const label=!enabled?'default-off keeps receipt cost':price>0?'opt-in purchase cost':price===0?'opt-in zero purchase price falls through':'opt-in receipt cost fallback';
     check(`${shell} stock value: ${label}`,amount(await rows.first().locator(shell==='apps'?'td':'.td').nth(column).innerText())===expected,{expected});
     await page.goto(`${base}/${shell}/zenith/pos/Stock/StockList`,{waitUntil:'networkidle'});
     const card=page.locator('.z-statcell').filter({hasText:'Total Inventory Value'});
     check(`${shell} POS ${enabled?'opt-in':'legacy'} stock total matches independent SQL`,amount(await card.locator('.z-statnum').innerText())===Number(total.toFixed(2)),{expected:total});
     check(`${shell} stock valuation label describes the active policy`,(await card.innerText()).includes(enabled?'Purchase price, receipt cost, then lot or product MRP':'Based on MRP (existing policy)'));
    }
    check('stock quantities and lot costs are unchanged by price and policy edits',JSON.stringify(assets())===snapshot);
   }
  }
 } finally {
  await save(original.purchase_price);
  await setPolicy(originalPolicy==='Y'?'Y':'N');
  check('original fixture purchase price and effective policy are restored',(original.purchase_price==null?product().purchase_price==null:Number(product().purchase_price)===Number(original.purchase_price))&&policy('POS_QA_B')===(originalPolicy==='Y'?'Y':'N'));
  await page.close();
 }
};
