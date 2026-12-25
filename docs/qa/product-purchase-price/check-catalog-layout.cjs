const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs');
const base=process.env.PRODUCT_QA_BASE || 'http://127.0.0.1:18203';
assert(process.env.PRODUCT_QA_DISPOSABLE==='true' && process.env.PRODUCT_QA_PASSWORD,'Disposable preview credentials required');
assert(['127.0.0.1','localhost','[::1]'].includes(new URL(base).hostname),'Loopback preview only');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.PRODUCT_QA_CHROME || undefined});
 try {
  const context=await browser.newContext({viewport:{width:1536,height:730},deviceScaleFactor:1.25});
  await context.request.get(base+'/apps/zenith/Inventory/FindProduct',{headers:{Authorization:'Basic '+Buffer.from('product.preview.qa:'+process.env.PRODUCT_QA_PASSWORD).toString('base64')}});
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));fs.mkdirSync('tmp',{recursive:true});
  for(const shell of ['apps','qapps']) {
   await page.goto(base+'/'+shell+'/zenith/Inventory/FindProduct',{waitUntil:'domcontentloaded'});
   const card=page.locator('#productCatalog');await card.waitFor();await card.screenshot({path:'tmp/catalog-'+shell+'-card.png'});
   const layout=await card.evaluate(el=>{const shell=document.querySelector('#content') || el.closest('.q-page'),button=el.querySelector('.catalog-create');return {background:getComputedStyle(shell).backgroundColor,header:getComputedStyle(el.querySelector('.catalog-header')).backgroundColor,buttonWidth:button.getBoundingClientRect().width,buttonHeight:button.getBoundingClientRect().height,buttonFont:getComputedStyle(button).fontSize,innerPadding:document.querySelector('#content>.inner')?getComputedStyle(document.querySelector('#content>.inner')).paddingTop:null};});
   assert.equal(layout.background,'rgb(255, 255, 255)');assert.equal(layout.header,'rgb(231, 240, 255)');
   assert(layout.buttonWidth>=154 && layout.buttonHeight===36);assert.equal(layout.buttonFont,'14px');
   if(shell==='apps')assert.equal(layout.innerPadding,'8px');
   assert(await page.getByRole('link',{name:'View Sample Product',exact:true}).isVisible());
   await page.screenshot({path:'tmp/catalog-'+shell+'-matched.png'});
   await page.locator('.catalog-create').click();await page.locator('#CreateProductForm').getByText('Additional info',{exact:true}).click();
   await page.locator('#CreateProductForm_purchasePrice').waitFor();
   assert(await page.locator('#CreateProductForm_purchasePrice').isVisible());
   await page.goto(base+'/'+shell+'/zenith/Inventory/EditProduct?productId=PROD_QA_SAMPLE',{waitUntil:'domcontentloaded'});
   const price=page.locator('#productEditorForm [name=purchasePrice]');await price.waitFor();assert.equal(Number(await price.inputValue()),95.5);
   assert.equal(await page.locator('#productEditor').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 255, 255)');
   console.log('PASS '+shell+': reference catalogue colours, spacing/button sizing, New Product purchase-price field and saved Edit Product price');
  }
  for(const width of [390,768]) {
   await page.setViewportSize({width,height:900});await page.goto(base+'/apps/zenith/Inventory/FindProduct',{waitUntil:'domcontentloaded'});await page.locator('#productCatalog').waitFor();
   assert(await page.locator('#productCatalog').evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0 && r.right<=innerWidth;}));
   console.log('PASS responsive catalogue '+width);
  }
  assert.deepEqual(errors,[]);console.log('CATALOGUE_LAYOUT_CHECKS_PASSED');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
