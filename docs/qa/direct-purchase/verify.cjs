// Isolated stock/cost regression. Reject production and normal preview URLs.
const assert=require('node:assert/strict'),fs=require('fs'),crypto=require('crypto'),{chromium}=require('playwright');
assert.equal(process.env.DIRECT_PURCHASE_FIXTURE,'1');assert(process.env.SMOKE_PASS);
const base=process.env.DIRECT_PURCHASE_URL||'http://localhost:18106';assert(['localhost','127.0.0.1'].includes(new URL(base).hostname));assert.notEqual(new URL(base).port,'8080');
fs.mkdirSync('tmp/direct-purchase-evidence',{recursive:true});
let checks=0;const check=(condition,label)=>{assert(condition,label);console.log('PASS',++checks,label);};
(async()=>{const browser=await chromium.launch({channel:'msedge'});const contexts=[];try{
 async function login(org,user){const ctx=await browser.newContext({viewport:{width:1536,height:950},serviceWorkers:'block'});contexts.push(ctx);await ctx.route('**/*',r=>['localhost','127.0.0.1'].includes(new URL(r.request().url()).hostname)?r.continue():r.abort());const p=await ctx.newPage();p.setDefaultTimeout(20000);await p.goto(base+'/Login');await p.locator('#login_form_organizationId').fill(org);await p.locator('#login_form_username').fill(user);await p.locator('#login_form input[name=password]').fill(process.env.SMOKE_PASS);await p.getByRole('button',{name:'Sign in',exact:true}).click();await p.waitForURL('**/zenith/**');return {ctx,p};}
 async function token(p){return p.evaluate(()=>window.moqui?.webrootVue?.moquiSessionToken||document.querySelector('input[name=moquiSessionToken]')?.value);}
 async function json(ctx,path,data){const r=await ctx.request.post(base+path,{form:data,headers:{Accept:'application/json'}});const text=await r.text();try{return JSON.parse(text);}catch(e){fs.writeFileSync('tmp/direct-purchase-evidence/non-json.html',text);throw new Error('Expected JSON: '+r.status()+' '+path);}}
 const admin=await login('CITEST_A','john.doe');await admin.p.goto(base+'/qapps/zenith/Purchase/DirectPurchaseQa');await admin.p.waitForLoadState('networkidle');
 const initialized=process.env.DIRECT_UI_ONLY ? {ok:true}:await json(admin.ctx,'/qapps/zenith/Purchase/DirectPurchaseQa/initialize',{moquiSessionToken:await token(admin.p)});check(initialized.ok,'Disposable fixture initialized');
 const buyer=await login('PP_QA_A','purchase.pricing.qa'),p=buyer.p,ctx=buyer.ctx;
 await p.goto(base+'/qapps/zenith/Purchase/DirectPurchase');await p.locator('#DirectPurchaseForm').waitFor();await p.locator('.dp-save:not([disabled])').waitFor();
 const qa='/qapps/zenith/Purchase/DirectPurchaseQa/';
 async function invoke(operation,payload,expectedError=false,who=buyer){const r=await json(who.ctx,qa+'invoke',{moquiSessionToken:await token(who.p),operation,payload:JSON.stringify(payload)});const errors=Array.isArray(r.errors)?r.errors:(r.errors?[r.errors]:[]);check(!!errors.length===expectedError,operation+(expectedError?' rejected safely':' completed')+(errors.length?': '+errors.join(' '):''));return r.result;}
 const inspect=async()=>{const r=await ctx.request.get(base+qa+'inspect',{headers:{Accept:'application/json'}});return r.json();};
 const row=(productId='PP_QA_PRODUCT_A',quantity='3',unitCost='70')=>({productId,quantity,unitCost});
 const payload=(lines=[row()],requestId=crypto.randomUUID())=>({requestId,vendorPartyId:'PP_QA_VENDOR_A',facilityId:'DP_QA_STORE',linesJson:JSON.stringify(lines)});
 if(!process.env.DIRECT_UI_ONLY){let before=await inspect();check(before.lots.find(a=>a.id==='DP_QA_Z_OLD').qoh===5,'Old stock starts at five units');
 const firstForm = p.locator('#DirectPurchaseForm');
 async function choose(field, list, term) {
  await firstForm.locator(field).fill(term);
  const option = firstForm.locator(list + ' option').first();
  await p.waitForFunction(selector => document.querySelector(selector), list + ' option');
  await firstForm.locator(field).fill(await option.getAttribute('value'));
 }
 const first = {
  ...payload([row()], await firstForm.locator('input[name=requestId]').inputValue()),
  invoiceDate: await firstForm.locator('input[name=invoiceDate]').inputValue(),
  deliveryDate: await firstForm.locator('input[name=deliveryDate]').inputValue(),
  vendorInvoiceNumber: 'QA-OLD-STOCK-FREIGHT',
  freightAmount: '15',
 };
 await choose('.dp-vendor', '#dp-vendors', 'Disposable Vendor A');
 await choose('.dp-product', '.dp-line datalist', 'PP_QA_PRODUCT_A');
 await firstForm.locator('.dp-qty').fill('3');
 await firstForm.locator('.dp-cost').fill('70');
 await firstForm.locator('input[name=vendorInvoiceNumber]').fill(first.vendorInvoiceNumber);
 await firstForm.locator('.dp-charges summary').click();
 await firstForm.locator('input[name=freightAmount]').fill(first.freightAmount);
 check(/225[.,]00/.test(await firstForm.locator('.dp-total').innerText()),'Browser previews the expected total with freight');
 await firstForm.locator('.dp-save').click();
 await p.waitForFunction(() => document.querySelector('.dp-status')?.classList.contains('is-success'));
 let state=await inspect();
 const firstHeader=state.headers.find(header=>header.invoice===first.vendorInvoiceNumber);
 check(state.headers.length===1 && firstHeader?.total===225 && firstHeader?.freight===15,'Browser posts exactly one receipt with freight');check(state.lots.find(a=>a.id==='DP_QA_Z_OLD').cost===60&&state.lots.find(a=>a.id==='DP_QA_Z_OLD').qoh===5,'Receiving preserves old quantity and cost');
 const newLot=state.lots.find(a=>a.product==='PP_QA_PRODUCT_A'&&a.id!=='DP_QA_Z_OLD');check(newLot.qoh===3&&newLot.cost===75,'New stock is a separate three-unit lot at 75 including freight');check(state.masterCost===55&&state.sellingMrp===100,'Master purchase reference and selling MRP are unchanged');
 const retry=await invoke('receive',first);check(retry.duplicate&&retry.directPurchaseId===firstHeader.id,'Retry returns the original receipt');check((await inspect()).headers.length===1,'Retry creates no second receipt');await invoke('receive',{...first,linesJson:JSON.stringify([row('PP_QA_PRODUCT_A','3','71')])},true);
 const baseline=JSON.stringify(await inspect());
 for(const bad of [{vendorPartyId:'PP_QA_VENDOR_B'},{facilityId:'DP_QA_FOREIGN'},{linesJson:JSON.stringify([row('PP_QA_PRODUCT_B')])},{linesJson:JSON.stringify([row('PP_QA_PRODUCT_A','0')])},{linesJson:JSON.stringify([row('PP_QA_PRODUCT_A','1','-1')])},{linesJson:JSON.stringify([row('PP_QA_PRODUCT_A','1.0000001')])},{linesJson:JSON.stringify([row('DP_QA_BATCH')])},{linesJson:'{}'}]){await invoke('receive',{...payload(),...bad},true);check(JSON.stringify(await inspect())===baseline,'Invalid receipt leaves all stock and receipts unchanged');}
 await invoke('receive',payload([row('PP_QA_PRODUCT_A','1','80'),row('DP_QA_FAIL','1','90')]),true);check(JSON.stringify(await inspect())===baseline,'Injected failure after receiving rolls back all header/stock/ledger changes');
 const pair=payload([row('DP_QA_ZERO','2','0')]);const dupes=await Promise.all([invoke('receive',pair),invoke('receive',pair)]);check(dupes[0].directPurchaseId===dupes[1].directPurchaseId,'Concurrent retry is one atomic receipt');
 const session=await invoke('open',{terminalId:'DP_QA_TERMINAL',openingCash:0});
 async function sell(productId,quantity){const cart=await invoke('cart',{sessionId:session.sessionId,reuseOpenCart:false});await invoke('add',{transactionId:cart.transactionId,productId,quantity,taxOn:'N'});await invoke('pay',{transactionId:cart.transactionId,paymentMethod:'Cash',amount:String(Number(quantity)*100)});await invoke('complete',{transactionId:cart.transactionId});return cart.transactionId;}
 const bill1=await sell('PP_QA_PRODUCT_A','2');state=await inspect();check(state.lots.find(a=>a.id==='DP_QA_Z_OLD').qoh===3&&state.lots.find(a=>a.id===newLot.id).qoh===3,'FIFO uses the old dated lot even when its ID sorts after the new lot');
 check(state.details.filter(d=>d.reason==='POS sale '+bill1).every(d=>d.cost===60),'Sale movement records actual old-lot unit cost');
 let profit=await invoke('profit',{}),item=profit.itemList.find(r=>r.productId==='PP_QA_PRODUCT_A');check(item.cost===120&&item.profit===80,'First bill profit uses old purchase cost');
 await invoke('receive',payload([row('PP_QA_PRODUCT_A','4','90')]));profit=await invoke('profit',{});check(profit.itemList.find(r=>r.productId==='PP_QA_PRODUCT_A').profit===80,'Later receipt does not reprice an existing bill’s profit');
 const bill2=await sell('PP_QA_PRODUCT_A','6');state=await inspect();const used=state.details.filter(d=>d.reason==='POS sale '+bill2);check(used.reduce((n,d)=>n+(-d.quantity*d.cost),0)===405,'Cross-batch sale costs 405: three at 60 and three at 75 including freight');profit=await invoke('profit',{});item=profit.itemList.find(r=>r.productId==='PP_QA_PRODUCT_A');check(item.qty===8&&item.cost===525&&item.profit===275,'Combined realized profit is correct across the batch boundary');
 const immutable=JSON.stringify(state.details);await invoke('complete',{transactionId:bill2},true);check(JSON.stringify((await inspect()).details)===immutable,'Repeated checkout cannot issue stock or record cost twice');
 await invoke('receive',payload([row('PP_QA_PRODUCT_A','2','110')]));profit=await invoke('profit',{});check(profit.itemList.find(r=>r.productId==='PP_QA_PRODUCT_A').profit===275,'Another purchase leaves historical realized profit unchanged');
 await sell('DP_QA_ZERO','1');profit=await invoke('profit',{});check(profit.itemList.find(r=>r.productId==='DP_QA_ZERO').profit===100,'Explicit zero purchase cost remains a known cost');
 await sell('DP_QA_NO_COST','1');profit=await invoke('profit',{});check(profit.itemList.find(r=>r.productId==='DP_QA_NO_COST').cost===null,'Missing historical stock cost is flagged rather than guessed');
 const today=await p.locator('input[name=invoiceDate]').inputValue(),yesterday=new Date(Date.parse(today+'T12:00:00Z')-86400000).toISOString().slice(0,10),reference='QA-FREIGHT-'+Date.now();
 const charged=payload([row('DP_QA_FREIGHT','10','10'),row('DP_QA_ZERO','5','20')]);Object.assign(charged,{vendorInvoiceNumber:reference,invoiceDate:today,deliveryDate:yesterday,freightAmount:'20',otherChargesAmount:'5',discountAmount:'5',notes:'Synthetic freight receipt'});
 const chargedReceipt=await invoke('receive',charged);state=await inspect();const header=state.headers.find(h=>h.id===chargedReceipt.directPurchaseId);
 check(header.total===220&&header.freight===20&&header.other===5&&header.discount===5,'Freight, other charges and discount form the correct stock value');check(header.invoice===reference&&header.invoiceDate===today&&header.deliveryDate===yesterday&&header.notes==='Synthetic freight receipt','Invoice/delivery details and notes persist');
 check(state.lots.some(l=>l.product==='DP_QA_FREIGHT'&&l.cost===11&&l.qoh===10)&&state.lots.some(l=>l.product==='DP_QA_ZERO'&&l.cost===22&&l.qoh===5),'Charges are allocated into only the new lots by buying value');
 const chargedBefore=JSON.stringify(state);await invoke('receive',{...charged,requestId:crypto.randomUUID(),vendorInvoiceNumber:' '+reference.toLowerCase()+' '},true);check(JSON.stringify(await inspect())===chargedBefore,'Repeated supplier invoice is rejected without stock changes');
 for(const bad of [{freightAmount:'-1'},{discountAmount:'10000'},{deliveryDate:'2999-01-01'},{invoiceDate:'2026-02-30'}]){await invoke('receive',{...payload(),...bad},true);check(JSON.stringify(await inspect())===chargedBefore,'Invalid document/charge data is atomic');}
 await sell('DP_QA_FREIGHT','1');profit=await invoke('profit',{});check(profit.itemList.find(r=>r.productId==='DP_QA_FREIGHT').profit===89,'Realized profit includes allocated freight cost');
 const viewer=await login('PP_QA_A','direct.purchase.viewer');await viewer.p.goto(base+'/qapps/zenith/Purchase/DirectPurchase');await viewer.p.waitForLoadState('networkidle');check(await viewer.p.locator('.dp-save').count()===0,'View-only user has no receipt button');
 const deniedBefore=JSON.stringify(await inspect());const denied=await viewer.ctx.request.post(base+'/qapps/zenith/Purchase/DirectPurchase/receive',{form:{...payload(),moquiSessionToken:await token(viewer.p)},headers:{Accept:'application/json'}});const denial=await denied.text();check(new URL(denied.url()).pathname==='/qapps/zenith/Dashboard'||/view.only|not authorized|cannot|can.t make changes/i.test(denial)||[401,403].includes(denied.status()),'View-only route rejects receiving');check(JSON.stringify(await inspect())===deniedBefore,'Denied receipt changes no stock');
 }
 for(const shell of ['apps','qapps']){
  await p.goto(base+'/'+shell+'/zenith/Purchase/FindPurchaseOrder');
  const nav = p.locator(shell === 'apps' ? '#z-subnav' : '#zq-subnav');
  const tab = nav.getByRole('link', {name:'Direct Purchase',exact:true});
  await tab.waitFor({state:'visible'});
  await tab.click();
  await p.waitForURL('**/' + shell + '/zenith/Purchase/DirectPurchase');
  await p.locator('.dp-save:not([disabled])').waitFor();
  check(await p.locator('#DirectPurchaseForm').isVisible(),shell+' opens the form from the Purchase Orders tab row');
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  const form=p.locator('#DirectPurchaseForm');await form.locator('.dp-vendor').fill('Disposable Vendor A');await p.waitForFunction(()=>document.querySelector('#dp-vendors option'));
  const vendor=await form.locator('#dp-vendors option').first().getAttribute('value');await form.locator('.dp-vendor').fill(vendor);
  await form.locator('.dp-product').fill('DP_QA_BATCH');await p.waitForFunction(()=>document.querySelector('.dp-line datalist option'));
  const product=await form.locator('.dp-line datalist option').first().getAttribute('value');await form.locator('.dp-product').fill(product);await form.locator('.dp-cost').fill('35.25');await form.locator('.dp-qty').fill('1.5');await form.locator('.dp-batch').fill('QA '+shell);await form.locator('input[name=vendorInvoiceNumber]').fill('UI-'+shell+'-'+Date.now());await form.locator('.dp-charges summary').click();await form.locator('input[name=freightAmount]').fill('2');await form.locator('input[name=otherChargesAmount]').fill('1');await form.locator('input[name=discountAmount]').fill('1');check(/54[.,]88/.test(await form.locator('.dp-total').innerText()),'UI total includes freight/other charges and discount');
  await form.locator('.dp-save').click();await p.waitForFunction(()=>document.querySelector('.dp-status')?.classList.contains('is-success'));check(await form.locator('.dp-product').inputValue()==='','Successful UI receipt starts a clean next product row');
  await p.reload();await p.locator('#directPurchase .dp-history').waitFor();await p.locator('.dp-history>details').first().locator('summary').click();check((await p.locator('.dp-history').innerText()).includes('Synthetic குண்டு உளுந்து'),'Recent history preserves regional product names');check(await p.locator('.dp-history td b').count()===0,'Product markup is displayed as literal text');
  for(const width of [1536,390]){await p.setViewportSize({width,height:950});await p.evaluate(()=>scrollTo(0,0));await p.screenshot({path:'tmp/direct-purchase-evidence/'+shell+'-'+width+'.png'});check(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),shell+' '+width+' viewport has no page overflow');}
  check(errors.length===0,shell+' no browser exceptions');await p.setViewportSize({width:1536,height:950});
 }
 console.log('COMPLETE',checks,'assertions');
}finally{for(const ctx of contexts)await ctx.close();await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1});
