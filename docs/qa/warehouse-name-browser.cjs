const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
const base=process.env.WAREHOUSE_QA_BASE,out=process.env.WAREHOUSE_QA_OUT;
assert(/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(base),'Disposable loopback runtime required');
assert(out&&process.env.WAREHOUSE_QA_USER&&process.env.WAREHOUSE_QA_PASSWORD);
fs.mkdirSync(out,{recursive:true});
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.WAREHOUSE_QA_BROWSER});
 const checks=[];
 try {
 const context=await browser.newContext({extraHTTPHeaders:{Authorization:'Basic '+Buffer.from(process.env.WAREHOUSE_QA_USER+':'+process.env.WAREHOUSE_QA_PASSWORD).toString('base64')},viewport:{width:1440,height:1000}});
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 for(const surface of ['apps','qapps']){
  console.log('Checking '+surface);
  await page.goto(base+'/'+surface+'/zenith/Inventory/FindFacility',{waitUntil:'domcontentloaded',timeout:90000});
  await page.locator('#warehouseFacilities [data-column=name]').first().waitFor();
  const names=await page.locator('#warehouseFacilities [data-column=name]').allTextContents();assert(names.length);
  await page.locator('.wf-new-slot button').first().click();
  const input=page.locator('#CreateFacilityForm [name=facilityName]');await input.waitFor({state:'visible'});
  let posts=0;const record=request=>{if(request.method()==='POST'&&request.url().includes('createFacility'))posts++};page.on('request',record);
  for(const value of [names[0],names[0].toUpperCase(),'  '+names[0]+'  ']){
   await input.fill(value);await page.locator('#CreateFacilityForm [type=submit]').click();
   await page.locator('#CreateFacilityForm .wf-location-error').filter({hasText:'A facility with this name already exists'}).waitFor();
   assert(await input.isVisible(),'Dialog remains open');
   assert.equal(posts,0,'Client rejection sends no create request');checks.push(surface+' rejects duplicate without closing dialog');
  }
  const native=await context.request.get(base+'/apps/system/Cache/CacheList');
  const token=(await native.text()).match(/name="moquiSessionToken" value="([^"]+)"/)?.[1];assert(token);
  const response=await context.request.post(base+'/'+surface+'/zenith/Inventory/FindFacility/createFacility',{headers:{Accept:'application/json','X-Requested-With':'XMLHttpRequest'},form:{moquiSessionToken:token,facilityName:names[0],facilityTypeEnumId:'FcTpWarehouse'}});
  const data=await response.json();assert(data.validationErrors?.some(e=>e.field==='facilityName'),JSON.stringify(data));
  checks.push(surface+' backend rejects bypassed duplicate');
  await page.screenshot({path:out+'/'+surface+'-duplicate-rejected.png'});page.off('request',record);
 }
 assert.equal(errors.length,0,errors.join('\n'));checks.push('No browser script errors');
 fs.writeFileSync(out+'/browser-results.json',JSON.stringify({passed:true,checks},null,2));console.log(checks);
 } finally {await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
