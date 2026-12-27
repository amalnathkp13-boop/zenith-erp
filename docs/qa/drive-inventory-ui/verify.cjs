// Native renderer checks on a disposable local DRIVE_UI_* inventory fixture only.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {chromium}=require('playwright');
const base=process.env.DRIVE_UI_URL||'http://127.0.0.1:18096';
assert(['localhost','127.0.0.1'].includes(new URL(base).hostname),'Local verification only');
assert.equal(process.env.DRIVE_UI_FIXTURE,'1','Explicit disposable fixture opt-in required');
assert(process.env.SMOKE_PASS,'Set the disposable demo password');
assert(!process.env.DRIVE_UI_SHELL||['apps','qapps'].includes(process.env.DRIVE_UI_SHELL));
const output=process.env.DRIVE_UI_OUTPUT||'tmp/drive-ui-evidence';
fs.mkdirSync(output,{recursive:true});
const results=[];
const pass=(name,details)=>{results.push({name,details});console.log('PASS',name)};
(async()=>{
 const browser=await chromium.launch({channel:process.env.DRIVE_UI_BROWSER||'msedge',headless:true});
 try {
  for(const shell of (process.env.DRIVE_UI_SHELL ? [process.env.DRIVE_UI_SHELL] : ['apps','qapps'])) {
   const context=await browser.newContext({viewport:{width:1366,height:900},serviceWorkers:'block'});
   await context.route('**/*',r=>['localhost','127.0.0.1'].includes(new URL(r.request().url()).hostname)?r.continue():r.abort());
   const page=await context.newPage(),errors=[],writes=[];
   page.setDefaultTimeout(15000);
   page.on('pageerror',e=>errors.push(e.message));
   page.on('request',r=>{if(r.method()==='POST')writes.push({url:r.url(),data:r.postData(),headers:r.headers()})});
   await page.goto(base+'/Login');await page.locator('#login_form_organizationId').fill(process.env.DRIVE_UI_ORGANIZATION||'CITEST_A');
   await page.locator('#login_form_username').fill(process.env.SMOKE_USER||'john.doe');await page.locator('#login_form input[name="password"]').fill(process.env.SMOKE_PASS);
   await page.getByRole('button',{name:'Sign in',exact:true}).click();await page.waitForURL('**/zenith/**');
   const go=async(route)=>{await page.goto(base+'/'+shell+'/zenith/'+route,{waitUntil:'networkidle'});await page.waitForTimeout(250);assert(!/\[Template Error|Error rendering screen/.test(await page.locator('body').innerText()),route)};
   const shot=async(name)=>page.screenshot({path:output+'/'+shell+'-'+name+'.png'});
   const geometry=async(selector)=>page.locator(selector).evaluate(e=>{const r=e.getBoundingClientRect();return{x:r.x,y:r.y,w:r.width,h:r.height,scroll:e.scrollWidth}});
   const settled=async()=>{await page.waitForLoadState('networkidle');await page.waitForTimeout(100)};
   const closeDialog=async(id)=>{await page.locator('#'+id).getByRole('button',{name:shell==='apps'?'×':'close',exact:true}).click().catch(async()=>{await page.locator('#'+id+' .modal-header .close,#'+id+' .q-card__actions>button').first().click()});await settled()};
   const clickCheck=async(name)=>{if(shell==='apps')await page.locator('input[name="'+name+'"]').check();else await page.locator('input[name="'+name+'"]').locator('..').click()};
   await go('Dashboard?showSettings=1');
   const actions=page.locator('.home-customize-layout');
   const save=await geometry('#DashLayoutForm_saveBtn');
   const reset=await actions.locator('.home-layout-links a,.home-layout-links button').filter({hasText:'Reset to Default'}).first().boundingBox();
   const close=await actions.getByRole('link',{name:'Close',exact:true}).boundingBox();
   assert(Math.abs(save.y-reset.y)<=1&&Math.abs(save.y-close.y)<=1,'Customize controls align');
   assert(save.h>=44&&reset.height>=44&&close.height>=44);
   assert.equal(await page.locator('#DashLayoutForm_saveBtn').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(8, 104, 239)');
   assert.equal(await page.locator('#DashLayoutForm_saveBtn').evaluate(e=>e.form.id),'DashLayoutForm');
   await shot('dashboard-actions');
   await page.locator('.zdash-dr summary').click();
   const from=await geometry('.zdash-dr input[name="dashDate"]'),to=await geometry('.zdash-dr input[name="dashDateTo"]');
   assert(Math.abs(from.x-to.x)<=1&&Math.abs(from.w-to.w)<=1&&Math.abs(from.h-to.h)<=1,'Date inputs align');
   await page.locator('.zdash-dr input[name="dashDate"]').fill('2026-12-01');await page.locator('.zdash-dr input[name="dashDateTo"]').fill('2026-12-03');
   await page.getByRole('button',{name:'Apply range',exact:true}).click();await settled();
   assert(page.url().includes('dashDate=2026-12-01')&&page.url().includes('dashDateTo=2026-12-03'));
   pass(shell+' dashboard native date geometry and request');
   await go('Inventory/InventoryDashboard');
   const options=await page.locator('select[name="dashFacilityId"] option').evaluateAll(ns=>ns.map(n=>({id:n.value,text:n.textContent})));
   assert(options.some(n=>n.id==='DRIVE_UI_NULL'&&n.text.includes('DRIVE_UI_NULL')));
   assert(options.some(n=>n.id==='DRIVE_UI_EMPTY'&&n.text.includes('DRIVE_UI_EMPTY')));
   assert.equal(options.filter(n=>n.text==='QA Main Store').length,2);
   assert(!options.some(n=>n.id==='DRIVE_UI_FOREIGN'));
   assert(options.some(n=>n.text.includes('<display>')&&n.text.includes('கிடங்கு')));
   await page.emulateMedia({colorScheme:'dark'});
   await page.locator('.ivd-date summary').click();
   assert.equal(await page.locator('.ivd-date input[name="dashDate"]').evaluate(e=>getComputedStyle(e).colorScheme),'light');
   assert.equal(await page.locator('select[name="dashFacilityId"]').evaluate(e=>getComputedStyle(e).colorScheme),'light');
   await page.emulateMedia({forcedColors:'active'});assert.equal(await page.locator('select[name="dashFacilityId"]').evaluate(e=>getComputedStyle(e).forcedColorAdjust),'auto');
   await page.emulateMedia({forcedColors:'none',colorScheme:'light'});
   await page.locator('select[name="dashFacilityId"]').selectOption('DRIVE_UI_B');await settled();assert(page.url().includes('dashFacilityId=DRIVE_UI_B'));
   pass(shell+' warehouse labels, identity, scope and native light controls');
   await go('Inventory/StockLevels');
   const originalTotals=await page.locator('#stockLevels .xf-summary-num').allTextContents();assert.equal(originalTotals.length,5);
   for(const width of [320,390,768,1366,1920]) {
    await page.setViewportSize({width,height:900});await settled();
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Stock Levels document containment '+width);
    const value=await geometry('.sl-total-value');assert(value.scroll<=value.w+1,'Complete amount contained '+width);
    const table=await geometry('#StockLevelForm_table');
    if(width>1100){const wrap=await geometry('.sl-table-scroll');assert(table.w<=wrap.w+2&&table.scroll<=wrap.w+2,'Full desktop table '+width)}
    assert.deepEqual(await page.locator('#stockLevels .xf-summary-num').allTextContents(),originalTotals);
   }
   await page.setViewportSize({width:1366,height:900});await shot('stock-levels');
   await page.locator('.sl-filter').click();await settled();
   const filter=page.locator('#StockLevelForm_hdialog');assert(!/Template Error/.test(await filter.innerText()));
   assert.equal(await filter.locator('input[name="pseudoId_not"]').count(),1);assert.equal(await filter.locator('[name="pseudoId_op"]').count(),1);assert.equal(await filter.locator('input[name="pseudoId_ic"]').count(),1);
   await filter.locator('input[name="pseudoId"]').fill('qa-001');
   await shot('stock-filters');await filter.getByRole('button',{name:'Find',exact:true}).click();await settled();
   assert((await page.locator('#StockLevelForm_table').innerText()).includes('QA-001'));assert(!(await page.locator('#StockLevelForm_table').innerText()).includes('QA-002'));
   await page.locator('.sl-filter').click();await settled();await page.locator('#StockLevelForm_hdialog').getByRole('button',{name:'Clear Parameters',exact:true}).click();await settled();
   assert.equal(await page.locator('#StockLevelForm_hdialog input[name="pseudoId"]').inputValue(),'');await closeDialog('StockLevelForm_hdialog');
   pass(shell+' stock amounts, responsive list, Ignore Case find and clear');
   for(const [screen,id,trigger]of[['StockAdjustments','NewAdjDialog','New Adjustment'],['GatePasses','NewGatePassDialog','Issue Gate Pass'],['CreateCatalogue','NewCatalogueDialog','New Catalogue']]) {
    await go('Inventory/'+screen);
    for(const width of [320,390,768,1366,1920]) {
     await page.setViewportSize({width,height:900});await page.getByText(trigger,{exact:true}).first().click();await settled();
     const dialog=page.locator('#'+id),panel=await dialog.locator('.modal-content,.q-card').boundingBox();
     assert(panel.x>=-1&&panel.x+panel.width<=width+1,id+' panel containment '+width);
     const footer=await dialog.locator('.inv-dialog-footer').boundingBox();assert(footer.width>0,id+' footer');
     if(width===1366)await shot(id);
     const before=writes.length;await dialog.getByRole('button',{name:id==='NewCatalogueDialog'?'Back':'Cancel',exact:true}).click();await settled();assert.equal(writes.length,before,'Cancel does not submit');
    }
   }
   pass(shell+' three creation dialogs: viewport matrix and cancel without saving');
   await page.setViewportSize({width:1366,height:900});await go('Inventory/CreateCatalogue?productCategoryId=DRIVE_UI_CAT');
   const selector=page.locator('#AddProductForm');
   const originalMembers=await page.locator('#MemberList_table').locator('[id*=_removeBtn_]').count();
   const available=shell==='apps'?selector.locator('input[type="checkbox"]'):selector.locator('.q-checkbox[role="checkbox"]');
   assert(await available.count()>=2);await available.nth(0).click();await available.nth(1).click();await settled();
   assert.equal((await selector.locator('.cat-selection-count').innerText()).trim(),'2 selected');
   const label=await selector.locator('.control-label,.q-field__label').first().boundingBox();const first=await available.first().boundingBox();assert(label.y+label.height<=first.y+2,'Product heading above checklist');
   await shot('product-selector');const before=writes.length;await selector.getByRole('button',{name:'Add selected products',exact:true}).click();await settled();
   assert.equal(writes.length,before+1,'One add request');await page.waitForFunction(expected=>document.querySelectorAll('#MemberList_table [id*=_removeBtn_]').length===expected,originalMembers+2);
   pass(shell+' catalogue checkbox count and selected-only membership submission');
   await go('Inventory/GatePasses');
   for(const width of [1366,1920]){await page.setViewportSize({width,height:900});const table=await geometry('#GatePassListForm_table'),card=await geometry('#gatePassCard');assert(table.w<=card.w&&table.scroll<=card.w,'Gate passes fit desktop');}
   const row=page.locator('#GatePassListForm_table tr,#GatePassListForm_table .tr').filter({hasText:'DRIVE_UI_GP1'}).last();
   await row.locator('input[name="vehicleNumber"]').fill('QA-UPDATED-'+shell);const beforeUpdate=writes.length;await row.getByRole('button',{name:'Update',exact:true}).click();await settled();assert.equal(writes.length,beforeUpdate+1);
   await go('Inventory/GatePasses');assert((await page.locator('#GatePassListForm_table').innerText()).includes('DRIVE_UI_GP2'));
   const updated=page.locator('#GatePassListForm_table tr,#GatePassListForm_table .tr').filter({hasText:'DRIVE_UI_GP1'}).last();assert.equal(await updated.locator('input[name="vehicleNumber"]').inputValue(),'QA-UPDATED-'+shell);
   const print=updated.locator('a[id*="printAction"]');assert((await print.getAttribute('href')).includes('gatePassId=DRIVE_UI_GP1'));
   pass(shell+' gate pass desktop layout, selected-row update and Print identity');
   assert.deepEqual(errors,[],'No new browser page errors');await context.close();
  }
 }finally{await browser.close();fs.writeFileSync(output+'/results.json',JSON.stringify(results,null,2))}
})().catch(e=>{console.error(e);process.exitCode=1});
