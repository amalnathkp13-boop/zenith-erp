// Run only against a disposable loopback ERP; cleanup.cjs removes captured fixture IDs after verification.
// Set INVOICE_QA_BASE, INVOICE_QA_USER, INVOICE_QA_PASSWORD; optionally INVOICE_QA_CHROME/OUT.
const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const base=process.env.INVOICE_QA_BASE||'http://127.0.0.1:18192';
assert.ok(['localhost','127.0.0.1'].includes(new URL(base).hostname),'Disposable loopback only');
assert.ok(process.env.INVOICE_QA_USER&&process.env.INVOICE_QA_PASSWORD,'Disposable credentials required');
const fixture={ids:[]};
const out=process.env.INVOICE_QA_OUT||path.join(require('node:os').tmpdir(),'sales-invoice-workspace-results');fs.mkdirSync(out,{recursive:true});
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.INVOICE_QA_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 try{
  const context=await browser.newContext({viewport:{width:1600,height:1050},serviceWorkers:'block'});
  await context.route('**/*',r=>r.request().url().startsWith(base+'/')?r.continue():r.abort());
  const auth=await context.request.get(base+'/apps/zenith/sales/FindInvoice',{headers:{Authorization:'Basic '+Buffer.from(process.env.INVOICE_QA_USER+':'+process.env.INVOICE_QA_PASSWORD).toString('base64')}});
  assert.equal(auth.status(),200);const token=(await auth.text()).match(/data-token="([^"]+)"/)[1];
  const endpoint=base+'/apps/zenith/sales/FindInvoice/workspace';
  const read=async id=>{const response=await context.request.get(endpoint+(id?'?invoiceId='+id:''));const text=await response.text();assert.equal(response.status(),200,text.slice(0,1400));return JSON.parse(text);};
  const write=async(action,data,ok=true)=>{const response=await context.request.post(endpoint.replace(/\/workspace$/,'/updateWorkspace'),{form:{workspaceAction:action,payloadJson:JSON.stringify(data),moquiSessionToken:token}});const text=await response.text();let body;try{body=JSON.parse(text);}catch{throw Error(response.status()+': '+text.slice(0,300));}if(ok){assert.equal(response.status(),200,JSON.stringify(body));assert.ok(body.record);}else assert.ok(!response.ok()||body.error,'Expected write rejection');if(ok&&body.record&&fixture.prefix&&body.record.ref.startsWith(fixture.prefix)&&!fixture.ids.includes(body.record.id)){fixture.ids.push(body.record.id);fs.writeFileSync(path.join(out,'preview-invoices.json'),JSON.stringify(fixture,null,2));}return body.record||body;};
  const initial=await read(),before=new Map();for(const row of initial.records)before.set(row.id,(await read(row.id)).record);const prefix='INV-PREVIEW-'+Date.now();
  assert.ok(initial.canWrite);fixture.prefix=prefix;fs.writeFileSync(path.join(out,'preview-invoices.json'),JSON.stringify(fixture,null,2));const customer=Object.keys(initial.customers)[0];assert.ok(customer);
  const date=new Date().toISOString().slice(0,10);
  const draft=name=>({id:null,ref:prefix+'-'+name,customer,customerSnapshot:{...initial.customers[customer],name:'Sample Retail · '+name},date,valid:date,docType:'Tax Invoice',facilityId:initial.shops[0]?.id||'',taxEnabled:true,rcm:false,export:false,payment:'Due on receipt',freight:'',note:'Disposable localhost invoice preview',meta:{},lines:[{description:'Sample notebook',product:'',qty:2,rate:50,discount:0,tax:18,unitId:'base',unitLabel:'Unit',unitFactor:1,salesMode:'RETAIL'}]});
  let saved=await write('save',draft('Draft'));assert.equal(saved.serverTotals.total,118);assert.equal(saved.actualStatus,'InvoiceInProcess');
  assert.equal((await read(saved.id)).record.lines[0].qty,2);
  const oldVersion=saved.version;let edited=structuredClone(saved);edited.lines[0].qty=3;saved=await write('save',edited);assert.equal(saved.serverTotals.total,177);
  await write('save',{...edited,version:oldVersion},false);
  let final=await write('finalize',draft('Finalized'));assert.equal(final.actualStatus,'InvoiceFinalized');
  await write('save',final,false);
  await write('cancel',{id:final.id,version:final.version,reason:'  '},false);
  const originalTotal=final.serverTotals.total;final=await write('cancel',{id:final.id,version:final.version,reason:'Sample cancellation for preview'});assert.equal(final.actualStatus,'InvoiceCancelled');assert.equal(final.serverTotals.total,originalTotal);assert.equal(final.lines.length,1);
  let paid=await write('finalize',draft('Payment'));paid=await write('payment',{id:paid.id,version:paid.version,amount:50,method:'Cash',reference:'Preview receipt',requestId:crypto.randomUUID()});assert.equal(paid.paidAmount,50);
  await write('payment',{id:paid.id,version:paid.version,amount:1000,method:'Cash',requestId:crypto.randomUUID()},false);
  await write('cancel',{id:paid.id,version:paid.version,reason:'Must reject paid invoices'},false);
  const bad=draft('Invalid');bad.lines[0].qty=-1;await write('save',bad,false);
  await write('save',{...draft('Foreign customer'),customer:'__OTHER_ORGANIZATION__'},false);
  const foreignProduct=draft('Foreign product');foreignProduct.lines[0].product='__OTHER_ORGANIZATION__';await write('save',foreignProduct,false);
  const pos=initial.records.find(q=>q.source==='POS');if(pos){const p=(await read(pos.id)).record;await write('cancel',{id:p.id,version:p.version,reason:'Must reject POS cancellation'},false);}
  for(const [id,snapshot] of before)assert.deepEqual((await read(id)).record,snapshot,'Existing invoice changed: '+id);
  console.log('PASS server persistence, GST math, stale edits, finalize/immutability, cancellation audit, partial payment, overpayment, org/product/POS guards; existing invoices unchanged');
  const errors=[];const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  for(const shell of ['apps','qapps']){
   await page.goto(base+'/'+shell+'/zenith/sales/FindInvoice',{waitUntil:'domcontentloaded'});await page.locator('#sales-invoice-workspace[data-ready=true]').waitFor({timeout:60000});
   await page.locator('#register-search').fill(prefix);await page.waitForFunction(()=>document.querySelectorAll('#register-rows [data-open]').length===6);
   await page.locator('#filter-open').click();await page.locator('#f-status').selectOption('OrderCancelled');await page.locator('#filter-form button[type=submit]').click();await page.waitForFunction(()=>document.querySelectorAll('#register-rows [data-open]').length===2);
   await page.locator('#register-clear').click();await page.locator('#register-search').fill(prefix);await page.waitForFunction(()=>document.querySelectorAll('#register-rows [data-open]').length===6);
   await page.locator('#saved-open').click();await page.locator('#saved-name').fill('Preview invoices');await page.locator('#save-find').click();assert.ok(await page.locator('[data-load-find]').count()>=1);await page.locator('[data-load-find]').last().click();
   const download=page.waitForEvent('download');await page.locator('#csv-export').click();const csv=await download;await csv.saveAs(path.join(out,shell+'-invoices.csv'));assert.ok(fs.readFileSync(path.join(out,shell+'-invoices.csv'),'utf8').includes(prefix));
   await page.screenshot({path:path.join(out,shell+'-register.png')});
   await page.locator('[data-open="'+saved.id+'"]').first().click();await page.locator('#editor-screen').waitFor();await page.waitForURL('**/'+shell+'/zenith/sales/EditInvoice?invoiceId='+saved.id);
   await page.locator('#product-search').press('/'); // Slash focuses search without inserting a slash.
   await page.locator('#product-search').fill('');await page.locator('#invoice-content-header h1').click();await page.keyboard.press('/');assert.equal(await page.locator('#product-search').evaluate(n=>n===document.activeElement),true);
   await page.locator('#more-button').click();await page.locator('#history-button').click();assert.ok((await page.locator('#activity-list').innerText()).includes('saved'));await page.locator('[data-close=activity-dialog]').click();
   await page.locator('#quote-details-button').click();assert.ok(await page.locator('#details-dialog').isVisible());await page.locator('[data-close=details-dialog]').last().click();
   await page.locator('#product-search').fill(initial.catalog.find(p=>p.mrp!=null&&!p.name.includes('<'))?.code||'');await page.locator('#product-search').press('Enter');await page.locator('#quote-lines [data-details]').last().click();for(const tab of ['product','stock','quote']){await page.locator('[data-line-tab='+tab+']').click();assert.ok(await page.locator('#line-'+tab+'-panel').isVisible());}await page.locator('[data-close=line-dialog]').last().click();
   await page.screenshot({path:path.join(out,shell+'-editor.png')});
   await page.locator('#back-list').click();if(await page.locator('#confirm-dialog').isVisible())await page.locator('#confirm-discard').click();await page.locator('#register-screen').waitFor();await page.locator('#register-search').fill(prefix+'-Payment');await page.locator('[data-open="'+paid.id+'"]').first().click();await page.locator('#editor-screen').waitFor();
   await page.locator('#preview-quote').click();assert.ok(await page.locator('#preview-dialog').isVisible());await page.locator('#preview-print-format').selectOption('thermal');assert.ok(await page.locator('#print-document .receipt-head').isVisible());await page.locator('#preview-print-format').selectOption('pdf');assert.ok(await page.locator('#print-document .print-header').isVisible());await page.screenshot({path:path.join(out,shell+'-print.png')});await page.emulateMedia({media:'print'});await page.pdf({path:path.join(out,shell+'-invoice.pdf'),preferCSSPageSize:true,printBackground:true});assert.equal(await page.locator(shell==='apps'?'#z-sidebar':'#zq-sidebar').evaluate(n=>getComputedStyle(n).display),'none');await page.emulateMedia({media:'screen'});await page.locator('[data-close=preview-dialog]').last().click();
   await page.locator('#share-button').click();assert.match(await page.locator('#whatsapp-link').getAttribute('href'),/^https:\/\/wa\.me\//);assert.ok((await page.locator('#share-text').inputValue()).includes(paid.ref));await page.locator('[data-close=share-dialog]').click();
   console.log('PASS '+shell+' register, search/filters, saved find, CSV, editor/deep link, slash shortcut, item tabs, details/history, Back, A4/thermal preview and WhatsApp draft');
  }
  for(const shell of ['apps','qapps']){
   await page.goto(base+'/'+shell+'/zenith/sales/EditInvoice?invoiceId=__OTHER_ORGANIZATION__',{waitUntil:'networkidle'});
   await page.locator('#sales-invoice-workspace[data-ready=error]').waitFor();
   assert.match(await page.locator('#sales-invoice-workspace [role=alert]').innerText(),/organization/i);
   assert.equal(await page.locator('#sales-invoice-workspace input,#sales-invoice-workspace button').count(),0);
   assert.equal(await page.locator('#sales-invoice-workspace a').getAttribute('href'),'/'+shell+'/zenith/sales/FindInvoice');
   await page.keyboard.press('/');await page.keyboard.press('F8');await page.setViewportSize({width:800,height:900});
  }
  assert.deepEqual(errors,[],'Browser exceptions');fs.writeFileSync(path.join(out,'preview-invoices.json'),JSON.stringify({prefix,ids:[saved.id,final.id,paid.id]},null,2));console.log('PASS browser exceptions: zero; sample invoices retained only in the disposable preview');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
