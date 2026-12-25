const {chromium}=require('playwright'),fs=require('fs'),{randomUUID}=require('node:crypto');
const base=process.env.PURCHASE_QA_URL||'http://127.0.0.1:18194',run=Date.now().toString().slice(-7);
if(!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(base))throw Error('Disposable loopback runtime required');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.PURCHASE_QA_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 let checks=0;
 function check(value,label){if(!value)throw Error(label);checks++;}
 try{
  const context=await browser.newContext({viewport:{width:1600,height:1000}});
  await context.request.get(base+'/apps/zenith/Purchase/FindPurchaseInvoice',{headers:{Authorization:'Basic '+Buffer.from('purchase.pricing.qa:moqui').toString('base64')}});
  const page=await context.newPage();page.on('dialog',d=>d.accept());
  async function load(path){await page.goto(base+path,{waitUntil:'domcontentloaded'});await page.locator('.piw[data-initialized=true]').waitFor();await page.waitForFunction(()=>!document.querySelector('.piw-message')?.textContent.startsWith('Loading'));if(await page.locator('.piw-message.error').count())throw Error(await page.locator('.piw-message').innerText());}
  async function add(product,amount){const i=await page.locator('[data-line-field=quantity]').count();await page.locator('[data-field=productSearch]').fill(product);await page.locator('[data-product="0"]').click();await page.locator('[data-line-field=quantity]').nth(i).waitFor();await page.locator('[data-line-field=amount]').nth(i).fill(String(amount));await page.locator('[data-line-field=quantity]').nth(i).fill('20');}
  await load('/qapps/zenith/Purchase/CreatePurchaseInvoice');await page.getByRole('combobox',{name:'Supplier',exact:true}).fill('Disposable Vendor A');await page.locator('[data-supplier="0"]').click();await page.waitForFunction(()=>document.querySelector('[data-header=vendorPartyId]')?.value==='PP_QA_VENDOR_A');await page.locator('[data-header=vendorInvoiceNumber]').fill('DEMO-ALIGNED-DIRECT-'+run);
  await add('PP_QA_CESS',250);await add('PP_QA_PRODUCT_A',150);
  await page.locator('[data-action=save]').click();await page.waitForURL(/EditPurchaseInvoice\?invoiceId=/);await page.waitForFunction(()=>document.querySelector('[data-total-hint]')?.textContent==='Saved invoice totals');
  const directId=new URL(page.url()).searchParams.get('invoiceId');
  check((await page.locator('[data-receipt-flow]').innerText())==='Direct purchase','Standalone invoice is the direct-stock version');
  check((await page.locator('[data-action=advance]').innerText()).includes('Create invoice & receive'),'Standalone invoice exposes stock creation');
  check((await page.locator('[data-line-info="0"]').innerText()).includes('Cess 5%'),'Cess is grouped with product facts');
  check((await page.locator('[data-lines] tr').nth(1).locator('.piw-line-info').innerText()).includes('Each/Piece'),'Purchase unit is grouped with product facts');
  async function alignment(width){
   await page.setViewportSize({width,height:1000});
   const rows=await page.locator('[data-lines] tr').evaluateAll(rows=>rows.map(row=>({height:row.getBoundingClientRect().height,controls:[...row.querySelectorAll('[data-line-field]')].map(el=>({top:el.getBoundingClientRect().top,height:el.getBoundingClientRect().height})),auxiliary:row.cells[4].querySelector('small') || row.cells[6].querySelector('small')})));
   rows.forEach((row,i)=>{check(Math.max(...row.controls.map(x=>x.top))-Math.min(...row.controls.map(x=>x.top))<1,'Input tops align in row '+i+' at '+width);check(row.controls.every(x=>Math.abs(x.height-36)<1),'Input heights match in row '+i+' at '+width);check(!row.auxiliary,'Unit and cess do not occupy the input cells');});
   check(Math.abs(rows[0].height-rows[1].height)<1,'Rows retain a uniform height at '+width);
  }
  await alignment(1600);await page.screenshot({path:'tmp/purchase-row-aligned-1600.png',fullPage:true});await alignment(1366);await page.screenshot({path:'tmp/purchase-row-aligned-1366.png',fullPage:true});
  await page.locator('[data-line-field=taxPercentage]').first().selectOption('18');check(!(await page.locator('[data-line-info="0"]').innerText()).includes('Cess'),'Cess badge follows the selected approved rate');await page.locator('[data-line-field=taxPercentage]').first().selectOption('28');await alignment(1366);await page.locator('[data-action=save]').click();await page.waitForFunction(()=>document.querySelector('.piw-message')?.textContent==='Purchase invoice saved.');
  await page.locator('[data-action=advance]').click();check((await page.locator('#piw-dialog-title').innerText())==='Create purchase invoice & receive','Direct version opens stock receipt confirmation');check(await page.locator('[data-modal=facilityId]').isVisible(),'Direct version requests a warehouse');await page.getByRole('button',{name:'Close dialog',exact:true}).click();
  const token=await page.locator('.piw').getAttribute('data-token');
  async function post(path,form){const response=await context.request.post(base+path,{form:{...form,moquiSessionToken:token},maxRedirects:0});if(response.status()>=400)throw Error(path+': '+await response.text());return response;}
  const draftEndpoint='/apps/zenith/Purchase/CreatePurchaseOrder/saveDraft';
  const draftJson=JSON.stringify({
   requestId:randomUUID(),vendorPartyId:'PP_QA_VENDOR_A',orderName:'Disposable draft '+run,
   orderDate:'2026-12-12',deliveryDate:'2026-12-15',
   lines:[{productId:'PP_QA_PRODUCT_A',description:'',quantity:'2',unitAmount:'150',useCatalogPrice:false}]
  });
  const missingToken=await context.request.post(base+draftEndpoint,{form:{payloadJson:draftJson},headers:{Accept:'application/json'}});
  const denied=missingToken.status()>=400 ? {error:true} : await missingToken.json();
  check(Boolean(denied.error)&&!denied.orderId,'PO workspace denies a draft submission without a session token');
  const firstDraft=await (await post(draftEndpoint,{payloadJson:draftJson})).json();
  const retriedDraft=await (await post(draftEndpoint,{payloadJson:draftJson})).json();
  check(Boolean(firstDraft.orderId)&&retriedDraft.orderId===firstDraft.orderId,'Retrying PO draft creation returns the same order');
  const poResponse=await post('/apps/zenith/Purchase/CreatePurchaseOrder/createPo',{vendorPartyId:'PP_QA_VENDOR_A',organizationPartyId:'PP_QA_A'});
  const poUrl=poResponse.headers().location;if(!poUrl)throw Error('Missing PO redirect: '+await poResponse.text());const orderId=new URL(poUrl,base).searchParams.get('orderId');check(!!orderId,'Sample PO is created through the existing workflow');
  const grnResponse=await post('/apps/zenith/Purchase/GoodsReceipt/createGrn',{purchaseOrderId:orderId,receiptDate:'2026-12-12'});const grnUrl=grnResponse.headers().location;if(!grnUrl)throw Error('Missing GRN redirect: '+await grnResponse.text());const grnId=new URL(grnUrl,base).searchParams.get('grnId');check(!!grnId,'Sample GRN is created through the existing workflow');
  const created=await context.request.post(base+'/apps/zenith/Purchase/PurchaseInvoices/updateWorkspace',{headers:{Accept:'application/json'},form:{moquiSessionToken:token,workspaceAction:'save',payloadJson:JSON.stringify({header:{vendorPartyId:'PP_QA_VENDOR_A',vendorInvoiceNumber:'DEMO-GRN-INVOICE-'+run,invoiceDate:'2026-12-12',currencyUomId:'INR',supplyNature:'REGULAR',itcEligible:'Y'},lines:[{productId:'PP_QA_PRODUCT_A',description:'Disposable mechanical product A',quantity:20,amount:150,discountPercent:0,taxPercentage:18}]})}});
  const body=await created.json();if(body.error || body.errors || !body.invoiceId)throw Error('Invoice sample: '+JSON.stringify(body));const grnInvoiceId=body.invoiceId;
  await post('/apps/zenith/Purchase/GoodsReceiptDetail/saveDetails',{grnId,facilityId:'PW_QA_WH_A',invoiceId:grnInvoiceId});
  await load('/qapps/zenith/Purchase/EditPurchaseInvoice?invoiceId='+grnInvoiceId);check((await page.locator('[data-receipt-flow]').innerText())==='PO / GRN purchase','GRN association selects invoice-only version without a typed PO reference');check(!(await page.locator('[data-action=advance]').innerText()).includes('Create invoice & receive'),'GRN version never offers direct stock addition');
  await page.locator('[data-action=advance]').click();check(['Submit for approval','Approve purchase invoice'].includes(await page.locator('#piw-dialog-title').innerText()),'GRN version keeps invoice submission');check(await page.locator('[data-modal=facilityId]').count()===0,'GRN version does not show a second stock receipt');await page.getByRole('button',{name:'Close dialog',exact:true}).click();
  await page.setViewportSize({width:1600,height:1000});await page.screenshot({path:'tmp/purchase-grn-invoice-version.png',fullPage:true});
  fs.writeFileSync('tmp/purchase-row-workflow-preview.json',JSON.stringify({directId,grnInvoiceId,orderId,grnId,checks},null,2));console.log('ROW_WORKFLOW_PREVIEW_PASSED',checks,{directId,grnInvoiceId,orderId,grnId});
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exit(1);});
