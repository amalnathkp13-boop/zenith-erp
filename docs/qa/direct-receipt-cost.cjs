const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
const base=process.env.RECEIPT_QA_BASE,out=process.env.RECEIPT_QA_OUT;
assert(/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(base));assert(out&&process.env.RECEIPT_QA_USER&&process.env.RECEIPT_QA_PASSWORD);
fs.mkdirSync(out,{recursive:true});
(async()=>{const b=await chromium.launch({executablePath:process.env.RECEIPT_QA_BROWSER});const checks=[];
try {const c=await b.newContext({extraHTTPHeaders:{Authorization:'Basic '+Buffer.from(process.env.RECEIPT_QA_USER+':'+process.env.RECEIPT_QA_PASSWORD).toString('base64')},viewport:{width:1440,height:1000}});
await c.request.get(base+'/apps/system/Cache/CacheList');await c.setExtraHTTPHeaders({});
const p=await c.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));
for(const surface of ['apps','qapps']){
 console.log('Checking '+surface);await p.goto(base+'/'+surface+'/zenith/Inventory/FindReceipt',{waitUntil:'domcontentloaded',timeout:90000});
 await p.getByRole('button',{name:/Receive Stock Directly/}).first().click();
 const form=p.locator('#DirectReceiveForm'),cost=form.locator('[name=valuationRate]');await cost.waitFor({state:'visible'});
 const options=await form.locator('select[name=productId] option').evaluateAll(options=>options.filter(o=>o.value).map(o=>o.value));assert(options.length);
 await form.locator('select[name=productId]').selectOption(options[0]);await form.locator('[name=quantityDiff]').fill('1');await cost.fill('');
 let posts=0;const record=r=>{if(r.method()==='POST'&&r.url().includes('receiveDirectStock'))posts++};p.on('request',record);
 await form.locator('[type=submit]').click();assert(await cost.isVisible());assert.equal(posts,0,'Blank cost must not submit');
 assert(!/Unit Cost[^\n]*optional/i.test(await form.innerText()));
 checks.push(surface+' blank cost blocked with dialog retained and required label');
 const native=await c.request.get(base+'/apps/system/Cache/CacheList');const token=(await native.text()).match(/name="moquiSessionToken" value="([^"]+)"/)?.[1];assert(token);
 const r=await c.request.post(base+'/'+surface+'/zenith/Inventory/FindReceipt/receiveDirectStock',{headers:{Accept:'application/json','X-Requested-With':'XMLHttpRequest'},form:{moquiSessionToken:token,productId:'POS_QA_A_P18',facilityId:'POS_QA_A_FAC',quantityDiff:'1'}});
 const data=await r.json();assert(data.validationErrors?.some(e=>e.field==='valuationRate'&&e.message==='Cost is required. Please enter a valid cost'),JSON.stringify(data));checks.push(surface+' bypassed empty cost rejected by backend');
 await p.screenshot({path:out+'/'+surface+'-required-cost.png'});p.off('request',record);
}
assert.equal(errors.length,0,errors.join('\n'));checks.push('No browser errors');fs.writeFileSync(out+'/cost-browser-results.json',JSON.stringify({passed:true,checks},null,2));console.log(checks);
}finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1});
