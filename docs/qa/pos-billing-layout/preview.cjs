// Run only against the synthetic CITEST_A tenant on a loopback preview server.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const model=require('../../../component/zenith-erp-app/screen/zenithstatic/js/pos-billing-layout.js');
const base=process.env.POS_LAYOUT_URL||'http://127.0.0.1:18097';
assert(['127.0.0.1','localhost'].includes(new URL(base).hostname));
assert.equal(process.env.POS_LAYOUT_FIXTURE,'1');assert(process.env.SMOKE_PASS);
(async()=>{
 const browser=await chromium.launch({channel:'msedge'});
 const ctx=await browser.newContext({viewport:{width:1440,height:1000},serviceWorkers:'block'});
 let page,original,restore,restored=false;
 try{
  page=await ctx.newPage();const errors=[],payments=[];
  await ctx.route('**/*',route=>{
   const url=new URL(route.request().url());
   if(!['localhost','127.0.0.1'].includes(url.hostname))return route.abort();
   if(/\/Terminal\//.test(url.pathname)&&route.request().method()==='POST')payments.push(url.pathname);
   return route.continue();
  });
  await page.goto(base+'/Login');await page.locator('#login_form_organizationId').fill('CITEST_A');
  await page.locator('#login_form_username').fill('john.doe');await page.locator('#login_form input[name=password]').fill(process.env.SMOKE_PASS);
  await page.getByRole('button',{name:'Sign in',exact:true}).click();await page.waitForURL('**/zenith/**');
  page.on('pageerror',e=>errors.push(e.message));
  const open=async(surface)=>{await page.goto(base+'/'+surface+'/zenith/pos/BillingLayout');await page.locator('.pbl-row:not([hidden])').waitFor();};
  await open('apps');const initial=await page.locator('#pos-layout-editor').evaluate(e=>({spec:JSON.parse(e.dataset.posLayoutSpec),config:JSON.parse(e.dataset.posLayoutConfig)}));original=model.normalize(initial.spec,initial.config);
  restore=async()=>page.evaluate(async(config)=>{const e=document.getElementById('pos-layout-editor');const r=await fetch(e.dataset.saveUrl,{method:'POST',credentials:'same-origin',body:new URLSearchParams({layoutJson:JSON.stringify(config),expectedOrganizationPartyId:e.dataset.organization,moquiSessionToken:e.dataset.token})});if(!r.ok||!(await r.json()).success)throw Error('Could not restore demo layout');},original);
  for(const surface of ['apps','qapps']){
   await open(surface);
   const targetPosition=original.buttons.find(b=>b.id==='tax').position==='toolbar-end'?'toolbar-start':'toolbar-end';
   for(const id of initial.spec.buttons.map(b=>b.id)){
    const button=page.locator('.pbl-preview-button[data-id='+id+']');if(await button.count()){await button.click();assert.equal(await page.locator('#pbl-choose').inputValue(),id);}
   }
   await page.locator('#pbl-choose').selectOption('cash');
   assert.equal(await page.locator('.pbl-row:visible').count(),1);
   assert.equal(await page.locator('.pbl-row:visible').getAttribute('data-id'),'cash');
   assert(await page.locator('.pbl-sample-table').isVisible());
   await page.getByRole('button',{name:'Grid view',exact:true}).click();assert(await page.locator('.pbl-sample-products').isVisible());
   await page.getByRole('button',{name:'Customize Card',exact:true}).click();
   assert.equal(await page.locator('#pbl-choose').inputValue(),'card');
   await page.getByRole('button',{name:'Move Card up',exact:true}).click();
   let ids=await page.locator('[data-position=payments-start] .pbl-preview-button').evaluateAll(nodes=>nodes.map(n=>n.dataset.id));
   assert(ids.indexOf('card')<ids.indexOf('cash'));
   await page.locator('#pbl-undo').click();assert(await page.locator('#pbl-save').isDisabled());
   await page.locator('[data-id=card] input[type=checkbox]').uncheck();
   assert.equal(await page.getByRole('button',{name:'Customize Card',exact:true}).count(),0);
   assert.match(await page.locator('#pbl-hidden-help').textContent(),/hidden/);
   await page.locator('#pbl-choose').selectOption('card');await page.locator('[data-id=card] input[type=checkbox]').check();
   assert(await page.getByRole('button',{name:'Customize Card',exact:true}).isVisible());
   await page.locator('[data-id=card] select[data-field=shortcut]').selectOption('F2');assert(await page.locator('#pbl-save').isDisabled());
   assert.match(await page.locator('#pbl-state').textContent(),/more than once/);await page.locator('#pbl-undo').click();
   await page.getByRole('button',{name:'Customize Tax',exact:true}).focus();await page.keyboard.press('Enter');assert.equal(await page.locator('#pbl-choose').inputValue(),'tax');
   await page.locator('[data-id=tax] select[data-field=position]').selectOption(targetPosition);
   assert.equal(await page.locator('[data-position='+targetPosition+'] [data-id=tax]').count(),1);
   assert.equal(await page.locator('#pbl-save').isDisabled(),false,await page.locator('#pbl-state').textContent());
   await page.locator('#pbl-save').click();await page.getByRole('status').filter({hasText:'Layout saved'}).waitFor();
   await open(surface);assert.equal(await page.locator('[data-position='+targetPosition+'] [data-id=tax]').count(),1);
   await restore();
   console.log('PASS '+surface+': click/keyboard selection, List/Grid, move, hide/show, undo, conflicts, save and reload');
  }
  await open('qapps');
  const dropPosition=original.buttons.find(b=>b.id==='tax').position==='toolbar-end'?'toolbar-start':'toolbar-end';
  await page.getByRole('button',{name:'Customize Tax',exact:true}).dragTo(page.locator('[data-position='+dropPosition+']'));
  assert.equal(await page.locator('#pbl-choose').inputValue(),'tax');
  assert.equal(await page.locator('[data-id=tax] select[data-field=position]').inputValue(),dropPosition);
  await page.locator('#pbl-undo').click();
  await page.evaluate(()=>{const source=document.querySelector('.pbl-preview-button[data-id=cash]'),target=document.querySelector('[data-position=toolbar-end]'),dataTransfer=new DataTransfer();source.dispatchEvent(new DragEvent('dragstart',{bubbles:true,dataTransfer}));target.dispatchEvent(new DragEvent('drop',{bubbles:true,dataTransfer}));source.dispatchEvent(new DragEvent('dragend',{bubbles:true,dataTransfer}));});
  assert.match(await page.locator('.pbl-notice').textContent(),/Keep toolbar/);assert(await page.locator('#pbl-save').isDisabled());
  for(const width of [390,768,1366]){
   await page.setViewportSize({width,height:1000});
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'No overflow at '+width);
   for(const view of ['List view','Grid view']){await page.getByRole('button',{name:view,exact:true}).click();assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));}
   assert(await page.locator('#pbl-save').evaluate(button=>{const r=button.getBoundingClientRect();return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===button;}),'Save is unobstructed at '+width);
  }
  await page.setViewportSize({width:1600,height:1100});await open('qapps');
  await page.evaluate(()=>{window.scrollTo(0,0);for(let e=document.getElementById('pos-layout-editor');e;e=e.parentElement)e.scrollTop=0;});
  const visibleControls=await page.locator('#pbl-save').boundingBox(),copilot=await page.locator('#ai-copilot-container').boundingBox();
  if(copilot&&visibleControls)assert(copilot.y+copilot.height<=visibleControls.y||copilot.x>=visibleControls.x+visibleControls.width,'Copilot stays clear of Save');
  if(process.env.POS_LAYOUT_SCREENSHOT)await page.screenshot({path:process.env.POS_LAYOUT_SCREENSHOT,fullPage:true});
  assert.deepEqual(payments,[],'Preview does not submit billing actions');assert.deepEqual(errors,[]);
  await restore();restored=true;
  console.log('PASS drag safety, responsive preview, no payment requests, no browser errors; original demo configuration restored');
 }finally{
  try{if(restore&&!restored&&page&&!page.isClosed())await restore();}catch(error){console.error('Demo restore failed:',error.message);}finally{await browser.close();}
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
