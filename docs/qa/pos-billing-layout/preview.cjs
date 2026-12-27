// Only run against the disposable CITEST_A tenant on a loopback preview server.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const model=require('../../../component/zenith-erp-app/screen/zenithstatic/js/pos-billing-layout.js');
const base=process.env.POS_LAYOUT_URL||'http://127.0.0.1:18097';
assert(['127.0.0.1','localhost'].includes(new URL(base).hostname));
assert.equal(process.env.POS_LAYOUT_FIXTURE,'1');assert(process.env.SMOKE_PASS);
(async()=>{
 const browser=await chromium.launch({channel:'msedge'}),ctx=await browser.newContext({viewport:{width:1920,height:1080},serviceWorkers:'block'});
 await ctx.addInitScript(()=>{if(location.pathname.endsWith('/BillingLayout'))window.PosBillingLayout={version:5,bootEditor(){throw Error('Outdated editor executed');}};});
 let page,original,restore,restored=false;
 try{
  page=await ctx.newPage();page.setDefaultTimeout(10000);const errors=[],previewPosts=[],previewScripts=[];
  await ctx.route('**/*',route=>['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname)?route.continue():route.abort());
  ctx.on('request',request=>{try{if(request.frame().parentFrame()){if(request.method()==='POST')previewPosts.push(request.url());if(request.resourceType()==='script')previewScripts.push(request.url());}}catch(_){}});
  await page.goto(base+'/Login');await page.locator('#login_form_organizationId').fill('CITEST_A');await page.locator('#login_form_username').fill('john.doe');await page.locator('#login_form input[name=password]').fill(process.env.SMOKE_PASS);
  await page.getByRole('button',{name:'Sign in',exact:true}).click();await page.waitForURL('**/zenith/**');page.on('pageerror',e=>errors.push(e.message));
  const frame=()=>page.frameLocator('.pbl-terminal-frame');
  const open=async(surface)=>{await page.goto(base+'/'+surface+'/zenith/pos/BillingLayout');await frame().locator('.pbl-preview-button[data-id=cash]').waitFor();};
  await open('apps');const initial=await page.locator('#pos-layout-editor').evaluate(e=>({spec:JSON.parse(e.dataset.posLayoutSpec),config:JSON.parse(e.dataset.posLayoutConfig)}));original=model.normalize(initial.spec,initial.config);
  const previewCounter=page.locator('#pbl-preview-session');
  const liveCounter=await previewCounter.inputValue();
  await previewCounter.selectOption('');
  await frame().locator('[data-layout-sample=true] [data-id=cash]').waitFor();
  assert.equal(await frame().locator('[data-layout-sample=true] script, [data-layout-sample=true] form[action]').count(),0);
  await previewCounter.selectOption(liveCounter);
  await frame().locator('#pos-terminal-root:not([data-layout-sample]) [data-id=cash]').waitFor();
  restore=()=>page.evaluate(async(config)=>{const e=document.getElementById('pos-layout-editor');const r=await fetch(e.dataset.saveUrl,{method:'POST',credentials:'same-origin',body:new URLSearchParams({layoutJson:JSON.stringify(config),expectedOrganizationPartyId:e.dataset.organization,moquiSessionToken:e.dataset.token})});if(!r.ok||!(await r.json()).success)throw Error('Could not restore demo layout');},original);
  const choose=async(id)=>page.locator('#pbl-choose').selectOption(id);
  for(const surface of ['apps','qapps']){
   await open(surface);assert.equal(await page.locator('.pbl-row:visible').count(),1);
   await choose('tax');assert(await page.locator('#pbl-hidden-tax').isVisible());await page.locator('#pbl-hidden-tax').selectOption(original.hiddenTaxMode==='Y'?'N':'Y');await page.locator('#pbl-undo').click();await choose('cash');assert.equal(await page.locator('#pbl-hidden-tax').isVisible(),false);
   assert.equal(await frame().locator('.pbl-preview-button').count(),16);
   assert.equal(await frame().locator('script,[onclick],form[action],input[type=hidden]').count(),0);
   assert.equal(await page.locator('iframe').getAttribute('sandbox'),'allow-same-origin');
   assert.equal(await frame().locator('body').evaluate(e=>typeof e.ownerDocument.defaultView.posSetLayout),'undefined');
   assert(await frame().locator('link[href*="pos-checkout.css"]').count());
   for(const id of initial.spec.buttons.map(b=>b.id)){const button=frame().locator('.pbl-preview-button[data-id='+id+']');if(await button.isVisible()){await button.click();assert.equal(await page.locator('#pbl-choose').inputValue(),id);}}
   await page.getByRole('button',{name:'Grid view',exact:true}).click();assert(await frame().locator('body.pos-mode-advanced').count());assert(await frame().locator('.pos-product-grid').isVisible());
   const product=frame().locator('.pos-product-grid button').first();if(await product.count())await product.click();
   await page.getByRole('button',{name:'List view',exact:true}).click();assert(await frame().locator('body.pos-mode-normal').count());assert.equal(await frame().locator('.pos-product-grid').isVisible(),false);
   await frame().locator('[data-id=card].pbl-preview-button').click();await page.getByRole('button',{name:'Move Card up',exact:true}).click();
   let ids=await frame().locator('.pos-reference-payments [data-pos-custom-action]').evaluateAll(nodes=>nodes.map(n=>n.dataset.posCustomAction));assert(ids.indexOf('card')<ids.indexOf('cash'));
   await page.locator('#pbl-undo').click();assert(await page.locator('#pbl-save').isDisabled());
   await page.locator('[data-id=card] input[type=checkbox]').uncheck();assert.equal(await frame().locator('[data-id=card].pbl-preview-button').isVisible(),false);
   await page.getByRole('button',{name:'Grid view',exact:true}).click();assert.equal(await frame().locator('[data-id=card].pbl-preview-button').isVisible(),false);
   await choose('card');await page.locator('[data-id=card] input[type=checkbox]').check();assert(await frame().locator('[data-id=card].pbl-preview-button').isVisible());
   await page.locator('[data-id=card] select[data-field=shortcut]').selectOption('F2');assert(await page.locator('#pbl-save').isDisabled());assert.match(await page.locator('#pbl-state').textContent(),/more than once/);await page.locator('#pbl-undo').click();
   await page.locator('#pbl-size').selectOption('compact');assert.equal(await frame().locator('#pos-terminal-root').getAttribute('data-pos-button-size'),'compact');await page.locator('#pbl-undo').click();
   await page.locator('#pbl-hints').uncheck();assert.equal(await frame().locator('[data-id=card] kbd').isVisible(),false);await page.locator('#pbl-undo').click();
   await frame().locator('[data-id=tax].pbl-preview-button').focus();await page.keyboard.press('Enter');assert.equal(await page.locator('#pbl-choose').inputValue(),'tax');
   const targetPosition=original.buttons.find(b=>b.id==='tax').position==='toolbar-end'?'toolbar-start':'toolbar-end';
   await page.locator('[data-id=tax] select[data-field=position]').selectOption(targetPosition);
   await page.locator('#pbl-save').click();await page.getByRole('status').filter({hasText:'Layout saved'}).waitFor();
   await open(surface);await choose('tax');assert.equal(await page.locator('[data-id=tax] select[data-field=position]').inputValue(),targetPosition);
   await restore();
   console.log('PASS '+surface+': actual terminal CSS/markup, inert controls, List/Grid, selection, move, hide/show, undo, size, hints, keyboard, conflict and persistence');
  }
  await open('qapps');
  await choose('tax');
  assert.deepEqual(await page.locator('[data-id=tax] select[data-field=position] option').evaluateAll(nodes=>nodes.map(n=>n.value)),['toolbar-start','toolbar-end']);
  await choose('cash');
  assert.deepEqual(await page.locator('[data-id=cash] select[data-field=position] option').evaluateAll(nodes=>nodes.map(n=>n.value)),['payments-start','payments-end']);
  console.log('CHECK responsive side panel');
  for(const width of [390,768,1366,1920]){
   await page.setViewportSize({width,height:1080});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'No overflow at '+width);
   for(const view of ['List view','Grid view'])await page.getByRole('button',{name:view,exact:true}).click();
   assert(await page.locator('#pbl-save').evaluate(button=>{const r=button.getBoundingClientRect();return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===button;}),'Save unobstructed at '+width);
  }
  for(const viewport of [{width:1536,height:729},{width:1366,height:650}]){
   await page.setViewportSize(viewport);
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   const canvas=await page.locator('#pbl-preview').boundingBox();
   for(const view of ['List view','Grid view']){
    await page.getByRole('button',{name:view,exact:true}).click();
    for(const id of ['cash','card','credit','upi','split','hold']){
     const button=frame().locator('.pbl-preview-button[data-id='+id+']');if(!await button.isVisible())continue;
     const r=await button.boundingBox();assert(r.x>=canvas.x-1&&r.y>=canvas.y-1&&r.x+r.width<=canvas.x+canvas.width+1&&r.y+r.height<=canvas.y+canvas.height+1,view+' '+id+' stays in canvas at '+viewport.width+'x'+viewport.height);
    }
   }
   assert(await page.locator('.pbl-controls').evaluate(e=>e.scrollHeight<=e.clientHeight+1),'Inspector fits at laptop height');
   if(process.env.POS_LAYOUT_SCREENSHOT&&viewport.width===1536)await page.screenshot({path:process.env.POS_LAYOUT_SCREENSHOT.replace('.png','-laptop.png'),fullPage:true});
  }
  console.log('CHECK screenshots and live terminal');
  await page.setViewportSize({width:1920,height:1080});await open('qapps');
  if(process.env.POS_LAYOUT_SCREENSHOT){await choose('tax');await page.screenshot({path:process.env.POS_LAYOUT_SCREENSHOT.replace('.png','-tax.png'),fullPage:true});await choose('cash');await page.screenshot({path:process.env.POS_LAYOUT_SCREENSHOT,fullPage:true});await page.getByRole('button',{name:'Grid view',exact:true}).click();await page.screenshot({path:process.env.POS_LAYOUT_SCREENSHOT.replace('.png','-grid.png'),fullPage:true});}
  // A lost preview request can be retried without losing an unsaved side-panel edit.
  const previewPattern='**/apps/zenith/pos/Terminal?*';await page.route(previewPattern,route=>route.abort());
  await page.goto(base+'/qapps/zenith/pos/BillingLayout');await page.getByRole('button',{name:'Try again',exact:true}).waitFor();
  await choose('tax');const retryPosition=original.buttons.find(b=>b.id==='tax').position==='toolbar-start'?'toolbar-end':'toolbar-start';
  await page.locator('[data-id=tax] select[data-field=position]').selectOption(retryPosition);
  await page.unroute(previewPattern);await page.getByRole('button',{name:'Try again',exact:true}).click();await frame().locator('.pbl-preview-button[data-id=cash]').waitFor();
  assert.equal(await page.locator('[data-id=tax] select[data-field=position]').inputValue(),retryPosition);assert.equal(await page.locator('#pbl-save').isDisabled(),false);await page.locator('#pbl-undo').click();
  // Restored layout is also applied by the real (executable) terminal without changing native forms.
  const terminal=await ctx.newPage();const nativeUrl=new URL(await page.locator('#pos-layout-editor').getAttribute('data-preview-url'),base);nativeUrl.pathname=nativeUrl.pathname.replace('/qapps/','/apps/');await terminal.goto(nativeUrl.href);await terminal.locator('#pos-terminal-root[data-pos-layout-bound]').waitFor();
  const native=await terminal.locator('#pos-pay-card').evaluate(e=>({action:e.form.action,method:e.form.elements.paymentMethod.value,token:!!e.form.elements.moquiSessionToken.value}));
  assert.equal(native.method,'Card');assert(native.token);assert(native.action.includes('/Terminal/payAndComplete'));
  assert.equal(await terminal.locator('#pos-pay-card').isDisabled(),true,'Empty live bill remains unpayable');await terminal.close();
  assert.deepEqual(previewPosts,[]);assert.deepEqual(previewScripts,[]);assert.deepEqual(errors,[]);
  await restore();restored=true;
  console.log('PASS valid-position controls, responsive side panel, real terminal form ownership, zero preview billing requests/scripts; starting demo configuration restored');
 }finally{try{if(restore&&!restored&&page&&!page.isClosed())await restore();}finally{await browser.close();}}
})().catch(error=>{console.error(error);process.exitCode=1;});
