// Exercises real pages and the native CSRF-protected preference transition in a disposable local preview.
const assert=require('node:assert/strict'),fs=require('node:fs');
const {chromium}=require('playwright');
const base=process.env.QUICK_QA_BASE || 'http://127.0.0.1:18206';
assert(process.env.QUICK_QA_DISPOSABLE==='true' && process.env.QUICK_QA_PASSWORD,'Explicit disposable credentials required');
assert(['127.0.0.1','localhost'].includes(new URL(base).hostname),'Loopback preview only');
const {execFileSync}=require('node:child_process');
const query=sql=>JSON.parse(execFileSync('java',['-cp',process.env.QUICK_QA_H2,'docs/qa/dashboard-quick-actions/QuickActionsDbProbe.java'],{input:sql,encoding:'utf8'}));
assert(process.env.QUICK_QA_H2,'Disposable H2 driver path required');
const businessSql='SELECT COUNT(*) AS record_count, COALESCE(SUM(invoice_total),0) AS total, COALESCE(SUM(applied_payments_total),0) AS applied FROM invoice';
const before=query(businessSql);
const output='tmp/quick-actions-proof';fs.mkdirSync(output,{recursive:true});
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.QUICK_QA_CHROME || undefined});
 const results=[],errors=[];
 const check=(label,test)=>{assert(test,label);results.push(label)};
 try{
  const context=await browser.newContext({viewport:{width:1536,height:960}});
  await context.request.get(base+'/apps/zenith/Dashboard',{timeout:120000,headers:{Authorization:'Basic '+Buffer.from('shortcuts.preview.user:'+process.env.QUICK_QA_PASSWORD).toString('base64')}});
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(25000);
  const render=async(shell,query='')=>{
   await page.goto(base+'/'+shell+'/zenith/Dashboard'+query,{waitUntil:'domcontentloaded',timeout:120000});
   await page.locator('.home-plot svg').waitFor();
   check(shell+' renders without a dashboard source error',await page.locator('#homeDashboard .home-notice[role=alert]').count()===0);
  };
  // Shortcuts are off until a user turns them on in Customize.
  const showShortcuts=async target=>{
   await target.goto(base+'/apps/zenith/Dashboard?showSettings=1',{waitUntil:'domcontentloaded',timeout:120000});
   await target.getByLabel('Shortcuts',{exact:true}).check();
   await target.locator('#homeSettings').getByRole('button',{name:'Save',exact:true}).click();
   await target.locator('#homeQuickActionTiles').waitFor();
  };
  await showShortcuts(page);
  for(const shell of ['apps','qapps']){
   await render(shell);
   const cards=page.locator('#homeDashboard .home-card');
   check(shell+' four original KPI cards retained',await cards.count()===4);
   const originalCardValues=await cards.locator('strong').allTextContents();
   const summary=page.locator('#homeQuickActionSettings>summary'),form=page.locator('#homeQuickActionForm');
   await summary.click();check(shell+' customization opens',await form.isVisible());
   const options=await form.locator('select').first().locator('option').evaluateAll(rows=>rows.filter(x=>x.value).map(x=>({id:x.value,label:x.textContent})));
   check(shell+' Wastage is an available destination',options.some(x=>x.id==='wastage'));
   check(shell+' immutable shortcut IDs are unique',new Set(options.map(x=>x.id)).size===options.length);
   await form.locator('select').nth(4).selectOption('wastage');
   await form.getByRole('button',{name:'Save shortcuts',exact:true}).click();
   await page.getByText('Shortcuts saved.',{exact:true}).waitFor();
   const wastage=page.locator('#homeQuickActionTiles [data-action-id=wastage]');
   check(shell+' replaces Bank Recon with Wastage',await wastage.count()===1 && await page.locator('#homeQuickActionTiles [data-action-id=bank-recon]').count()===0);
   check(shell+' destination preserves shell',await wastage.getAttribute('href')==='/'+shell+'/zenith/pos/Wastage');
   check(shell+' selected icon changes with action',await wastage.locator('.qic').innerText()==='delete_outline');
   check(shell+' selected icon has a theme tint',await wastage.evaluate(el=>getComputedStyle(el.querySelector('.qic')).color)==='rgb(220, 38, 38)');
   await render(shell);
   check(shell+' preference survives reload',await wastage.count()===1);
   await wastage.click();await page.waitForURL('**/pos/Wastage');
   check(shell+' Wastage navigation resolves',!(await page.locator('body').innerText()).includes('Error rendering'));
   await render(shell);
   await summary.click();await form.locator('select').nth(4).selectOption('sales-order');
   await form.getByRole('button',{name:'Save shortcuts',exact:true}).click();
   await form.getByText('Choose each shortcut only once.',{exact:true}).waitFor();results.push(shell+' duplicate shortcut is rejected without saving');
   await form.getByRole('button',{name:'Cancel',exact:true}).click();
   check(shell+' cancel restores saved selections',await form.locator('select').nth(4).inputValue()==='wastage');
   await summary.click();await page.locator('#homeDashboard h1').click();check(shell+' outside click closes settings',!(await form.isVisible()));
   await summary.click();await page.keyboard.press('Escape');check(shell+' Escape closes settings',!(await form.isVisible()));
   // Test the native save boundary independently of client validation.
   const config=JSON.parse(await page.locator('#homeDashboard').getAttribute('data-config'));
   const original=['sales-order','purchase-order','sales-invoice','purchase-bill','wastage','add-contact'];
   for(const payload of [['https://example.invalid',...original.slice(1)],[original[0],...original.slice(0,5)],{},['wastage']]){
    const response=await context.request.post(base+config.actionsSaveUrl,{form:{payload:JSON.stringify(payload),moquiSessionToken:config.token}});
    const body=await response.json();check(shell+' server rejects invalid preference payload '+JSON.stringify(payload),body.saved===false && !!body.error);
   }
   const noToken=await context.request.post(base+config.actionsSaveUrl,{form:{payload:JSON.stringify(original)}});
   check(shell+' missing CSRF token cannot save',noToken.status()>=400 || !(await noToken.text()).includes('"saved":true'));
   await render(shell);check(shell+' rejected saves leave stored settings intact',await wastage.count()===1);
   await page.setViewportSize({width:1536,height:960});await page.screenshot({path:output+'/'+shell+'-desktop.png'});
   assert.deepEqual(await cards.locator('strong').allTextContents(),originalCardValues);results.push(shell+' preference changes leave KPI values unchanged');
   const tops=await cards.evaluateAll(rows=>rows.map(x=>Math.round(x.getBoundingClientRect().top)));
   check(shell+' original desktop KPI row retained',new Set(tops).size===1);
   await summary.click();await page.screenshot({path:output+'/'+shell+'-customize.png'});await page.keyboard.press('Escape');
   for(const width of [390,768,1440]){
    await page.setViewportSize({width,height:960});
    check(shell+' '+width+' no document overflow',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await summary.click();
    const rect=await page.locator('.home-qa-panel').boundingBox();check(shell+' '+width+' settings stay within viewport',rect.x>=0 && rect.x+rect.width<=width+1);
    await page.keyboard.press('Escape');
    if(width===390)await page.screenshot({path:output+'/'+shell+'-mobile.png'});
   }
   await summary.click();
   for(const field of await form.locator('select').all()) await field.selectOption('');
   await form.getByRole('button',{name:'Save shortcuts',exact:true}).click();
   await page.getByText('Shortcuts saved.',{exact:true}).waitFor();
   await page.waitForFunction(()=>document.querySelectorAll('#homeQuickActionTiles a').length===0);
   check(shell+' hides all selected shortcuts',await page.locator('#homeQuickActionTiles a').count()===0);
   await render(shell);check(shell+' hidden shortcut settings survive reload',await page.locator('#homeQuickActionTiles a').count()===0);
   await summary.click();await form.getByRole('button',{name:'Reset defaults',exact:true}).click();
   await page.locator('#homeQuickActionTiles [data-action-id=bank-recon]').waitFor();
   check(shell+' reset restores allowed defaults',await page.locator('#homeQuickActionTiles a').count()===6);
  }
  for(const shell of ['apps','qapps']) {
   await render(shell);
   const fields=page.locator('#homeQuickActionForm select');
   const ids=await fields.first().locator('option').evaluateAll(rows=>rows.map(x=>x.value).filter(Boolean));
   const config=JSON.parse(await page.locator('#homeDashboard').getAttribute('data-config'));
   for(let i=0;i<ids.length;i+=6) {
    const selected=ids.slice(i,i+6);while(selected.length<6)selected.push('');
    const saved=await context.request.post(base+config.actionsSaveUrl,{form:{payload:JSON.stringify(selected),moquiSessionToken:config.token}});
    const data=await saved.json();assert.equal(data.saved,true);
    for(const tile of data.tiles) {
     const route=shell==='qapps' && !tile.url.endsWith('/pos/Terminal') ? tile.url.replace('/apps/','/qapps/') : tile.url;
     const response=await context.request.get(base+route+(route.includes('?')?'&':'?')+'renderMode=qvt',{timeout:120000});
     const body=await response.text();check(shell+' destination renders: '+tile.id,response.status()<400 && !/Error rendering|Error running actions|Screen not found/.test(body));
    }
   }
   await context.request.post(base+config.actionsSaveUrl,{form:{reset:'Y',moquiSessionToken:config.token}});
  }
  await render('apps');
  await page.locator('#homeQuickActionSettings>summary').click();
  await page.locator('#homeQuickActionForm select').nth(4).selectOption('wastage');
  await page.getByRole('button',{name:'Save shortcuts',exact:true}).click();
  await page.locator('#homeQuickActionTiles [data-action-id=wastage]').waitFor();
  const stored=query("SELECT user_id, preference_key, preference_value FROM user_preference WHERE user_id IN ('QUICK_QA_USER','QUICK_QA_OTHER') AND preference_key LIKE 'HOME_ACTIONS_V1_%' ORDER BY user_id, preference_key");
  check('Independent database confirms current user and organization preference',stored.length===1 && stored[0].user_id==='QUICK_QA_USER' && stored[0].preference_key==='HOME_ACTIONS_V1_QUICK_QA_A' && JSON.parse(stored[0].preference_value)[4]==='wastage');
  const other=await browser.newContext();
  await other.request.get(base+'/apps/zenith/Dashboard',{headers:{Authorization:'Basic '+Buffer.from('shortcuts.preview.other:'+process.env.QUICK_QA_PASSWORD).toString('base64')},timeout:120000});
  const otherPage=await other.newPage();await showShortcuts(otherPage);
  await otherPage.locator('#homeQuickActionTiles [data-action-id=bank-recon]').waitFor();
  check('Second user retains independent default preferences',await otherPage.locator('#homeQuickActionTiles [data-action-id=wastage]').count()===0);
  await other.close();
  await page.locator('#homeQuickActionSettings>summary').click();
  await page.getByRole('button',{name:'Reset defaults',exact:true}).click();
  await page.locator('#homeQuickActionTiles [data-action-id=bank-recon]').waitFor();
  const residual=query("SELECT COUNT(*) AS record_count FROM user_preference WHERE user_id IN ('QUICK_QA_USER','QUICK_QA_OTHER') AND preference_key LIKE 'HOME_ACTIONS_V1_%' AND preference_value IS NOT NULL");
  check('Reset clears saved preference values',Number(residual[0].record_count)===0);
  const after=query(businessSql);assert.deepEqual(after,before);results.push('Independent invoice snapshot is unchanged');
  fs.writeFileSync(output+'/db-proof.json',JSON.stringify({stored,before,after,residual},null,2));
  check('No browser JavaScript errors' ,errors.length===0);
  fs.writeFileSync(output+'/report.json',JSON.stringify({results,errors},null,2));
  console.log('DASHBOARD_RUNTIME_CHECKS_PASSED='+results.length);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
