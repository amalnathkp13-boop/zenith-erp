// Disposable localhost only. Credentials come from FACILITY_QA_USER/PASSWORD/ORG.
// Creates one empty warehouse; writes its captured ID to the output for exact cleanup.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const base = process.env.FACILITY_QA_BASE || 'http://127.0.0.1:18085';
assert(/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(base), 'Loopback runtime required');
for (const key of ['USER','PASSWORD','ORG']) assert(process.env['FACILITY_QA_'+key], key+' required');
const out = process.env.FACILITY_QA_OUT || path.join(require('node:os').tmpdir(),'facility-location-qa');
fs.mkdirSync(out,{recursive:true});
const gstin = '29ABCDE1234F1ZW'; // Existing disposable vector from docs/qa/tax-runtime/fixture.xml.
const prefix = 'FACLOC_QA_20261201';
const summary = body => JSON.stringify({errors:body.errors,validationErrors:body.validationErrors});
function rejected(body, field) {
    assert(body.validationErrors?.some(e=>e.field === field), summary(body));
}
async function paste(control,text) {
    await control.press('ControlOrMeta+A');
    await control.evaluate((input,text)=>{const data=new DataTransfer();data.setData('text/plain',text);input.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));},text);
}

(async()=>{
 const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL || undefined});
 try {
  const page=await browser.newPage({viewport:{width:1440,height:950}});page.setDefaultTimeout(90000);
  const headers={Accept:'application/json','X-Requested-With':'XMLHttpRequest'};
  // Public signup: no registration POST and no account provisioned.
  for(const mode of ['light','dark']) {
   await page.emulateMedia({colorScheme:mode});
   await page.goto(base+'/signup',{waitUntil:'domcontentloaded'});
   for(const width of [1440,390]) {
    await page.setViewportSize({width,height:950});
    const controls=page.locator('#SignupForm input:not([type=hidden]),#SignupForm select');
    const geometry=await controls.evaluateAll(nodes=>nodes.map(el=>{
     const r=el.getBoundingClientRect(),s=getComputedStyle(el);
     return {width:r.width,height:r.height,left:r.left,right:r.right,scheme:s.colorScheme,bg:s.backgroundColor,fg:s.color,disabled:el.disabled};
    }));
    assert.equal(geometry.length,11);
    assert(geometry.every(g=>Math.abs(g.width-geometry[0].width)<1 && g.height===44 && g.left>=0 && g.right<=width && !g.disabled));
    assert(geometry.every(g=>g.scheme===mode && g.bg===(mode==='light'?'rgb(255, 255, 255)':'rgb(30, 37, 51)') && g.fg!==g.bg));
    for(const name of ['subdomain','gstin','adminPassword']) assert(await page.locator('#SignupForm [name='+name+']').evaluate(input=>{
     const r=input.getBoundingClientRect(),h=input.parentElement.querySelector('p').getBoundingClientRect();return h.top>=r.bottom && Math.abs(h.left-r.left)<1 && h.right<=r.right+1;
    }));
    await page.screenshot({path:path.join(out,'signup-'+mode+'-'+width+'.png'),fullPage:true});
    console.log('PASS signup',mode,width,'uniform fields, theme and helper alignment');
   }
   await page.locator('[name=subdomain]').fill('facility-layout-qa');
   await page.locator('[name=subdomain]').press('Tab');
   await page.locator('#subdomain-availability').filter({hasText:/available|taken|not available/i}).waitFor();
   assert(await page.locator('#subdomain-availability').evaluate(el=>el.getBoundingClientRect().top>=el.parentElement.querySelector('input').getBoundingClientRect().bottom));
  }
  await page.emulateMedia({colorScheme:'light'});await page.setViewportSize({width:1440,height:950});
  await page.goto(base+'/Login',{waitUntil:'domcontentloaded'});
  for(const [name,key] of [['organizationId','ORG'],['username','USER'],['password','PASSWORD']]) await page.locator('#login_form [name='+name+']').fill(process.env['FACILITY_QA_'+key]);
  await page.locator('#login_form button[type=submit]').click();await page.waitForURL(u=>!u.pathname.includes('Login'),{waitUntil:'domcontentloaded'});
  await page.goto(base+'/apps/zenith/Inventory/FindFacility',{waitUntil:'domcontentloaded'});
  const token=await page.locator('[name=moquiSessionToken]').first().inputValue();
  async function post(route, data) {
   const response=await page.request.post(base+'/apps/zenith/Inventory/'+route,{headers,form:{moquiSessionToken:token,...data}});
   const body=await response.json();
   // Moqui's standard screen JSON response may use an error status for validation.
   assert(response.ok() || body.validationErrors?.length,summary(body));return body;
  }
  // This table is built from a fresh entity query, independent of saved form/error values.
  async function rows() {
   const html=await (await page.request.get(base+'/apps/zenith/Inventory/FindFacility')).text();
   return page.evaluate(({html,prefix})=>[...new DOMParser().parseFromString(html,'text/html').querySelectorAll('.wf-table tbody tr')]
    .filter(row=>row.querySelector('[data-column=name]')?.textContent.trim()===prefix)
    .map(row=>({id:row.dataset.id,...Object.fromEntries(['state','gstin','pincode'].map(key=>[key,row.querySelector('[data-column='+key+']').textContent.trim()]))})),{html,prefix});
  }
  const common={facilityName:prefix,facilityTypeEnumId:'FcTpWarehouse'};
  const beforeCreate=await rows();
  rejected(await post('FindFacility/createFacility',{...common,facilityGstin:'123'}),'facilityGstin');
  rejected(await post('FindFacility/createFacility',{...common,postalCode:'123'}),'postalCode');
  rejected(await post('FindFacility/createFacility',{...common,gstStateCode:'27',facilityGstin:gstin}),'facilityGstin');
  assert.deepEqual(await rows(),beforeCreate,'Rejected creates write no facility rows');
  const fixturePath=path.join(out,'fixture.json');
  let id;
  if(fs.existsSync(fixturePath)) {
   const fixture=JSON.parse(fs.readFileSync(fixturePath,'utf8'));
   assert.equal(fixture.owner,process.env.FACILITY_QA_ORG);assert.equal(fixture.prefix,prefix);id=fixture.facilityId;
  } else {
   const created=await post('FindFacility/createFacility',common);
   assert(!created.errors?.length && !created.validationErrors?.length,summary(created));
   id=new URL(created.screenUrl,base).searchParams.get('facilityId');assert(id);
   fs.writeFileSync(fixturePath,JSON.stringify({facilityId:id,owner:process.env.FACILITY_QA_ORG,prefix},null,2));
  }
  const reset=await post('EditFacility/updateFacility',{facilityId:id,countryGeoId:'IND',gstStateCode:'',facilityGstin:'',postalCode:''});
  assert(!reset.errors?.length && !reset.validationErrors?.length,summary(reset));
  const unchanged=await rows();
  for(const patch of [{facilityGstin:'123'},{gstStateCode:'98'},{gstStateCode:'29',facilityGstin:gstin.slice(0,-1)+'X'},{gstStateCode:'27',facilityGstin:gstin},{postalCode:'123'},{postalCode:'012345'},{postalCode:'12A456'},{postalCode:'1234567'}]) {
   const body=await post('EditFacility/updateFacility',{facilityId:id,...patch});
   rejected(body,patch.facilityGstin?'facilityGstin':patch.gstStateCode?'gstStateCode':'postalCode');
   assert.deepEqual(await rows(),unchanged,'Rejected edit leaves every location field unchanged');
  }
  const saved=await post('EditFacility/updateFacility',{facilityId:id,gstStateCode:' 29 ',facilityGstin:' '+gstin.toLowerCase()+' ',postalCode:' 638001 '});
  assert(!saved.errors?.length && !saved.validationErrors?.length,summary(saved));
  rejected(await post('EditFacility/updateFacility',{facilityId:id,gstStateCode:'27'}),'facilityGstin');
  for(const shell of ['apps','qapps']) {
   await page.goto(base+'/'+shell+'/zenith/Inventory/EditFacility?facilityId='+id,{waitUntil:'domcontentloaded'});
   const form=page.locator('#FacilityForm');await form.locator('.wf-location-error').first().waitFor({state:'attached'});
   assert.equal(await page.locator('#facility-location-country').getAttribute('data-indian-pin'),'true');
   assert.equal(await form.locator('[name=facilityGstin]').inputValue(),gstin);
   assert.equal(await form.locator('[name=postalCode]').inputValue(),'638001');
   for(const width of [1440,390]) {
    await page.setViewportSize({width,height:950});
    await form.locator('[name=facilityGstin]').fill('123');await form.locator('[name=postalCode]').fill('123');
    assert(await form.locator('.wf-location-error').filter({hasText:/15-character/}).isVisible());
    assert(await form.locator('.wf-location-error').filter({hasText:/6 digits/}).isVisible());
    assert.equal(await form.locator('[name=postalCode]').getAttribute('maxlength'),'6');
    assert.equal(await form.locator('[name=facilityGstin]').getAttribute('maxlength'),'15');
    let writes=0;const watch=r=>{if(r.method()==='POST'&&/updateFacility/.test(r.url()))writes++};page.on('request',watch);
    await form.locator('button[type=submit]').click();
    await page.screenshot({path:path.join(out,shell+'-errors-'+width+'.png'),fullPage:true});
    page.off('request',watch);assert.equal(writes,0);
    await paste(form.locator('[name=facilityGstin]'),' '+gstin.toLowerCase()+' ');await form.locator('[name=facilityGstin]').press('Tab');
    await paste(form.locator('[name=postalCode]'),'1234567');
    assert.equal(await form.locator('[name=postalCode]').inputValue(),'1234567','Oversized pasted PIN is not silently truncated');
    assert(await form.locator('.wf-location-error').filter({hasText:/6 digits/}).isVisible());
    await form.locator('[name=postalCode]').fill('638001');
    assert.equal(await form.locator('[name=facilityGstin]').inputValue(),gstin);
    assert.equal(await form.locator('.wf-location-error:visible').count(),0);
    console.log('PASS',shell,width,'inline validation, maxlength, uppercase normalization and no invalid submit');
   }
   const sent=page.waitForResponse(r=>r.request().method()==='POST' && /\/updateFacility(?:\?|$)/.test(r.url()));
   await form.locator('button[type=submit]').click();
   assert((await sent).status()<400,'Valid Save Configuration remains available');
   await page.goto(base+'/'+shell+'/zenith/Inventory/FindFacility',{waitUntil:'domcontentloaded'});
   await page.locator('#warehouseFacilities.wf-ready').waitFor();await page.locator('.wf-primary').click();
   const create=page.locator('#CreateFacilityForm');await create.locator('.wf-location-error').first().waitFor({state:'attached'});
   await create.locator('[name=facilityGstin]').fill('123');await create.locator('[name=postalCode]').fill('123');
   assert.equal(await create.locator('.wf-location-error:visible').count(),2);
   await page.screenshot({path:path.join(out,shell+'-create-errors.png')});await page.keyboard.press('Escape');
   console.log('PASS',shell,'valid save and New Facility inline errors');
  }
  const partial=await post('EditFacility/updateFacility',{facilityId:id,description:prefix+' partial update'});
  assert(!partial.errors?.length && !partial.validationErrors?.length,summary(partial));
  await page.goto(base+'/apps/zenith/Inventory/EditFacility?facilityId='+id,{waitUntil:'domcontentloaded'});
  assert.equal(await page.locator('#FacilityForm [name=facilityGstin]').inputValue(),gstin,'Partial updates retain GSTIN');
  assert.equal(await page.locator('#FacilityForm [name=postalCode]').inputValue(),'638001','Partial updates retain PIN');
  const foreign=await post('EditFacility/updateFacility',{facilityId:id,countryGeoId:'GBR',facilityGstin:'',gstStateCode:'',postalCode:'SW1A 1AA'});
  assert(!foreign.errors?.length && !foreign.validationErrors?.length,summary(foreign));
  await page.goto(base+'/qapps/zenith/Inventory/EditFacility?facilityId='+id,{waitUntil:'domcontentloaded'});
  await page.locator('#FacilityForm .wf-location-error').first().waitFor({state:'attached'});
  assert.equal(await page.locator('#facility-location-country').getAttribute('data-indian-pin'),'false');
  assert.equal(await page.locator('#FacilityForm [name=postalCode]').inputValue(),'SW1A 1AA');
  assert.equal(await page.locator('#FacilityForm [name=postalCode]').getAttribute('maxlength'),'60');
  assert.equal(await page.locator('#FacilityForm .wf-location-error:visible').count(),0);
  rejected(await post('EditFacility/updateFacility',{facilityId:id,countryGeoId:'IND'}),'postalCode');
  const blank=await post('EditFacility/updateFacility',{facilityId:id,countryGeoId:'IND',gstStateCode:'',facilityGstin:'',postalCode:''});
  assert(!blank.errors?.length && !blank.validationErrors?.length,summary(blank));
  console.log('PASS backend create/edit rejects invalid values, checksum and state mismatch; normalizes valid values; accepts optional blanks. Fixture ID:',id);
 } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1});
