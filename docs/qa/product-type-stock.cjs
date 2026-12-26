const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
const base=process.env.TYPE_QA_BASE,out=process.env.TYPE_QA_OUT,id=process.env.TYPE_QA_PRODUCT;
assert(/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(base));assert(out&&id&&process.env.TYPE_QA_USER&&process.env.TYPE_QA_PASSWORD);fs.mkdirSync(out,{recursive:true});
(async()=>{const b=await chromium.launch({executablePath:process.env.TYPE_QA_BROWSER});const checks=[];
try{const c=await b.newContext({extraHTTPHeaders:{Authorization:'Basic '+Buffer.from(process.env.TYPE_QA_USER+':'+process.env.TYPE_QA_PASSWORD).toString('base64')},viewport:{width:1440,height:1000}});
await c.request.get(base+'/apps/system/Cache/CacheList');await c.setExtraHTTPHeaders({});
const p=await c.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));
for(const surface of ['apps','qapps']){
 const url=base+'/'+surface+'/zenith/Inventory/EditProduct?productId='+encodeURIComponent(id);console.log('Checking '+surface);
 await p.goto(url,{waitUntil:'domcontentloaded',timeout:90000});
 const select=p.locator('[name=productTypeEnumId]');assert.equal(await select.inputValue(),'PtAsset');
 await select.selectOption('PtService');await p.getByRole('button',{name:/Save changes/i}).first().click();
 await p.locator('[data-pe-status]').filter({hasText:'Cannot change Product Type to Service while stock remains at a store or warehouse. Clear or adjust stock to zero first.'}).waitFor();
 checks.push(surface+' rejects Service conversion with clear editor error');
 await p.screenshot({path:out+'/'+surface+'-service-conversion-blocked.png',fullPage:true});
 await p.goto(url,{waitUntil:'domcontentloaded'});assert.equal(await select.inputValue(),'PtAsset');assert((await p.locator('body').innerText()).includes('764'));checks.push(surface+' saved physical type and stock retained');
}
assert.equal(errors.length,0,errors.join('\n'));checks.push('No browser errors');fs.writeFileSync(out+'/type-browser-results.json',JSON.stringify({passed:true,checks},null,2));console.log(checks);
}finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1});
