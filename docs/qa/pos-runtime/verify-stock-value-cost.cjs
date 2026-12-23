// Existing disposable B-shop fixture; all changed product fields are restored in finally.
module.exports=async function({foreign,base,check,q}) {
 if(!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(base))throw Error('Disposable loopback required');
 const id='POS_QA_B_A4',facility='POS_QA_B_FAC';
 const product=()=>q(`SELECT product_id,purchase_price,mrp_amount FROM product WHERE product_id='${id}'`)[0];
 const assets=()=>q(`SELECT asset_id,quantity_on_hand_total,available_to_promise_total,acquire_cost,valuation_rate FROM asset WHERE product_id='${id}' ORDER BY asset_id`);
 const original=product(),snapshot=JSON.stringify(assets());
 const cost=Number(original.mrp_amount)/2;
 check('stock-value fixture has known selling and receipt prices',Number(original.mrp_amount)===100&&cost===50&&assets().some(a=>a.asset_id==='POS_QA_B_A4_STOCK'&&Number(a.valuation_rate)===80&&Number(a.acquire_cost)===70));
 const save=async value=>{
  const r=await foreign.c.request.post(`${base}/apps/zenith/Inventory/EditProduct/updateProduct`,{
   form:{moquiSessionToken:foreign.t,productId:id,purchasePrice:value==null?'':String(value)},maxRedirects:0});
  check('purchase price is saved through the native product editor',[200,302,303].includes(r.status()),{status:r.status()});
 };
 const amount=text=>Number(text.replace(/[^0-9.-]/g,''));
 const page=await foreign.c.newPage();
 try {
  for(const price of [cost,0,null]) {
   await save(price);
   check('stored purchase price retains zero versus missing',price==null?product().purchase_price==null:Number(product().purchase_price)===price);
   const expected=Number(q(`SELECT coalesce(sum(quantity_on_hand_total*coalesce(${price==null?'null':price},valuation_rate,acquire_cost,${Number(original.mrp_amount)},0)),0) AS value_total FROM asset WHERE owner_party_id='POS_QA_B' AND product_id='${id}' AND facility_id='${facility}' AND asset_type_enum_id='AstTpInventory' AND quantity_on_hand_total>0`)[0].value_total);
   for(const shell of ['apps','qapps']) {
    await page.goto(`${base}/${shell}/zenith/Inventory/StockLevels?facilityId=${facility}&pseudoId=${id}&pseudoId_op=equals`,{waitUntil:'networkidle'});
    const table=page.locator('table, .table').filter({has:page.getByText(id,{exact:true})}).first();await table.waitFor();
    const headers=await table.locator(shell==='apps'?'thead tr:last-child th':'.thead .th').allTextContents();
    const column=headers.findIndex(t=>/Stock Value/.test(t));
    const rows=table.locator(shell==='apps'?'tbody tr':'.tbody .tr').filter({hasText:id});
    check(`${shell} Stock Levels exposes its value column`,column>=0&&await rows.count()===1,{headers});
    check(`${shell} stock value uses ${price==null?'receipt cost fallback':price===0?'explicit zero':'purchase cost'}`,
     amount(await rows.first().locator(shell==='apps'?'td':'.td').nth(column).innerText())===expected,{expected});
    const total=Number(q(`SELECT coalesce(sum(a.quantity_on_hand_total*coalesce(p.purchase_price,a.valuation_rate,a.acquire_cost,p.mrp_amount,0)),0) AS stock_value FROM asset a JOIN product p ON p.product_id=a.product_id WHERE a.owner_party_id='POS_QA_B' AND p.owner_party_id='POS_QA_B' AND a.asset_type_enum_id='AstTpInventory' AND p.product_type_enum_id='PtAsset' AND a.quantity_on_hand_total>0`)[0].stock_value);
    await page.goto(`${base}/${shell}/zenith/pos/Stock/StockList`,{waitUntil:'networkidle'});
    const card=page.locator('.z-statcell').filter({hasText:'Total Inventory Value'});
    check(`${shell} POS stock total matches independent cost-price SQL`,amount(await card.locator('.z-statnum').innerText())===Number(total.toFixed(2)));
    check(`${shell} stock valuation label describes the fallback`,(await card.innerText()).includes('Purchase price, receipt cost, then MRP'));
   }
   check('stock quantities and lot costs are unchanged by price edits',JSON.stringify(assets())===snapshot);
  }
 } finally {
  await save(original.purchase_price);
  check('original fixture purchase price is restored',original.purchase_price==null?product().purchase_price==null:Number(product().purchase_price)===Number(original.purchase_price));
  await page.close();
 }
};
