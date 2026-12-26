// Editor refresh regression: synthetic local demo only, no products or bill writes.
const assert=require('node:assert/strict'),{execFileSync}=require('node:child_process'),{chromium}=require('playwright');
const model=require('../../../component/zenith-erp-app/screen/zenithstatic/js/pos-billing-layout.js');
const base=process.env.POS_LAYOUT_URL||'http://localhost:8080';
assert(['localhost','127.0.0.1'].includes(new URL(base).hostname));assert.equal(process.env.POS_LAYOUT_FIXTURE,'1');assert.equal(process.env.POS_LAYOUT_DB,'moqui');assert(process.env.SMOKE_PASS);
const sql=q=>execFileSync('docker',['exec','zenith-erp-local-db-1','psql','-U','moqui','-d','moqui','-t','-A','-v','ON_ERROR_STOP=1','-c',q],{encoding:'utf8'}).trim();
assert.equal(sql('SELECT current_database()'),'moqui');
const setting=()=>JSON.parse(sql("SELECT setting_value FROM company_settings WHERE organization_party_id='CITEST_ORG_A' AND setting_key='POS_BILLING_LAYOUT'"));
const billingCounts=()=>sql('SELECT (SELECT count(*) FROM pos_transaction),(SELECT count(*) FROM pos_payment)');
(async()=>{
 const browser=await chromium.launch({channel:'msedge'}),ctx=await browser.newContext({viewport:{width:1536,height:800},serviceWorkers:'block'});
 let original,restoreInfo;const errors=[],counts=billingCounts();
 try{
  await ctx.route('**/*',r=>['localhost','127.0.0.1'].includes(new URL(r.request().url()).hostname)?r.continue():r.abort());
  const page=await ctx.newPage();page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/Login');await page.locator('#login_form_organizationId').fill('CITEST_A');await page.locator('#login_form_username').fill('john.doe');await page.locator('#login_form input[name=password]').fill(process.env.SMOKE_PASS);await page.getByRole('button',{name:'Sign in',exact:true}).click();await page.waitForURL('**/zenith/**');
  const ready=async()=>{await page.locator('#pbl-choose option[value=tax]').waitFor({state:'attached'});await page.frameLocator('iframe').locator('.pbl-preview-button[data-id=cash]').waitFor();};
  const choose=()=>page.locator('#pbl-choose').selectOption('tax');
  const save=async()=>{if(await page.locator('#pbl-save').isEnabled()){await page.locator('#pbl-save').click();await page.locator('#pbl-state').filter({hasText:/^Saved$/}).waitFor();}};
  const check=async(mode,view,saved)=>{
   assert.equal(await page.locator('#pbl-choose').inputValue(),'tax','Tax panel remains selected');assert.equal(await page.locator('#pbl-hidden-tax').inputValue(),mode);assert(await page.locator('#pbl-hidden-tax').isVisible());assert.equal(await page.locator('[data-preview-view='+view+']').getAttribute('aria-pressed'),'true');assert.equal(await page.locator('#pbl-state').textContent(),saved?'Saved':'Unsaved');assert.equal(await page.locator('[data-id=tax] input[type=checkbox]').isChecked(),false);assert.equal(await page.frameLocator('iframe').locator('.nb-tax').isVisible(),false);
  };
  for(const shell of ['apps','qapps']){
   await page.goto(base+'/'+shell+'/zenith/pos/BillingLayout');await ready();
   if(!original){const data=await page.locator('#pos-layout-editor').evaluate(e=>({spec:JSON.parse(e.dataset.posLayoutSpec),config:JSON.parse(e.dataset.posLayoutConfig),url:e.dataset.saveUrl,org:e.dataset.organization,token:e.dataset.token}));assert.equal(data.org,'CITEST_ORG_A');original=model.normalize(data.spec,data.config);restoreInfo=data;}
   for(const mode of ['Y','N']){
    await choose();await page.locator('#pbl-hidden-tax').selectOption(mode);await page.locator('[data-id=tax] input[type=checkbox]').uncheck();await save();assert.equal(setting().hiddenTaxMode,mode);
    for(const view of ['grid','list']){
     await page.locator('[data-preview-view='+view+']').click();await check(mode,view,true);await page.reload();await ready();await check(mode,view,true);assert.equal(setting().hiddenTaxMode,mode);
    }
    // Refresh must preserve an unsaved selection without quietly changing the live policy.
    const unsaved=mode==='Y'?'N':'Y';await page.locator('#pbl-hidden-tax').selectOption(unsaved);
    for(const view of ['grid','list']){await page.locator('[data-preview-view='+view+']').click();await page.reload();await ready();await check(unsaved,view,false);assert.equal(setting().hiddenTaxMode,mode);}
    await page.locator('#pbl-undo').click();await check(mode,'list',true);
    const terminalUrl=await page.locator('#pos-layout-editor').getAttribute('data-preview-url');assert(terminalUrl,'An authorized open demo POS session is required');
    const pos=await ctx.newPage();await pos.goto(new URL(terminalUrl,base).href);await pos.locator('#pos-terminal-root[data-pos-layout-bound]').waitFor();
    for(const view of ['normal','advanced']){await pos.evaluate(v=>window.posSetLayout(v),view);await pos.reload();await pos.locator('#pos-terminal-root[data-pos-layout-bound]').waitFor();assert.equal(await pos.locator('#pos-terminal-root').getAttribute('data-pos-hidden-tax'),mode);assert.equal(await pos.evaluate(()=>window._posCurrentTax()),mode);assert.equal(await pos.locator('.nb-tax').isVisible(),false);}await pos.close();
    console.log('PASS '+shell+' Tax '+(mode==='Y'?'On':'Off')+': saved and unsaved refresh, List/Grid, DB preference, live terminal mode and Undo');
   }
   // A stale draft must never overwrite another editor's newer saved preference.
   await page.locator('#pbl-hidden-tax').selectOption('Y');const updated=setting();updated.size=updated.size==='compact'?'comfortable':'compact';
   const result=await ctx.request.post(new URL(restoreInfo.url,base).href,{form:{layoutJson:JSON.stringify(updated),expectedOrganizationPartyId:restoreInfo.org,moquiSessionToken:restoreInfo.token}});assert.equal((await result.json()).success,true);
   await page.reload();await ready();await check('N','list',true);assert.equal(await page.locator('#pbl-size').inputValue(),updated.size);
   console.log('PASS '+shell+': newer server settings supersede stale unsaved draft');
  }
  // Saving and loading must continue when storage access fails for editor preferences.
  await page.addInitScript(()=>{for(const method of ['getItem','setItem']){const original=Storage.prototype[method];Storage.prototype[method]=function(key,...args){if(String(key).startsWith('pos-layout-editor:'))throw Error('Editor storage unavailable');return original.call(this,key,...args);};}});
  await page.reload();await ready();await choose();assert.equal(await page.locator('#pbl-hidden-tax').inputValue(),'N');await page.locator('#pbl-hidden-tax').selectOption('Y');await save();await page.reload();await ready();await choose();assert.equal(await page.locator('#pbl-hidden-tax').inputValue(),'Y');assert.equal(setting().hiddenTaxMode,'Y');
  console.log('PASS storage unavailable: saved preference loads and saves normally');assert.deepEqual(errors,[]);
 }finally{
  if(original&&restoreInfo){const result=await ctx.request.post(new URL(restoreInfo.url,base).href,{form:{layoutJson:JSON.stringify(original),expectedOrganizationPartyId:restoreInfo.org,moquiSessionToken:restoreInfo.token}});assert.equal((await result.json()).success,true);assert.deepEqual(setting(),original);}
  await browser.close();assert.equal(billingCounts(),counts,'Editor checks must not create or modify bills/payments');
 }
 console.log('PASS original demo preference restored; billing/payment counts unchanged');
})().catch(e=>{console.error(e);process.exitCode=1});
