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
 await p.goto(base+'/qapps/zenith/Purchase/DirectPurchase');await p.locator('#DirectPurchaseForm').waitFor();await p.locator('#DirectPurchaseForm[data-ready]').waitFor();
 // Vendors and products are picked from a list; the box keeps only the name.
 async function choose(form, field, term) {
  await form.locator(field).fill(term);
  await form.locator('.dp-list:not([hidden]) .dp-option').first().waitFor();
  await form.locator('.dp-list:not([hidden]) .dp-option').first().click();
 }
 const qa='/qapps/zenith/Purchase/DirectPurchaseQa/';
 async function invoke(operation,payload,expectedError=false,who=buyer){const r=await json(who.ctx,qa+'invoke',{moquiSessionToken:await token(who.p),operation,payload:JSON.stringify(payload)});const errors=Array.isArray(r.errors)?r.errors:(r.errors?[r.errors]:[]);check(!!errors.length===expectedError,operation+(expectedError?' rejected safely':' completed')+(errors.length?': '+errors.join(' '):''));return r.result;}
 const inspect=async()=>{const r=await ctx.request.get(base+qa+'inspect',{headers:{Accept:'application/json'}});return r.json();};
 const row=(productId='PP_QA_PRODUCT_A',quantity='3',unitCost='70')=>({productId,quantity,unitCost});
 const payload=(lines=[row()],requestId=crypto.randomUUID())=>({requestId,vendorPartyId:'PP_QA_VENDOR_A',facilityId:'DP_QA_STORE',linesJson:JSON.stringify(lines)});
 if(!process.env.DIRECT_UI_ONLY){let before=await inspect();check(before.lots.find(a=>a.id==='DP_QA_Z_OLD').qoh===5,'Old stock starts at five units');
 const firstForm = p.locator('#DirectPurchaseForm');
 const first = {
  ...payload([row()], await firstForm.locator('input[name=requestId]').inputValue()),
  invoiceDate: await firstForm.locator('input[name=invoiceDate]').inputValue(),
  deliveryDate: await firstForm.locator('input[name=deliveryDate]').inputValue(),
  vendorInvoiceNumber: 'QA-OLD-STOCK-FREIGHT',
  pricesIncludeGst: 'X',
  freightAmount: '15',
 };
 await choose(firstForm, '.dp-vendor', 'Disposable Vendor A');
 await choose(firstForm, '.dp-product', 'PP_QA_PRODUCT_A');
 check(await firstForm.locator('.dp-added-box').count()===1 && await firstForm.locator('[name=pricesIncludeGst][type=radio]').count()===0,'A shop with no GST on sales sees one GST tick');
 await firstForm.locator('.dp-qty').fill('3');
 await firstForm.locator('.dp-cost').fill('70');
 await p.keyboard.press('F6');
 await firstForm.locator('input[name=vendorInvoiceNumber]').fill(first.vendorInvoiceNumber);
 await firstForm.locator('input[name=freightAmount]').fill(first.freightAmount);
 check(/225[.,]00/.test(await firstForm.locator('.dp-total').innerText()),'Browser previews the expected total with freight');
 await firstForm.locator('.dp-save').click();
 await p.locator('.dp-done:not([hidden])').waitFor();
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
 async function sell(productId,quantity,price=100){const cart=await invoke('cart',{sessionId:session.sessionId,reuseOpenCart:false});await invoke('add',{transactionId:cart.transactionId,productId,quantity,taxOn:'N'});await invoke('pay',{transactionId:cart.transactionId,paymentMethod:'Cash',amount:String(Number(quantity)*price)});await invoke('complete',{transactionId:cart.transactionId});return cart.transactionId;}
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
 // How GST reaches the stock cost follows the shop's own setting (Company Setup). Not set means its sales bills have no GST.
 const gstBill=(cost,way,extra={})=>({...payload([row('DP_QA_GST','10',cost)]),pricesIncludeGst:way,...extra});
 const gstCost=async bill=>{const receipt=await invoke('receive',bill);const now=await inspect();return {cost:now.lots.filter(l=>l.product==='DP_QA_GST').sort((a,b)=>a.id.localeCompare(b.id,undefined,{numeric:true})).at(-1).cost,total:now.headers.find(h=>h.id===receipt.directPurchaseId).total};};
 const checkLastPrice=async expected=>{
  for(const shell of ['apps','qapps']){
   const response=await ctx.request.get(`${base}/${shell}/zenith/Purchase/DirectPurchase/products?term=DP_QA_GST`,{headers:{Accept:'application/json'}});
   assert(response.ok());
   const product=(await response.json()).find(item=>item.value==='DP_QA_GST');
   check(product?.lastPrice===expected,`${shell} last entered price is ${expected}`);
  }
 };
 const setSalesGst=async value=>{const r=await json(admin.ctx,'/qapps/zenith/Purchase/DirectPurchaseQa/salesGst',{moquiSessionToken:await token(admin.p),value});check(r.ok,'Sales GST setting is '+value);};
 assert.deepEqual(await gstCost(gstBill('100','A')),{cost:118,total:1180});check(true,'GST added on the bill is part of the cost when sales have no GST');
 await sell('DP_QA_GST','1',150);profit=await invoke('profit',{});check(profit.itemList.find(r=>r.productId==='DP_QA_GST').profit===32,'Bought at 100 plus 18% GST and sold at 150 without GST earns 32');
 assert.deepEqual(await gstCost(gstBill('118','X')),{cost:118,total:1180});check(true,'A price typed with its GST is the full cost');
 assert.deepEqual(await gstCost(gstBill('100','A',{discountAmount:'100',freightAmount:'50'})),{cost:111.2,total:1112});check(true,'A discount before GST also saves its share of the GST');
 await checkLastPrice('100.00 + GST');
 let gstBefore=JSON.stringify(await inspect());for(const way of ['Y','N'])await invoke('receive',gstBill('100',way),true);await invoke('receive',{...payload([row('DP_QA_ZERO','1','100')]),pricesIncludeGst:'A'},true);check(JSON.stringify(await inspect())===gstBefore,'Leaving GST out of the cost, or guessing a missing rate, is rejected');
 await setSalesGst('Y');
 assert.deepEqual(await gstCost(gstBill('100','N')),{cost:100,total:1000});
 await checkLastPrice('100.00 + GST');
 assert.deepEqual(await gstCost(gstBill('118','Y')),{cost:100,total:1000});check(true,'A shop that adds GST on sales keeps GST out of the cost');
 await checkLastPrice('118.00 with GST');
 assert.deepEqual(await gstCost(gstBill('118','Y',{discountAmount:'118'})),{cost:90,total:900});assert.deepEqual(await gstCost(gstBill('100','N',{discountAmount:'100'})),{cost:90,total:900});check(true,'The same bill with a discount gives the same cost whether its prices include GST or not');
 gstBefore=JSON.stringify(await inspect());await invoke('receive',gstBill('100','Z'),true);await invoke('receive',gstBill('100','A'),true);check(JSON.stringify(await inspect())===gstBefore,'GST is not added to the cost of that shop');
 // One question on screen. Yes means the price typed has GST in it; GST added below the items is a switch in Bill details.
 for(const shell of ['apps','qapps']){
  await p.goto(base+'/'+shell+'/zenith/Purchase/DirectPurchase');await p.locator('#DirectPurchaseForm[data-ready]').waitFor();
  const form=p.locator('#DirectPurchaseForm'),below=form.locator('.dp-below-box'),total=()=>form.locator('.dp-total').innerText();
  const heads=()=>form.locator('.dp-cols>span').evaluateAll(all=>all.filter(s=>s.offsetWidth&&s.textContent.startsWith('Price')).map(s=>s.textContent)),stored=()=>form.evaluate(f=>new FormData(f).get('pricesIncludeGst'));
  check((await form.locator('.dp-gst').first().innerText()).replace(/\s+/g,' ').trim()==='GST bill? F2 No Yes',shell+' asks one GST question');
  await choose(form,'.dp-product','DP_QA_GST');await form.locator('.dp-cost').fill('118');assert.deepEqual([await stored(),await heads()],['X',['Price']]);
  await p.screenshot({path:'tmp/direct-purchase-evidence/gst-no-'+shell+'.png'});
  const enterFrom=async()=>{await form.locator('#dp-discount').focus();await p.keyboard.press('Enter');return p.evaluate(()=>document.activeElement.id||document.activeElement.className);};
  await p.keyboard.press('F6');assert.equal(await below.isVisible(),false);assert.equal(await enterFrom(),'dp-note');check(true,shell+' Enter goes from Discount to Note while the hidden switch sits between them');await p.keyboard.press('F6');
  await choose(form,'.dp-vendor','Disposable Vendor A');assert.deepEqual([await stored(),await below.isChecked()],['Y',false]);check(true,shell+' a vendor whose last bill had GST at the bottom starts at Yes with the switch off');
  assert.deepEqual([await heads(),await total()],[['Price with GST'],'118.00']);check(true,shell+' Yes takes a price with GST');await p.screenshot({path:'tmp/direct-purchase-evidence/gst-yes-'+shell+'.png'});
  await p.keyboard.press('F6');assert.equal(await enterFrom(),'dp-below-box');await below.check();await form.locator('.dp-cost').fill('100');assert.deepEqual([await stored(),await heads(),await total()],['N',['Price before GST','Price with GST'],'118.00']);await p.screenshot({path:'tmp/direct-purchase-evidence/gst-bottom-'+shell+'.png'});
  await p.setViewportSize({width:390,height:950});check(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),shell+' Bill details with the switch fits a phone');await p.screenshot({path:'tmp/direct-purchase-evidence/gst-phone-'+shell+'.png'});await p.setViewportSize({width:1536,height:950});
  await p.keyboard.press('F6');check((await form.locator('.dp-filled').innerText()).includes('Prices without GST'),shell+' says so while Bill details is closed');
  await p.keyboard.press('F2');assert.equal(await stored(),'X');await p.keyboard.press('F2');assert.deepEqual([await stored(),await below.isChecked()],['Y',false]);check(true,shell+' F2 changes between No and Yes');
  await choose(form,'.dp-product','DP_QA_ZERO');await form.locator('.dp-cost').last().fill('10');await form.locator('.dp-save').click();
  check((await form.locator('.dp-error').allInnerTexts()).join(' ').includes('open Bill details and tick Prices on this bill are without GST'),shell+' a missing GST rate points to the switch');
 }
 // Receiving also saves the vendor's bill, so the shop owes the entry's total. Each step is saved on its own: stock, bill, payment.
 const prepare=async(step,extra={})=>{const r=await json(admin.ctx,qa+'prepare',{moquiSessionToken:await token(admin.p),step,...extra});check(r.ok,'Prepared '+step);};
 const send=async(path,data,who=buyer)=>json(who.ctx,'/qapps/zenith/Purchase/DirectPurchase/'+path,{...data,moquiSessionToken:await token(who.p)});
 const entryBill=async id=>(await ctx.request.get(base+qa+'entryBill?id='+id,{headers:{Accept:'application/json'}})).json();
 const buy=async bill=>{const reply=await send('receive',bill);assert(reply.ok,JSON.stringify(reply));return {reply,bill:await entryBill(reply.directPurchaseId)};};
 const pickFrom=(from,keys)=>Object.fromEntries(keys.map(k=>[k,from[k]]));
 let made=await buy({...gstBill('100','X'),vendorInvoiceNumber:'OWE-1'});
 assert.deepEqual(pickFrom(made.bill,['due','tax','status','vendor','number','gst','itc','received','linkedReceipts','pending']),{due:1000,tax:0,status:'InvoiceReceived',vendor:'PP_QA_VENDOR_A',number:'OWE-1',gst:'X',itc:'N',received:true,linkedReceipts:1,pending:'N'});
 assert.deepEqual([made.reply.invoiceId,made.reply.due,made.reply.paid,made.reply.notes],[made.bill.invoiceId,1000,0,[]]);check(true,'Ten pieces at 100 without GST: 1,000 is owed to the vendor');
 made=await buy({...gstBill('118','Y'),vendorInvoiceNumber:'OWE-2'});assert.deepEqual(pickFrom(made.bill,['due','taxable','tax','gst','itc']),{due:1180,taxable:1000,tax:180,gst:'Y',itc:'N'});check(/no valid GSTIN/.test(made.reply.notes.join(' ')),'GST credit is not counted for a vendor without a GSTIN, and the shop is told');
 await prepare('vendorTax',{gstin:'33AAAAA0000A1ZP',state:'33'});made=await buy(gstBill('118','Y'));check(made.bill.due===1180&&made.bill.itc==='N'&&!made.bill.gstin&&/no valid GSTIN/.test(made.reply.notes.join(' ')),'A mistyped GSTIN is never used for GST credit');
 await prepare('vendorTax',{gstin:'29ABCDE1234F1ZW',state:'29'});
 made=await buy({...gstBill('100','N',{discountAmount:'100',freightAmount:'50',otherChargesAmount:'5'}),vendorInvoiceNumber:'OWE-3'});
 assert.deepEqual(pickFrom(made.bill,['due','tax','gst','itc','gstin']),{due:1117,tax:162,gst:'N',itc:'Y',gstin:'29ABCDE1234F1ZW'});check(made.reply.notes.length===0,'A GST bill with a GSTIN and a number counts for GST credit; freight, charges and discount are owed too');
 made=await buy(gstBill('118','Y'));check(made.bill.due===1180&&made.bill.itc==='N'&&/bill number/.test(made.reply.notes.join(' ')),'Without a bill number the money is owed and GST credit is not counted');
 const odd={...payload([row('DP_QA_GST','3','33.33'),row('DP_QA_GST','7','11.11')]),pricesIncludeGst:'Y',discountAmount:'10.01',vendorInvoiceNumber:'OWE-4'};
 made=await buy(odd);check(Math.abs(made.bill.total-167.75)<0.001&&made.bill.due===168&&made.bill.linkedReceipts===2,'An uneven discount still adds up to the paisa, rounded to the rupee like every bill');
 let again=await send('receive',odd);let after=await entryBill(again.directPurchaseId);check(again.duplicate&&after.invoiceId===made.bill.invoiceId&&after.bills===made.bill.bills,'A retry makes no second bill');
 const twin={...gstBill('100','X'),vendorInvoiceNumber:'OWE-5'};const both=await Promise.all([send('receive',twin),send('receive',twin)]);check(both.every(r=>r.ok)&&both[0].invoiceId===both[1].invoiceId&&(await entryBill(both[0].directPurchaseId)).bills===made.bill.bills+1,'Two clicks at once make one bill');
 made=await buy(payload([row('DP_QA_ZERO','2','0')]));check(!made.bill.invoiceId&&made.bill.pending==='N'&&made.reply.due===0,'Free goods owe nothing and make no bill');
 await prepare('vendorTax');made=await buy({...gstBill('118','Y'),vendorInvoiceNumber:'OWE-6'});assert.deepEqual(pickFrom(made.bill,['due','tax','gst','itc']),{due:1180,tax:0,gst:'X',itc:'N'});check(/state/.test(made.reply.notes.join(' ')),'A vendor without a state never blocks the entry: the full amount is owed, without GST credit');
 await prepare('vendorTax',{gstin:'29ABCDE1234F1ZW',state:'29'});
 // Several deliveries at once, without bill numbers, must not block each other.
 const rush=await Promise.all(Array.from({length:8},()=>send('receive',gstBill('100','X'))));check(rush.every(r=>r.ok&&r.invoiceId&&r.due===1000),'Eight deliveries at once each get a bill: '+JSON.stringify(rush.flatMap(r=>r.notes||r.errors)).slice(0,200));
 // A till sells the same product while bills are being saved. invoke stops the run on any till error.
 const tillSales=(async()=>{for(let i=0;i<6;i++)await sell('PP_QA_PRODUCT_A','1');})(),meanwhile=Promise.all(Array.from({length:12},()=>send('receive',{...payload([row('PP_QA_PRODUCT_A','2','70')]),pricesIncludeGst:'X'})));
 await tillSales;check((await meanwhile).every(r=>r.ok&&r.due===140),'A till keeps selling while purchase bills are saved');
 check(!(await send('saveBill',{})).ok,'Saving a bill without an entry is refused');
 await invoke('receive',{...payload([row('DP_QA_ZERO','1','100')]),pricesIncludeGst:'N'},true);check(true,'GST at the bottom needs a GST rate, or too little would be owed');
 // A bill typed by hand with the same number is never doubled. The stock is still received.
 made=await buy({...gstBill('100','X'),vendorInvoiceNumber:'PP_QA_BILL_A',invoiceDate:'2026-01-05',paidNow:'Y'});check(!made.bill.invoiceId&&made.bill.pending==='Y'&&/already exists/.test(made.reply.notes.join(' '))&&/payment is not saved either/.test(made.reply.notes.join(' ')),'A number that already has a bill makes no second one, and says so');
 const began=Date.now();made=await buy({...payload(Array.from({length:100},(_,i)=>row('DP_QA_GST','3',String(10+i/100)))),pricesIncludeGst:'N',discountAmount:'7.77',vendorInvoiceNumber:'OWE-100'});const took=Date.now()-began;check(made.bill.linkedReceipts===100&&made.bill.due===3706&&took<20000,'A 100-line entry is billed in '+took+' ms');
 // An entry whose bill could not be saved gets it later. Older entries never do.
 let late=await invoke('receive',{...gstBill('100','X'),vendorInvoiceNumber:'OWE-7'});check((await entryBill(late.directPurchaseId)).pending==='Y','Stock alone waits for its bill');
 let saved=await send('saveBill',{directPurchaseId:late.directPurchaseId});check(saved.ok&&saved.due===1000&&(await entryBill(late.directPurchaseId)).due===1000,'The waiting bill can be saved later');
 late=await invoke('receive',gstBill('100','X'));await prepare('oldEntry',{value:late.directPurchaseId});const oldCount=(await entryBill(late.directPurchaseId)).bills;
 saved=await send('saveBill',{directPurchaseId:late.directPurchaseId});check(!saved.ok&&(await entryBill(late.directPurchaseId)).bills===oldCount,'An entry from before this change never gets a bill');
 await prepare('foreignEntry');saved=await send('saveBill',{directPurchaseId:'DP_QA_FOREIGN_ENTRY'});check(!saved.ok&&(await entryBill('DP_QA_FOREIGN_ENTRY')).pending==='Y','Another company’s entry cannot be billed');
 late=await invoke('receive',gstBill('100','X'));await p.goto(base+'/apps/zenith/Purchase/DirectPurchase');await p.locator('#DirectPurchaseForm[data-ready]').waitFor();await p.keyboard.press('F10');
 const waiting=p.locator('#dp-recent details[data-entry="'+late.directPurchaseId+'"]');check((await waiting.innerText()).includes('Bill not saved'),'Recent entries marks an entry without its bill');
 await waiting.locator('summary').click();await waiting.locator('[data-bill]').click();await waiting.getByText('Bill saved. You owe ₹1,000.00.').waitFor();check((await entryBill(late.directPurchaseId)).due===1000,'Save the bill works from Recent entries');
 // Paid now, from the shop's own cash.
 await prepare('cashbook',{value:'Y'});await invoke('money',{payloadJson:JSON.stringify({kind:'ACCOUNT',requestId:crypto.randomUUID(),amount:'5000',name:'Synthetic shop cash',accountType:'CASH',date:today})});
 await invoke('money',{payloadJson:JSON.stringify({kind:'ACCOUNT',requestId:crypto.randomUUID(),amount:'5000',name:'Another synthetic bank',accountType:'BANK',date:today})});
 const payables=async()=>{await p.goto(base+'/apps/zenith/pos/OwnerDashboard');const hit=(await p.locator('body').innerText()).match(/Total Payables[^0-9]*([\d,]+)/i);assert(hit,'Total Payables is on the Owner Dashboard');return Number(hit[1].replace(/,/g,''));};
 for(const shell of ['apps','qapps']){
  await p.goto(base+'/'+shell+'/zenith/Purchase/DirectPurchase');await p.locator('#DirectPurchaseForm[data-ready]').waitFor();
  const form=p.locator('#DirectPurchaseForm'),owe=()=>form.locator('.dp-owe').innerText(),account=form.locator('.dp-account'),recent=p.locator('#dp-recent details').first();
  const fill=async()=>{await choose(form,'.dp-vendor','Disposable Vendor A');await choose(form,'.dp-product','DP_QA_GST');await form.locator('.dp-gst-pick label',{hasText:'Yes'}).first().click();await form.locator('.dp-cost').fill('118');};
  await fill();assert.deepEqual([await owe(),await account.isVisible()],['You will owe Disposable Vendor A ₹118.00.',false]);check(true,shell+' says what will be owed');await p.screenshot({path:'tmp/direct-purchase-evidence/owe-'+shell+'.png'});
  await form.locator('.dp-save').click();await p.locator('.dp-done:not([hidden])').waitFor();check((await p.locator('.dp-done').innerText()).includes('You owe Disposable Vendor A ₹118.00.'),shell+' confirms what is owed');await p.screenshot({path:'tmp/direct-purchase-evidence/owe-done-'+shell+'.png'});
  const link=await p.locator('.dp-done a').getAttribute('href');check(new RegExp('^/'+shell+'/zenith/Purchase/EditPurchaseInvoice\\?invoiceId=').test(link),shell+' links to the bill');
  await fill();const cash=(await entryBill('')).cash;await p.keyboard.press('F7');assert.deepEqual([await account.isVisible(),await owe()],[true,'₹118.00 will be saved as paid from Synthetic shop cash.']);check(!/[₹0-9]/.test(await account.innerText()),shell+' shows no account balance');await p.screenshot({path:'tmp/direct-purchase-evidence/paid-'+shell+'.png'});
  await p.setViewportSize({width:390,height:950});check(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),shell+' Paid now fits a phone');await p.screenshot({path:'tmp/direct-purchase-evidence/paid-phone-'+shell+'.png'});await p.setViewportSize({width:1536,height:950});
  await form.locator('.dp-save').click();await p.locator('.dp-done:not([hidden])').waitFor();check((await p.locator('.dp-done').innerText()).includes('Paid ₹118.00 from Synthetic shop cash.'),shell+' confirms the payment');
  const paidBill=await entryBill(await recent.getAttribute('data-entry'));assert.deepEqual([paidBill.due,cash-paidBill.cash],[0,118]);check(true,shell+' the bill is settled and the cash goes down once');
  check(await form.locator('[name=paidNow][value=N]').isChecked()&&!await account.isVisible(),shell+' the next entry starts unpaid');
  await p.keyboard.press('F10');await recent.locator('summary').click();check(/Left to pay\s*0\.00/.test(await recent.innerText())&&await recent.locator('a[href*="EditPurchaseInvoice"]').count()===1,shell+' Recent entries shows the bill and what is left to pay');await p.screenshot({path:'tmp/direct-purchase-evidence/recent-'+shell+'.png'});await p.keyboard.press('Escape');
 }
 const accounts=await p.locator('.dp-account').evaluate(s=>[...s.options].map(o=>[o.value,o.textContent]));assert.deepEqual(accounts.map(a=>a[1]),['Synthetic shop cash','Another synthetic bank']);check(true,'Shop cash comes first');
 const cashAccount=accounts[0][0],paidOnce={...gstBill('100','X'),paidNow:'Y',paidFromAccountId:cashAccount};
 made=await buy(paidOnce);const cashLeft=made.bill.cash;again=await send('receive',paidOnce);check(made.reply.paid===1000&&made.bill.due===0&&again.duplicate&&(await entryBill(again.directPurchaseId)).cash===cashLeft,'A retry never pays twice');
 const paidTwin={...gstBill('10','X'),paidNow:'Y',paidFromAccountId:cashAccount},twinCash=(await entryBill('')).cash,paidTwins=await Promise.all([send('receive',paidTwin),send('receive',paidTwin)]);check(paidTwins.every(r=>r.ok&&r.due===0)&&twinCash-(await entryBill('')).cash===100,'Two clicks at once on a paid entry pay once');
 const cashNow=(await entryBill('')).cash,paidRush=await Promise.all(Array.from({length:6},()=>send('receive',{...gstBill('10','X'),paidNow:'Y',paidFromAccountId:cashAccount})));check(paidRush.every(r=>r.ok&&r.paid===100&&r.due===0)&&cashNow-(await entryBill('')).cash===600,'Six paid purchases at once are each paid once: '+JSON.stringify(paidRush.flatMap(r=>r.notes||r.errors)).slice(0,200));
 const owedBefore=await payables();await buy({...gstBill('100','X'),paidNow:'Y',paidFromAccountId:cashAccount});check(await payables()===owedBefore,'A paid purchase is not in Total Payables on the Owner Dashboard');await buy(gstBill('100','X'));check(await payables()===owedBefore+1000,'An unpaid purchase is');
 const undone={...gstBill('100','X'),paidNow:'Y',paidFromAccountId:cashAccount};made=await buy(undone);await prepare('cancelPayment',{value:undone.requestId});again=await send('receive',undone);
 check(made.reply.paid===1000&&again.paid===0&&again.due===1000&&/was cancelled/.test(again.notes.join(' ')),'A cancelled payment never reads as paid again: '+JSON.stringify([again.paid,again.due,again.notes]));
 // The bill is part of Direct Purchase now, so the menu has one entry less. The page itself still opens.
 await p.goto(base+'/apps/zenith/Purchase/Dashboard');check(await p.locator('a[data-match="/Purchase/DirectPurchase"]').count()===1&&await p.locator('a[data-match="/Purchase/PurchaseInvoices"]').count()===0,'apps menu has no Purchase Invoices');
 await p.goto(base+'/qapps/zenith/Purchase/Dashboard');await p.locator('#zq-subnav a').filter({hasText:'Direct Purchase'}).first().waitFor();check(await p.locator('#zq-subnav a').filter({hasText:'Purchase Invoices'}).count()===0,'qapps menu has no Purchase Invoices');
 for(const shell of ['apps','qapps']){await p.goto(base+'/'+shell+'/zenith/Purchase/PurchaseInvoices');await p.locator('.piw').first().waitFor();check(true,shell+' Purchase Invoices still opens');}
 const cashBefore=(await entryBill('')).cash;made=await buy({...gstBill('9000','X'),paidNow:'Y',paidFromAccountId:cashAccount});check(made.bill.due===90000&&made.reply.paid===0&&made.bill.cash===cashBefore&&/Not enough money/.test(made.reply.notes.join(' ')),'A payment that fails keeps the stock and the bill, and the money stays owed');
 made=await buy({...gstBill('10','X'),paidNow:'Y',paidFromAccountId:'NOT_MINE'});check(made.bill.due===100&&made.reply.paid===0&&made.reply.notes.length===1,'An account of another company cannot pay');
 await prepare('cashbook',{value:'N'});await p.goto(base+'/apps/zenith/Purchase/DirectPurchase');await p.locator('#DirectPurchaseForm[data-ready]').waitFor();await p.keyboard.press('F7');check(await p.locator('[name=paidNow][value=N]').isChecked()&&(await p.locator('.dp-pay-note').innerText()).includes('Ask support to turn on its cashbook'),'Without a cashbook, Paid now still shows and says what is missing');
 await setSalesGst('N');
 made=await buy({...gstBill('100','A'),vendorInvoiceNumber:'OWE-8'});assert.deepEqual(pickFrom(made.bill,['due','tax','gst','itc']),{due:1180,tax:180,gst:'N',itc:'N'});check(made.reply.notes.length===0,'GST that is part of the stock cost is owed and never counted as credit');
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
  await p.locator('#DirectPurchaseForm[data-ready]').waitFor();
  check(await p.locator('#DirectPurchaseForm').isVisible(),shell+' opens the form from the Purchase Orders tab row');
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  const form=p.locator('#DirectPurchaseForm');await choose(form,'.dp-vendor','Disposable Vendor A');
  if(shell==='apps')check(await form.locator('.dp-added-box').isChecked(),'The last GST choice for this vendor is remembered');
  await form.locator('.dp-added-box').uncheck();await choose(form,'.dp-product','DP_QA_BATCH');
  await form.locator('.dp-cost').fill('35.25');await form.locator('.dp-qty').fill('1.5');await form.locator('.dp-batch').fill('QA '+shell);
  await p.keyboard.press('F6');await form.locator('input[name=vendorInvoiceNumber]').fill('UI-'+shell+'-'+Date.now());await form.locator('input[name=freightAmount]').fill('2');await form.locator('input[name=otherChargesAmount]').fill('1');await form.locator('input[name=discountAmount]').fill('1');check(/54[.,]88/.test(await form.locator('.dp-total').innerText()),'UI total includes freight/other charges and discount');
  await form.locator('.dp-save').click();await p.locator('.dp-done:not([hidden])').waitFor();check(await form.locator('.dp-line').count()===0 && await form.locator('.dp-vendor').inputValue()==='','Successful UI receipt starts a clean next entry');check(await p.locator('.dp-done a').count()===1&&!/not saved/.test(await p.locator('.dp-done').innerText()),shell+' a product name with < and > gets its bill');
  await p.reload();await p.locator('#DirectPurchaseForm[data-ready]').waitFor();await p.keyboard.press('F10');await p.locator('#dp-recent summary').first().click();check((await p.locator('#dp-recent').innerText()).includes('Synthetic குண்டு உளுந்து'),'Recent history preserves regional product names');check(await p.locator('#dp-recent .dp-detail b').count()===0,'Product markup is displayed as literal text');
  for(const width of [1536,390]){await p.setViewportSize({width,height:950});await p.evaluate(()=>scrollTo(0,0));await p.screenshot({path:'tmp/direct-purchase-evidence/'+shell+'-'+width+'.png'});check(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),shell+' '+width+' viewport has no page overflow');}
  check(errors.length===0,shell+' no browser exceptions');await p.setViewportSize({width:1536,height:950});
 }
 console.log('COMPLETE',checks,'assertions');
}finally{for(const ctx of contexts)await ctx.close();await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1});
