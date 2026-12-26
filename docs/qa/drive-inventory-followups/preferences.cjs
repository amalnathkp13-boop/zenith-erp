// Stateful regression checks against the disposable Docker fixture only.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {chromium} = require('playwright');
assert.equal(process.env.DRIVE_UI_FIXTURE, '1');
assert(process.env.SMOKE_PASS);
const base = process.env.DRIVE_UI_URL || 'http://localhost:18096';
assert(['localhost', '127.0.0.1'].includes(new URL(base).hostname));
(async () => {
 const browser = await chromium.launch({channel:'msedge'});
 const ctx = await browser.newContext({viewport:{width:1366,height:900},serviceWorkers:'block'});
 const p = await ctx.newPage(); p.setDefaultTimeout(15000);
 await ctx.route('**/*',r=>['localhost','127.0.0.1'].includes(new URL(r.request().url()).hostname)?r.continue():r.abort());
 const go = async page => {await p.goto(base+'/qapps/zenith/Inventory/'+page);await p.waitForLoadState('networkidle');};
 const open = async (name,id) => {await p.getByRole('button',{name,exact:true}).click();await p.locator('#'+id).waitFor();await p.waitForTimeout(350);};
 const close = async id => {await p.locator('#'+id+' .q-card__actions>button').click();await p.locator('#'+id).waitFor({state:'hidden'});};
 const submit = async (form,transition) => {await Promise.all([p.waitForResponse(r=>r.url().includes('/'+transition)&&r.request().method()==='POST'),p.locator('#'+form+' button[type=submit]').click()]);await p.waitForLoadState('networkidle');};
 try {
  await p.goto(base+'/Login');await p.locator('#login_form_organizationId').fill('CITEST_A');await p.locator('#login_form_username').fill('john.doe');await p.locator('#login_form input[name=password]').fill(process.env.SMOKE_PASS);await p.getByRole('button',{name:'Sign in',exact:true}).click();await p.waitForURL('**/zenith/**');
  if(!process.env.DRIVE_PREF_START){await go('SerialNumbers');await open('Columns','SerialListForm_SelColsDialog');await p.getByRole('button',{name:'Reset to Default',exact:true}).click();await p.waitForLoadState('networkidle');await go('SerialNumbers');await open('Columns','SerialListForm_SelColsDialog');
  const d=p.locator('#SerialListForm_SelColsDialog');
  const fields=()=>d.locator('.q-item__section--main .q-item__label').allTextContents();
  const row=name=>d.locator('.q-item[role=listitem]').filter({has:p.locator('.q-item__label').filter({hasText:new RegExp('^'+name+'$')})});
  const original=await fields();assert.equal(new Set(original).size,8);
  await row('Batch').getByRole('button',{name:'Hide column',exact:true}).click();assert.match(await d.locator('.q-list').first().innerText(),/Batch/);
  await d.getByRole('button',{name:'Undo Changes',exact:true}).click();assert.deepEqual(await fields(),original);
  await row('Batch').getByRole('button',{name:'Hide column',exact:true}).click();
  await d.getByRole('button',{name:'Save Changes',exact:true}).click();await p.waitForLoadState('networkidle');
  await go('SerialNumbers');assert(!/Batch/.test(await p.locator('#SerialListForm_table .thead').innerText()));
  await open('Columns','SerialListForm_SelColsDialog');assert.match(await d.locator('.q-list').first().innerText(),/Batch/);
  await d.locator('.q-list').first().getByRole('button',{name:/Display/}).click();
  await p.locator('.q-menu .q-item').filter({hasText:/^New Column$/}).click();
  await row('Status').getByRole('button',{name:'Move to previous display group',exact:true}).click();
  assert.equal(new Set(await fields()).size,8);
  await p.route('**/formSelectColumns',r=>r.fulfill({status:503,contentType:'application/json',body:'{"errors":"Synthetic save failure"}'}));
  await d.getByRole('button',{name:'Save Changes',exact:true}).click();await p.waitForTimeout(600);
  assert(await d.isVisible());assert.equal(new Set(await fields()).size,8,'Failed save retains all editable fields');
  await p.unroute('**/formSelectColumns');
  await d.getByRole('button',{name:'Save Changes',exact:true}).click();await p.waitForLoadState('networkidle');
  await go('SerialNumbers');await open('Columns','SerialListForm_SelColsDialog');assert.equal(new Set(await fields()).size,8);assert.equal(await row('Status').locator('..').innerText().then(t=>t.includes('Product')),true);
  await d.getByRole('button',{name:'Reset to Default',exact:true}).click();await p.waitForLoadState('networkidle');await go('SerialNumbers');
  assert.match(await p.locator('#SerialListForm_table .thead').innerText(),/Batch/);
  console.log('PASS column hide/restore, grouping, Undo, Save/reload, simulated failure and Reset');
  }
  await go('ExpiryDashboard?withinDays=all');await open('Columns','ColumnsDialog');
  const sku=p.locator('#ColumnsForm').getByRole('checkbox',{name:'SKU',exact:true});
  if(!await sku.isChecked()){await sku.check();await submit('ColumnsForm','saveColumns');await go('ExpiryDashboard?withinDays=all');await open('Columns','ColumnsDialog');}
  assert(await sku.isChecked());await sku.uncheck();await close('ColumnsDialog');await p.reload();await open('Columns','ColumnsDialog');assert(await sku.isChecked(),'Cancel preserves previous preference');await sku.uncheck();await submit('ColumnsForm','saveColumns');await p.reload();await open('Columns','ColumnsDialog');assert(!await sku.isChecked(),'Apply survives refresh');await sku.check();await submit('ColumnsForm','saveColumns');
  console.log('PASS expiry Columns Cancel/Apply/reload and restoration');
  await go('DemandForecast');await open('Operating hours','ReorderHoursDialog');
  await p.getByRole('combobox',{name:'Default opening hour',exact:true}).click();await p.locator('.q-menu .q-item').filter({hasText:/9 AM/}).click();await p.locator('#ReorderHoursForm button[type=submit]').click();await p.waitForLoadState('networkidle');await p.reload();await open('Operating hours','ReorderHoursDialog');assert.match(await p.locator('#ReorderHoursForm').getByRole('combobox',{name:'Default opening hour',exact:true}).locator('..').innerText(),/9 AM/);await close('ReorderHoursDialog');
  for(const [term,id] of [['DRIVE_UI_P01','p:DRIVE_UI_P01'],['QA Sample Product 02','p:DRIVE_UI_P02']]){const r=await ctx.request.get(base+'/apps/zenith/Inventory/DemandForecast/getProductOptions?term='+encodeURIComponent(term));assert((await r.json()).some(x=>x.value===id));}
  const empty=await ctx.request.get(base+'/apps/zenith/Inventory/DemandForecast/getProductOptions?term=NO_FOLLOWUP_MATCH');assert.deepEqual(await empty.json(),[]);
  const options=await ctx.request.get(base+'/apps/zenith/Inventory/DemandForecast/getProductOptions?term=QA-001');assert.equal(options.status(),200);assert((await options.json()).some(x=>x.value==='p:DRIVE_UI_P01'));
  const group=await ctx.request.get(base+'/apps/zenith/Inventory/DemandForecast/getProductOptions?term=QA%20Followup%20Group');assert((await group.json()).some(x=>x.value==='g:FOLLOWUP_CAT'));
  await p.getByRole('combobox',{name:'Product or group',exact:true}).fill('QA-001');await p.locator('.q-menu .q-item').filter({hasText:'QA-001'}).first().click();await p.locator('#CheckProductForm button[type=submit]').click();await p.waitForLoadState('networkidle');await p.waitForFunction(()=>document.querySelector('.df-lookup-result')?.textContent.includes('QA-001'));assert.match(await p.locator('.df-lookup-result').innerText(),/QA-001/);
  console.log('PASS saved operating hours, exact SKU, group lookup and actual no-sale product forecast submission');
  const d=p.locator('#SerialListForm_SelColsDialog');for(const width of [1536,1366,390]){
   await p.setViewportSize({width,height:900});await go('SerialNumbers');await open('Register Serial','RegisterSerialDialog');
   let box=await p.locator('#RegisterSerialDialog .q-card').boundingBox();assert(box.x>=0&&box.x+box.width<=width+1);await close('RegisterSerialDialog');
   await open('Columns','SerialListForm_SelColsDialog');box=await d.locator('.q-card').boundingBox();assert(box.x>=0&&box.x+box.width<=width+1);
   if(width>1000)assert(await d.locator('.q-card').evaluate(e=>e.scrollHeight<=e.clientHeight+1),'All rows and footer fit on desktop');
   await p.screenshot({path:'tmp/followup-evidence/columns-'+width+'.png'});await close('SerialListForm_SelColsDialog');
  }
  console.log('PASS desktop and narrow dialog containment');
 } catch(e) {await p.screenshot({path:'tmp/followup-evidence/preferences-failure.png'});fs.writeFileSync('tmp/followup-evidence/preferences-failure.html',await p.content());throw e;}
 finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
