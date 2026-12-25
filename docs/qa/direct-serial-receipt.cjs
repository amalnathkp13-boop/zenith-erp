const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
const base=process.env.SERIAL_QA_BASE,out=process.env.SERIAL_QA_OUT;
assert(/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(base));assert(out&&process.env.SERIAL_QA_USER&&process.env.SERIAL_QA_PASSWORD);fs.mkdirSync(out,{recursive:true});
(async()=>{const b=await chromium.launch({executablePath:process.env.SERIAL_QA_BROWSER});const checks=[];
try{const c=await b.newContext({extraHTTPHeaders:{Authorization:'Basic '+Buffer.from(process.env.SERIAL_QA_USER+':'+process.env.SERIAL_QA_PASSWORD).toString('base64')},viewport:{width:1440,height:1000}});
await c.request.get(base+'/apps/zenith/Inventory/FiveQaAcceptance/snapshot',{timeout:90000});await c.setExtraHTTPHeaders({});
const p=await c.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));
const snapshot=async()=>{const r=await c.request.get(base+'/apps/zenith/Inventory/FiveQaAcceptance/snapshot');assert.equal(r.status(),200);return r.json()};
for(const surface of ['apps','qapps']){
 console.log('Checking '+surface);const numbers=['QA_'+surface+'_DIRECT_1','QA_'+surface+'_DIRECT_2'];let data=await snapshot();
 await p.goto(base+'/'+surface+'/zenith/Inventory/FindReceipt',{waitUntil:'domcontentloaded',timeout:90000});await p.getByRole('button',{name:/Receive Stock Directly/}).first().click();
 const form=p.locator('#DirectReceiveForm'),source=form.locator('select[name=productId]'),serial=form.locator('[name=serialNumbersText]');
 await form.locator('[data-direct-serials]').waitFor({state:'attached'});
 const plain=await source.locator('option').evaluateAll(options=>options.find(o=>o.value&&o.dataset.serialTracking!=='Y')?.value);assert(plain);
 await source.selectOption(plain);assert(!await serial.isVisible());
 if(surface==='apps'){await form.locator('.select2-selection').first().click();await p.getByRole('treeitem',{name:/QA_SERIAL_PREVIEW/}).click();assert.equal(await source.inputValue(),'QA_SERIAL_PREVIEW');checks.push('apps product selected by mouse above the receipt dialog');}else await source.selectOption('QA_SERIAL_PREVIEW');await serial.waitFor({state:'visible'});await form.locator('[name=quantityDiff]').fill('2');await form.locator('[name=valuationRate]').fill('25000');
 assert((await serial.boundingBox()).width >= (await form.locator('[name=valuationRate]').boundingBox()).width*.95,'Serial input aligns with the receiving controls');
 await serial.fill('QA-only-one');let posts=0;const record=r=>{if(r.method()==='POST'&&r.url().includes('receiveDirectStock'))posts++};p.on('request',record);
 await form.locator('[type=submit]').click();await p.getByText('Enter one unique serial number per received unit, one per line.',{exact:true}).waitFor();assert.equal(posts,0);assert(await serial.isVisible());checks.push(surface+' count mismatch rejected without submitting/closing');
 await source.selectOption(plain);assert(!await serial.isVisible());await source.selectOption('QA_SERIAL_PREVIEW');assert.equal(await serial.inputValue(),'');checks.push(surface+' serial field follows product and clears stale values');
 await serial.fill(numbers.join('\n'));await p.screenshot({timeout:30000,path:out+'/'+surface+'-direct-serial-input.png'});
 if(!data.serials.some(s=>s.number===numbers[0])){
  await serial.fill(numbers.join('\n'));const native=form.locator('select[name=facilityId]');
  if(await native.count())await native.selectOption('100000',{force:true});else{await form.getByRole('combobox').last().click();await p.locator('.q-menu [role=option]').first().click()}
  await p.screenshot({timeout:30000,path:out+'/'+surface+'-direct-serial-input.png'});await form.locator('[type=submit]').click();
  for(let n=0;n<20;n++){data=await snapshot();if(data.serials.some(s=>s.number===numbers[0]))break;await p.waitForTimeout(250)}
 }
 const units=data.serials.filter(s=>numbers.includes(s.number));assert.equal(units.length,2);assert(units.every(s=>s.status==='SnInStock'&&!s.orderId&&s.assetId===units[0].assetId));
 const lot=data.assets.find(a=>a.assetId===units[0].assetId);assert(lot);assert.equal(Number(lot.qoh),2);assert.equal(Number(lot.atp),2);assert.equal(Number(lot.cost),25000);checks.push(surface+' two received units and two serials linked to one direct lot');
 const native=await c.request.get(base+'/apps/system/Cache/CacheList');const token=(await native.text()).match(/name="moquiSessionToken" value="([^"]+)"/)?.[1];assert(token);
 const before=await snapshot();const replay=await c.request.post(base+'/'+surface+'/zenith/Inventory/FindReceipt/receiveDirectStock',{headers:{Accept:'application/json','X-Requested-With':'XMLHttpRequest'},form:{moquiSessionToken:token,productId:'QA_SERIAL_PREVIEW',facilityId:'100000',quantityDiff:'2',valuationRate:'25000',serialNumbersText:numbers.join('\n')}});const result=await replay.json();assert(result.errors?.length||result.validationErrors?.length);assert.deepEqual(await snapshot(),before);checks.push(surface+' duplicate receipt adds no stock/serial/audit');p.off('request',record);
}
const final=await snapshot();assert.equal(Number(final.audits),final.serials.length);assert.equal(errors.length,0,errors.join('\n'));checks.push('One audit per serial and no browser errors');fs.writeFileSync(out+'/direct-serial-browser-results.json',JSON.stringify({passed:true,checks},null,2));console.log(checks);
}finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1});
