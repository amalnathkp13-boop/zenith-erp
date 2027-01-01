const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),cp=require('node:child_process'),path=require('node:path');
const base=process.env.PRODUCT_QA_BASE || 'http://127.0.0.1:18203',java=process.env.PRODUCT_QA_JAVA;
assert(process.env.PRODUCT_QA_DISPOSABLE==='true' && java && process.env.PRODUCT_QA_PASSWORD,'Require an explicitly disposable runtime, Java and synthetic password');
const origin=new URL(base);assert(origin.protocol==='http:' && ['127.0.0.1','localhost','[::1]'].includes(origin.hostname) && !origin.username && !origin.password,'Loopback only');
const h2=process.env.PRODUCT_QA_H2;assert(h2 && process.env.PRODUCT_QA_DB_URL,'Require the disposable H2 driver and database URL');
fs.mkdirSync('tmp/product-qa-classes',{recursive:true});
cp.execFileSync(path.join(path.dirname(java),process.platform==='win32'?'javac.exe':'javac'),['-d','tmp/product-qa-classes',path.join(__dirname,'ProductPriceDbProbe.java')],{windowsHide:true});
const q=sql=>JSON.parse(cp.execFileSync(java,['-cp','tmp/product-qa-classes'+path.delimiter+h2,'ProductPriceDbProbe'],{input:sql,encoding:'utf8',windowsHide:true,env:{...process.env,PRODUCT_QA_DB_URL:process.env.PRODUCT_QA_DB_URL}}));
let count=0;const check=(v,n)=>{assert.ok(v,n);console.log('PASS '+n);count++;};
const product=id=>q("SELECT product_id,mrp_amount,purchase_price,owner_party_id FROM product WHERE product_id='"+id+"'")[0];
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.PRODUCT_QA_CHROME || undefined,headless:true});
 try{
 const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 const auth=await context.request.get(base+'/apps/zenith/Inventory/FindProduct',{headers:{Authorization:'Basic '+Buffer.from('product.preview.qa:'+process.env.PRODUCT_QA_PASSWORD).toString('base64')}});check(auth.ok(),'Synthetic preview sign in');
 async function load(path){await page.goto(base+path,{waitUntil:'domcontentloaded'});await page.locator('#productEditorForm').waitFor();await page.waitForFunction(()=>document.querySelector('#productEditor')?.dataset.bound==='true');}
 const original=product('PROD_QA_FOREIGN');
 check(product('PROD_QA_SAMPLE').owner_party_id==='PROD_QA_A','Exact disposable product fixture selected');
 const created=[];
 for(const shell of ['apps','qapps']){
  await page.goto(base+'/'+shell+'/zenith/Inventory/FindProduct',{waitUntil:'domcontentloaded'});
  await page.locator('.catalog-create').click();await page.locator('#CreateProductForm').getByText('More details',{exact:true}).click();
  await page.locator('#CreateProductForm_purchasePrice').waitFor();
  await page.waitForFunction(()=>document.querySelector('#CreateProductForm')?.dataset.bound==='true'&&!document.querySelector('.q-transition--dialog-enter-active,.q-transition--dialog-enter-from'));
  check(await page.locator('#CreateProductForm_purchasePrice').isVisible(),'Purchase Price visible in '+shell+' creation');
  const rects=await page.locator('#CreateProductForm').evaluate(f=>{const a=f.querySelector('[name=sellingPrice]').getBoundingClientRect(),b=f.querySelector('[name=purchasePrice]').getBoundingClientRect();return{sameRow:Math.abs(a.top-b.top)<3,right:b.left>a.left};});
  check(rects.sameRow&&rects.right,'Purchase Price is beside Selling Price on desktop '+shell);
  await page.locator('#CreateProductForm_productName').fill('Sample '+shell+' product');await page.locator('#CreateProductForm_uqcEnumId').selectOption('PCS');
  await page.locator('#CreateProductForm_mrpAmount').fill('150');await page.locator('#CreateProductForm_purchasePrice').fill('95.50');
  check(await page.locator('#CreateProductForm_productName').inputValue()==='Sample '+shell+' product','Product name retains its own input '+shell);
  check(await page.locator('#CreateProductForm_purchasePrice').inputValue()==='95.50','Purchase price is entered into its own field '+shell);
  if(shell==='qapps')await page.screenshot({path:'tmp/product-create-desktop.png',fullPage:true});
  await page.locator('#CreateProductForm_submitButton').click();await page.waitForURL(/EditProduct\?productId=/);await page.locator('#productEditorForm [name=purchasePrice]').waitFor();
  const id=new URL(page.url()).searchParams.get('productId');created.push(id);
  check(Number(product(id).purchase_price)===95.5&&Number(product(id).mrp_amount)===150,'Create persists separate prices in database '+shell);
  check(Number(await page.locator('#productEditorForm [name=purchasePrice]').inputValue())===95.5,'Edit loads saved purchase price '+shell);
  const background=await page.locator('#productEditor').evaluate(el=>({color:getComputedStyle(el).backgroundColor,image:getComputedStyle(el).backgroundImage}));
  check(background.color==='rgb(255, 255, 255)'&&background.image==='none','Edit background is white without gradient '+shell);
  await page.locator('#productEditorForm [name=purchasePrice]').fill('86.75');await page.getByRole('button',{name:'Save Changes',exact:true}).click();await page.waitForURL(/productSaved=Y/);await page.locator('#productEditorForm').waitFor();
  check(Number(product(id).purchase_price)===86.75&&Number(product(id).mrp_amount)===150,'Editing purchase price preserves MRP '+shell);
  await page.reload({waitUntil:'domcontentloaded'});await page.locator('#productEditorForm [name=purchasePrice]').waitFor();check(Number(await page.locator('#productEditorForm [name=purchasePrice]').inputValue())===86.75,'Purchase price survives full reload '+shell);
  const token=await page.locator('#productEditorForm [name=moquiSessionToken]').inputValue();
  async function update(fields,withToken=true){return context.request.post(base+'/'+shell+'/zenith/Inventory/EditProduct/updateProduct',{form:{productId:id,...(withToken?{moquiSessionToken:token}:{}),...fields},headers:{Accept:'application/json','X-Requested-With':'XMLHttpRequest'}});}
  await update({productName:'Sample saved '+shell+' product'});check(Number(product(id).purchase_price)===86.75,'Omitted purchase price is preserved '+shell);
  await update({purchasePrice:''});check(product(id).purchase_price===null,'Blank clears optional price '+shell);
  await update({purchasePrice:'0'});check(Number(product(id).purchase_price)===0,'Zero is a valid saved purchase price '+shell);
  for(const bad of ['-1','NaN','1e1000000','9999999999999','1.123','1.1234567']){await update({purchasePrice:bad});check(Number(product(id).purchase_price)===0,'Invalid purchase price rejected '+shell+' '+bad);}
  await update({purchasePrice:'95.50'});await update({purchasePrice:'123'},false);check(Number(product(id).purchase_price)===95.5,'Missing CSRF cannot change price '+shell);
  await context.request.post(base+'/'+shell+'/zenith/Inventory/EditProduct/updateProduct',{form:{productId:'PROD_QA_FOREIGN',moquiSessionToken:token,purchasePrice:'1'},headers:{Accept:'application/json','X-Requested-With':'XMLHttpRequest'}});
  check(JSON.stringify(product('PROD_QA_FOREIGN'))===JSON.stringify(original),'Foreign product remains unchanged '+shell);
  const before=q("SELECT count(*) n FROM product WHERE owner_party_id='PROD_QA_A'")[0].n;
  await context.request.post(base+'/'+shell+'/zenith/Inventory/FindProduct/createProduct',{form:{moquiSessionToken:token,productName:'Invalid synthetic product',uqcEnumId:'PCS',mrpAmount:'150',purchasePrice:'-1'},headers:{Accept:'application/json','X-Requested-With':'XMLHttpRequest'}});
  check(q("SELECT count(*) n FROM product WHERE owner_party_id='PROD_QA_A'")[0].n===before,'Invalid create leaves no product header '+shell);
 }
 for(const shell of ['apps','qapps'])for(const width of [390,768,1440]){
  await page.setViewportSize({width,height:1000});await load('/'+shell+'/zenith/Inventory/EditProduct?productId=PROD_QA_SAMPLE');
  const visible=await page.locator('#productEditor [name=purchasePrice]').evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1&&r.width>80;});check(visible,'Responsive purchase-price field '+shell+' '+width);
  const color=await page.locator('#productEditor').evaluate(el=>getComputedStyle(el).backgroundColor);check(color==='rgb(255, 255, 255)','White edit page '+shell+' '+width);
  if(shell==='qapps')await page.screenshot({path:'tmp/product-edit-'+width+'.png',fullPage:true});
 }
 check(errors.length===0,'No browser JavaScript errors: '+errors.join('; '));
 fs.writeFileSync('tmp/product-created-samples.json',JSON.stringify(created));await context.storageState({path:'tmp/product-browser-state.json'});
 console.log('PRODUCT_PURCHASE_PRICE_CHECKS_PASSED='+count);
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
