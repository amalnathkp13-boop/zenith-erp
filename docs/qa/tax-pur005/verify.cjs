// Native localhost services and forms; helper refuses non-disposable runtimes.
const {session,base,assert}=require('./client.cjs');
const fs=require('node:fs'),path=require('node:path'),{chromium}=require('playwright');
const out=process.env.PUR005_OUT;assert(out,'PUR005_OUT required');fs.mkdirSync(out,{recursive:true});
const checks=[],created=[];let complete=false;
function check(name,ok,detail={}){checks.push({name,passed:!!ok,detail});console.log((ok?'PASS ':'FAIL ')+name);assert(ok,name)}
const own=s=>s.invoices.filter(i=>i.type==='InvoicePurchase');
const bill=(s,id)=>s.invoices.find(i=>i.id===id);
const lineValues=id=>({invoiceId:id,productId:'PP_QA_PRODUCT_A',description:'Disposable purchase tax verification',hsnSacCode:'998314',quantity:'1',amount:'100',taxPercentage:'18'});
(async()=>{
 const a=await session('purchase.pricing.qa');const initial=await a.state(); // guard before any write
 const issued=JSON.stringify(bill(initial,'PP_QA_ISSUED')),stock=JSON.stringify(initial.assets),payments=initial.payments;
 async function create(ref,date='2026-12-07 00:00:00',extra={}){
  const r=await a.call('create',{organizationPartyId:'PP_QA_A',vendorPartyId:'PP_QA_VENDOR_A',vendorInvoiceNumber:ref,invoiceDate:date,...extra});if(r.result?.invoiceId)created.push(r.result.invoiceId);return r;
 }
 async function good(ref,date,extra){const r=await create(ref,date,extra);check('Creates '+ref,!r.errors&&!!r.result?.invoiceId,r);return r.result.invoiceId}
 const stamp='PUR005-'+Date.now().toString(36).toUpperCase();
 const ref=stamp+'-VERIFIED';
 const id=await good(ref);
 for(const variant of [ref,ref.toLowerCase(),'  '+ref+'  ']){
  const before=own(await a.state()).length,r=await create(variant);check('Rejects duplicate reference '+JSON.stringify(variant),!!r.errors&&own(await a.state()).length===before,r);
 }
 const digits=String(Date.now()).slice(-8);const zero=await good('000'+digits),plain=await good(digits);check('Leading zero references remain distinct',zero!==plain);
 await good(ref,'2027-04-01 00:00:00');
 const edit=await good(stamp+'-EDIT');
 const badEdit=await a.call('update',{invoiceId:edit,updates:JSON.stringify({vendorInvoiceNumber:ref.toLowerCase()})});
 check('Draft rename cannot bypass duplicate protection',!!badEdit.errors&&bill(await a.state(),edit).ref===stamp+'-EDIT');
 const ownEdit=await a.call('update',{invoiceId:id,updates:JSON.stringify({vendorInvoiceNumber:ref})});check('Saving the same bill reference remains allowed',!ownEdit.errors);
 const legacy=initial.invoices.find(i=>i.ref==='SUP-TEST-005-BASELINE');assert(legacy,'Synthetic legacy duplicate fixture required');
 const legacyEdit=await a.call('update',{invoiceId:legacy.id,updates:JSON.stringify({vendorInvoiceNumber:legacy.ref})});check('Unchanged legacy duplicate reference does not block unrelated draft saves',!legacyEdit.errors);
 const race=await Promise.all([create(stamp+'-RACE'),create(stamp+'-RACE')]);
 check('Concurrent duplicate creation saves exactly one bill',race.filter(r=>r.result?.invoiceId).length===1&&race.filter(r=>r.errors).length===1,race);
 await a.helper('scenario',{mode:'config-only'});
 const added=await a.call('line',lineValues(id));check('Configured buyer state permits taxable line without duplicate registration',!added.errors,added);
 let s=await a.state();check('Intrastate tax reconciles to 118 = 100 + 9 + 9',Number(bill(s,id).total)===118&&Number(bill(s,id).cgst)===9&&Number(bill(s,id).sgst)===9,s.items.filter(i=>i.invoice===id));
 const inter=await good(stamp+'-INTER');await a.helper('scenario',{mode:'interstate'});
 const ir=await a.call('line',lineValues(inter));s=await a.state();check('Interstate purchase charges IGST once',!ir.errors&&Number(bill(s,inter).total)===118&&Number(bill(s,inter).igst)===18);
 const missing=await good(stamp+'-MISSING');await a.helper('scenario',{mode:'missing'});
 const mr=await a.call('line',lineValues(missing));s=await a.state();check('Truly missing state rejects the line without fabricated tax',!!mr.errors&&Number(bill(s,missing).total)===0&&!s.items.some(i=>i.invoice===missing));
 await a.helper('scenario',{mode:'registered'});
 const reg=await good(stamp+'-REGISTERED');const rr=await a.call('line',lineValues(reg));check('Existing registration-based purchase calculation still works',!rr.errors&&Number(bill(await a.state(),reg).total)===118);
 const foreign=await a.call('line',{...lineValues(id),productId:'PP_QA_PRODUCT_B'});check('Foreign product rejected',!!foreign.errors);
 const cross=await create(stamp+'-FOREIGN',undefined,{vendorPartyId:'PP_QA_VENDOR_B'});check('Foreign supplier rejected without creation',!!cross.errors);
 await a.helper('scope',{org:'PP_QA_B'});
 const b=await a.call('create',{organizationPartyId:'PP_QA_B',vendorPartyId:'PP_QA_VENDOR_B',vendorInvoiceNumber:ref,invoiceDate:'2026-12-07 00:00:00',currencyUomId:'INR'});if(b.result?.invoiceId)created.push(b.result.invoiceId);
 check('Same reference in another authorized organization remains independent',!b.errors&&!!b.result?.invoiceId);
 const denied=await a.call('update',{invoiceId:id,updates:JSON.stringify({vendorInvoiceNumber:'FORGED'})});check('Foreign organization cannot rename the first bill',!!denied.errors);
 await a.helper('scope',{org:'PP_QA_A'});
 const forbidden=await a.call('update',{invoiceId:'PP_QA_ISSUED',updates:JSON.stringify({vendorInvoiceNumber:'FORGED'})});check('Issued bill remains immutable',!!forbidden.errors&&JSON.stringify(bill(await a.state(),'PP_QA_ISSUED'))===issued);
 const invalid=await create('X'.repeat(51));check('Invalid reference rejected before creation',!!invalid.errors);
 const browser=await chromium.launch({channel:'chrome'});const errors=[];
 try{
  for(const shell of ['apps','qapps']){
   const suffix=shell.toUpperCase(),formRef=stamp+'-FORM-'+suffix;
   let r=await a.post('CreatePurchaseInvoice','createInvoice',{fromPartyId:'PP_QA_VENDOR_A',toPartyId:'PP_QA_A',vendorInvoiceNumber:formRef,invoiceDate:'2026-12-07',supplyNature:'REGULAR',itcEligible:'Y'},shell);
   check(shell+' native creation has no server error',r.status()<400,{status:r.status()});
   s=await a.state();const native=s.invoices.find(i=>i.ref===formRef);check(shell+' native creation saves a bill',!!native);created.push(native.id);
   r=await a.post('EditPurchaseInvoice','addItem',lineValues(native.id),shell);check(shell+' native item transition succeeds',r.status()<400&&Number(bill(await a.state(),native.id).total)===118);
   const before=own(await a.state()).length;await a.post('CreatePurchaseInvoice','createInvoice',{fromPartyId:'PP_QA_VENDOR_A',toPartyId:'PP_QA_A',vendorInvoiceNumber:formRef,invoiceDate:'2026-12-07',supplyNature:'REGULAR'},shell);
   check(shell+' native repeat saves no duplicate',own(await a.state()).length===before);
   const context=await browser.newContext({storageState:await a.c.storageState(),viewport:{width:1366,height:900}});const p=await context.newPage();p.on('pageerror',e=>errors.push(e.message));
   await p.goto(`${base}/${shell}/zenith/Purchase/EditPurchaseInvoice?invoiceId=${native.id}`,{waitUntil:'domcontentloaded',timeout:120000});
   await p.getByText('Vendor Bill: '+formRef,{exact:false}).waitFor({timeout:120000});
   check(shell+' bill detail renders saved reference and tax',/118/.test(await p.locator('body').innerText()));
   await p.screenshot({path:path.join(out,shell+'-bill.jpg'),type:'jpeg',timeout:120000});
   await context.close();
  }
  check('No browser JavaScript errors',errors.length===0,{errors});
 }finally{await browser.close()}
 s=await a.state();check('Vendor bills do not add or remove physical stock',JSON.stringify(s.assets)===stock);
 check('Validation and bill entry create no payments',s.payments===payments);
 check('Issued control remains unchanged after all paths',JSON.stringify(bill(s,'PP_QA_ISSUED'))===issued);
 complete=true;await a.c.dispose();
})().catch(e=>{console.error(e.message);process.exitCode=1}).finally(()=>{fs.writeFileSync(path.join(out,'verification.json'),JSON.stringify({passed:complete,checks,created},null,2))});
