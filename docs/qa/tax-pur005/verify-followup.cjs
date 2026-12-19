const {session,assert}=require('./client.cjs'),fs=require('node:fs'),path=require('node:path');
const out=process.env.PUR005_OUT;assert(out);const checks=[];
function check(name,passed,detail={}){checks.push({name,passed:!!passed,detail});console.log((passed?'PASS ':'FAIL ')+name);assert(passed,name)}
let complete=false;
(async()=>{
 const a=await session('purchase.pricing.qa');await a.state();await a.helper('scenario',{mode:'registered'});
 const prefix='PUR005-EXTRA-'+Date.now().toString(36).toUpperCase();
 async function create(ref,extra={}){return a.call('create',{organizationPartyId:'PP_QA_A',vendorPartyId:'PP_QA_VENDOR_A',vendorInvoiceNumber:ref,invoiceDate:'2026-12-07 00:00:00',...extra})}
 const first=await create(prefix+'-A'),second=await create(prefix+'-B');assert(first.result?.invoiceId&&second.result?.invoiceId);
 const edits=await Promise.all([first,second].map(r=>a.call('update',{invoiceId:r.result.invoiceId,updates:JSON.stringify({vendorInvoiceNumber:prefix+'-TARGET'})})));
 check('Concurrent renames preserve one winner and reject one collision',edits.filter(r=>r.errors).length===1&&(await a.state()).invoices.filter(i=>i.ref===prefix+'-TARGET').length===1,edits);
 const compose=await create(prefix+'-COMPOSITION',{isCompositionDealer:'Y',itcEligible:'N'});assert(compose.result?.invoiceId);
 await a.helper('scenario',{mode:'missing'});
 const added=await a.call('line',{invoiceId:compose.result.invoiceId,productId:'PP_QA_PRODUCT_A',hsnSacCode:'998314',quantity:'1',amount:'100',taxPercentage:'18'});
 check('Composition bill retains its existing no-GST treatment',!added.errors&&Number((await a.state()).invoices.find(i=>i.id===compose.result.invoiceId).total)===100);
 const free=await create(prefix+'-ZERO');assert(free.result?.invoiceId);
 const zero=await a.call('line',{invoiceId:free.result.invoiceId,productId:'PP_QA_PRODUCT_A',hsnSacCode:'998314',quantity:'1',amount:'100',taxPercentage:'0'});
 check('Explicit zero-rate bill does not invent supply state or GST',!zero.errors&&Number((await a.state()).invoices.find(i=>i.id===free.result.invoiceId).total)===100);
 await a.helper('scenario',{mode:'registered'});
 const source=(await a.state()).invoices.find(i=>i.ref?.endsWith('-FORM-APPS')&&['InvoiceIncoming','InvoiceReceived'].includes(i.status));assert(source);
 const received=await a.call('update',{invoiceId:source.id,updates:JSON.stringify({statusId:'InvoiceReceived'})});
 check('Bill receipt status persists without changing 118 total',!received.errors&&(await a.state()).invoices.find(i=>i.id===source.id).status==='InvoiceReceived'&&Number((await a.state()).invoices.find(i=>i.id===source.id).total)===118);
 const approval=await a.call('update',{invoiceId:source.id,updates:JSON.stringify({statusId:'InvoiceApproved'})});
 check('Account without INVOICE_APPROVE cannot bypass approval permission',!!approval.errors&&(await a.state()).invoices.find(i=>i.id===source.id).status==='InvoiceReceived');
 const duplicate=await create('PP_QA_ISSUED',{invoiceDate:'2026-01-01 00:00:00'});check('Issued bill still reserves its supplier reference in its financial year',!!duplicate.errors);
 for(const shell of ['apps','qapps']){
  const ref=prefix+'-ALT-'+shell;const before=(await a.state()).invoices.length;
  const values={organizationPartyId:'PP_QA_A',vendorPartyId:'PP_QA_VENDOR_A',vendorInvoiceNumber:ref,invoiceDate:'2026-12-07'};
  const r=await a.post('PurchaseInvoices','createPurchaseInvoice',values,shell);const state=await a.state();
  check(shell+' alternate purchase-invoice entry uses guarded creation',r.status()<400&&state.invoices.length===before+1&&state.invoices.some(i=>i.ref===ref),{status:r.status()});
  await a.post('PurchaseInvoices','createPurchaseInvoice',values,shell);
  check(shell+' alternate entry cannot create the same reference twice',(await a.state()).invoices.length===before+1);
 }
 complete=true;await a.c.dispose();
})().catch(e=>{console.error(e.message);process.exitCode=1}).finally(()=>fs.writeFileSync(path.join(out,'followup.json'),JSON.stringify({passed:complete,checks},null,2)));
