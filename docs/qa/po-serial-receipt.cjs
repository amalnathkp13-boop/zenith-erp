const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
const base=process.env.SERIAL_QA_BASE,out=process.env.SERIAL_QA_OUT;
assert(/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(base));assert(out&&process.env.SERIAL_QA_USER&&process.env.SERIAL_QA_PASSWORD);fs.mkdirSync(out,{recursive:true});
(async()=>{const b=await chromium.launch({executablePath:process.env.SERIAL_QA_BROWSER});const checks=[];
try{const c=await b.newContext({extraHTTPHeaders:{Authorization:'Basic '+Buffer.from(process.env.SERIAL_QA_USER+':'+process.env.SERIAL_QA_PASSWORD).toString('base64')},viewport:{width:1440,height:1000}});
await c.request.get(base+'/apps/system/Cache/CacheList');await c.setExtraHTTPHeaders({});
const p=await c.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));
const snapshot=async()=>{const r=await c.request.get(base+'/apps/zenith/Inventory/FiveQaAcceptance/snapshot');assert.equal(r.status(),200);return r.json()};
for(const surface of ['apps','qapps']){
 const order=process.env['SERIAL_QA_PO_'+surface.toUpperCase()];assert(order);const numbers=['QA_'+surface+'_SERIAL_1','QA_'+surface+'_SERIAL_2'];
 console.log('Checking '+surface);let data=await snapshot();
 await p.goto(base+'/'+surface+'/zenith/Inventory/ReceiveInventory?orderId='+order,{waitUntil:'domcontentloaded',timeout:90000});
 if(!data.assets.some(a=>a.orderId===order)){
  await p.getByRole('button',{name:/Receive item/i}).first().click();
  const serial=p.locator('[name=serialNumbersText]:visible');await serial.waitFor();await serial.fill(numbers.join('\n'));
  const form=serial.locator('xpath=ancestor::form');const nativeSelect=form.locator('select[name=facilityId]');
  await form.locator('[name=quantityAccepted]').fill('2');
  if(await nativeSelect.count())await nativeSelect.selectOption('100000',{force:true});
  else{await form.getByRole('combobox').first().click();await p.getByRole('option').first().click()}
  await p.screenshot({path:out+'/'+surface+'-po-serial-input.png'});
  await form.locator('[type=submit]').click();
  for(let n=0;n<20;n++){data=await snapshot();if(data.assets.some(a=>a.orderId===order))break;await p.waitForTimeout(250)}
 }
 const lots=data.assets.filter(a=>a.orderId===order);assert.equal(lots.length,1);assert.equal(Number(lots[0].qoh),2);assert.equal(Number(lots[0].cost),25000);
 const units=data.serials.filter(s=>s.orderId===order);assert.equal(units.length,2);assert(units.every(s=>s.assetId===lots[0].assetId&&s.status==='SnInStock'));assert.deepEqual(units.map(s=>s.number).sort(),numbers.sort());checks.push(surface+' UI receipt posts two units and two linked serial identities at recorded cost');
 await p.goto(base+'/'+surface+'/zenith/Inventory/ReceiveInventory?orderId='+order,{waitUntil:'domcontentloaded'});await p.screenshot({path:out+'/'+surface+'-po-serial-received.png'});
 const native=await c.request.get(base+'/apps/system/Cache/CacheList');const token=(await native.text()).match(/name="moquiSessionToken" value="([^"]+)"/)?.[1];assert(token);
 const before=await snapshot();const replay=await c.request.post(base+'/'+surface+'/zenith/Inventory/ReceiveInventory/receiveItem',{headers:{Accept:'application/json','X-Requested-With':'XMLHttpRequest'},form:{moquiSessionToken:token,orderId:order,orderItemSeqId:'00001',facilityId:'100000',quantityAccepted:'2',serialNumbersText:numbers.join('\n')}});
 const result=await replay.json();assert(result.errors?.length||result.validationErrors?.length);assert.deepEqual(await snapshot(),before,'Replay creates no duplicate lot, stock, identity or audit');checks.push(surface+' repeat receipt rejected without any extra stock/serial/audit');
}
const final=await snapshot();assert.equal(Number(final.audits),final.serials.length);assert.equal(errors.length,0,errors.join('\n'));checks.push('One registration audit per serial and zero browser script errors');fs.writeFileSync(out+'/po-serial-browser-results.json',JSON.stringify({passed:true,checks},null,2));console.log(checks);
}finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1});
