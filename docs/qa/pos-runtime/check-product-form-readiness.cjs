// The editor can be usable before an unrelated image finishes loading.
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {chromium}=require('playwright');
const {saveProduct}=require('./verify-product-mode-form.cjs');
const {reloadCheckout}=require('./verify-checkout-reference.cjs');

(async()=>{
 assert.equal(typeof saveProduct,'function','product form saves expose the readiness and failure-evidence gate');
 const out=fs.mkdtempSync(path.join(os.tmpdir(),'product-form-readiness-'));
 const browser=await chromium.launch({headless:true,executablePath:process.env.POS_QA_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 try {
  const page=await browser.newPage();
  page.setDefaultNavigationTimeout(3000);
  const token='DO-NOT-LOG-DISPOSABLE-TOKEN';
  let imageRoute;
  await page.route('http://product-form.test/**',async route=>{
   const pathname=new URL(route.request().url()).pathname;
   if(pathname==='/decoration.gif'){imageRoute=route;return;}
   if(pathname==='/FindProduct/createProduct'){
    const fields=new URLSearchParams(route.request().postData());
    return route.fulfill({contentType:'application/json',status:fields.get('productName')==='Rejected'?400:200,
     body:JSON.stringify(fields.get('productName')==='Rejected'
      ?{errors:['Controlled validation rejection'],screenUrl:'/FindProduct?moquiSessionToken='+token}
      :{screenUrl:'/EditProduct?productId=READINESS_QA'})});
   }
   if(pathname==='/EditProduct')return route.fulfill({contentType:'text/html',body:'<form id="productEditorForm" data-bound="true"><input name="productName" value="Saved product"/><input data-pe-mode-id="RETAIL" value="4.5"/></form><img src="/decoration.gif"/>'});
   return route.fulfill({contentType:'text/html',body:`<form id="CreateProductForm" action="/FindProduct/createProduct"><input name="moquiSessionToken" type="hidden" value="${token}"/><input name="productName" required value="Saved product"/><input name="pseudoId" value=""/><input name="uqcEnumId" value="PCS"/><input name="mrpAmount" value=""/><input name="modePricesJson" type="hidden" value='{"RETAIL":"4.5"}'/><p data-pe-status></p><button type="submit">Save</button></form><script>document.querySelector('form').addEventListener('submit',async e=>{e.preventDefault();const f=e.target;f.setAttribute('aria-busy','true');const r=await fetch(f.action,{method:'POST',body:new URLSearchParams(new FormData(f))});const j=await r.json();if(r.ok)location.assign(j.screenUrl);else{f.removeAttribute('aria-busy');const s=f.querySelector('[data-pe-status]');s.dataset.error='true';s.textContent=j.errors[0];}});</script>`});
  });
  await page.goto('http://product-form.test/FindProduct');
  const form=page.locator('#CreateProductForm');
  await saveProduct(page,form,form.locator('button'),'**/EditProduct?*','controlled readiness');
  await page.locator('#productEditorForm[data-bound=true]').waitFor();
  assert.equal(await page.locator('[data-pe-mode-id]').inputValue(),'4.5');
  await assert.rejects(page.waitForLoadState('load',{timeout:250}),/Timeout/,'the previous full-load gate must remain blocked by the held image');
  assert.equal(await page.evaluate(()=>document.readyState),'interactive');
  assert(imageRoute,'the unrelated image request is pending');
  await imageRoute.fulfill({contentType:'image/gif',body:Buffer.from('R0lGODlhAQABAAAAACwAAAAAAQABAAA=','base64')});
  await page.waitForLoadState('load');

  await page.goto('http://product-form.test/FindProduct');
  await form.locator('[name=productName]').fill('Rejected');
  await assert.rejects(saveProduct(page,form,form.locator('button'),'**/EditProduct?*','controlled rejection',out),error=>{
   assert(!error.message.includes(token),'failure evidence must redact the CSRF token');
   assert(error.message.includes('Controlled validation rejection'));
   assert(error.message.includes('"productName":"Rejected"'));
   assert(error.message.includes('"modePricesJson":"{\\"RETAIL\\":\\"4.5\\"}"'));
   assert(error.message.includes('"status":400'));
   assert(error.message.includes('"valid":true'));
   return true;
  });
  assert(fs.statSync(path.join(out,'product-save-failure-controlled-rejection.png')).size>0,'failure captures a screenshot before the page closes');
  await page.goto('http://product-form.test/FindProduct');
  await form.locator('[name=productName]').fill('');
  await assert.rejects(saveProduct(page,form,form.locator('button'),'**/EditProduct?*','controlled invalid form'),error=>{
   assert(!error.message.includes(token));
   assert(error.message.includes('"valid":false'));
   assert(error.message.includes('"field":"productName"'));
   assert(error.message.includes('"request":null'));
   return true;
  });
  // A terminal can keep background traffic active while its cart is fully usable.
  const polls=[];
  await page.route('http://checkout-reload.test/**',route=>{
   if(new URL(route.request().url()).pathname==='/poll'){polls.push(route);return;}
   return route.fulfill({contentType:'text/html',body:'<form id="cartInlineAddForm"></form><div class="pos-cart"><input class="aj-qi" value="1"/></div><script>fetch("/poll");setTimeout(()=>document.getElementById("cartInlineAddForm").dataset.posEngineBound="1",50);</script>'});
  });
  await page.goto('http://checkout-reload.test/Terminal',{waitUntil:'domcontentloaded'});
  await reloadCheckout(page);
  assert.equal(await page.locator('.pos-cart .aj-qi').inputValue(),'1');
  await assert.rejects(page.waitForLoadState('networkidle',{timeout:250}),/Timeout/,'background traffic must not be a cart-readiness requirement');
  assert(polls.length,'background request is held');
  for(const route of polls)await route.fulfill({body:'{}'}).catch(()=>{});
  console.log('PASS checkout reload readiness uses the mounted cart engine and editable quantity despite background traffic');
  console.log('PASS product form readiness with delayed decoration, rejected POST diagnostics and native invalid-form diagnostics; CSRF tokens excluded');
 } finally {await browser.close();fs.rmSync(out,{recursive:true,force:true});}
})().catch(error=>{console.error(error.message);process.exitCode=1;});
