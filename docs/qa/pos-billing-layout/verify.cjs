// Local-only integration checks. Requires the isolated CI billing fixture, never a real tenant.
const assert=require('node:assert/strict'),fs=require('node:fs'),{execFileSync}=require('node:child_process');
const {chromium}=require('playwright');
const base=process.env.POS_LAYOUT_URL||'http://127.0.0.1:18097';
assert(['127.0.0.1','localhost'].includes(new URL(base).hostname));
assert.equal(process.env.POS_LAYOUT_FIXTURE,'1');assert(process.env.SMOKE_PASS&&process.env.POS_LAYOUT_H2_JAR);
const sql=q=>execFileSync('java',['-cp',process.env.POS_LAYOUT_H2_JAR,'org.h2.tools.Shell','-url','jdbc:h2:tcp://127.0.0.1:19124/mem:pos-layout-local','-user','sa','-password','','-sql',q],{encoding:'utf8'});
function count(where){const m=sql('SELECT COUNT(*) AS QA_COUNT FROM COMPANY_SETTINGS WHERE '+where).match(/QA_COUNT\s+(\d+)/);assert(m);return Number(m[1]);}
function completed(){const m=sql("SELECT COUNT(*) AS QA_COUNT FROM POS_TRANSACTION WHERE SESSION_ID='CITEST_A_SESS' AND STATUS_ID='PtCompleted'").match(/QA_COUNT\s+(\d+)/);assert(m);return Number(m[1]);}
const pref="ORGANIZATION_PARTY_ID='CITEST_ORG_A' AND SETTING_KEY='POS_BILLING_LAYOUT'";
const equals=value=>count(pref+" AND SETTING_VALUE='"+JSON.stringify(value).replace(/'/g,"''")+"'")===1;
async function login(ctx,user='john.doe'){
 const p=await ctx.newPage();await p.goto(base+'/Login');await p.locator('#login_form_organizationId').fill('CITEST_A');await p.locator('#login_form_username').fill(user);await p.locator('#login_form input[name=password]').fill(process.env.SMOKE_PASS);await p.getByRole('button',{name:'Sign in',exact:true}).click();await p.waitForURL('**/zenith/**');return p;
}
(async()=>{
 const browser=await chromium.launch({channel:'msedge'});const errors=[];
 try{
 const ctx=await browser.newContext({viewport:{width:1440,height:1000},serviceWorkers:'block'});
 await ctx.route('**/*',r=>['127.0.0.1','localhost'].includes(new URL(r.request().url()).hostname)?r.continue():r.abort());
 const editor=await login(ctx);editor.on('pageerror',e=>errors.push(e.message));
 await editor.goto(base+'/apps/zenith/pos/BillingLayout');await editor.locator('.pbl-row:not([hidden])').waitFor();
 assert.equal(await editor.locator('.pbl-row').count(),16);assert.equal(await editor.locator('#pbl-save').isDisabled(),true);
 const spec=await editor.locator('#pos-layout-editor').evaluate(e=>JSON.parse(e.dataset.posLayoutSpec));
 const model=require('../../../component/zenith-erp-app/screen/zenithstatic/js/pos-billing-layout.js');
 let expected=model.defaults(spec);
 const pos=await ctx.newPage();pos.on('pageerror',e=>errors.push(e.message));await pos.goto(base+'/apps/zenith/pos/Terminal?sessionId=CITEST_A_SESS');
 await pos.locator('#pos-terminal-root[data-pos-layout-bound]').waitFor();
 // Moving the native card form must keep its original form ownership and tokens.
 const original=await pos.locator('#pos-pay-card').evaluate(e=>({action:e.form.getAttribute('action'),method:e.form.elements.paymentMethod.value,token:!!e.form.elements.moquiSessionToken.value}));
 await editor.locator('#pbl-choose').selectOption('cash');await editor.locator('[data-id=cash] select[data-field=shortcut]').selectOption('F8');
 await editor.locator('#pbl-choose').selectOption('credit');await editor.locator('[data-id=credit] input[type=checkbox]').uncheck();
 await editor.locator('#pbl-choose').selectOption('redeem');await editor.locator('[data-id=redeem] input[type=checkbox]').uncheck();
 await editor.locator('#pbl-choose').selectOption('history');await editor.locator('[data-id=history] select[data-field=position]').selectOption('toolbar-end');
 await editor.locator('#pbl-choose').selectOption('card');await editor.getByRole('button',{name:'Move Card up',exact:true}).click();
 await editor.locator('#pbl-size').selectOption('compact');
 expected.buttons.find(b=>b.id==='cash').shortcut='F8';expected.buttons.find(b=>b.id==='credit').visible=false;expected.buttons.find(b=>b.id==='redeem').visible=false;
 expected.buttons.find(b=>b.id==='history').position='toolbar-end';expected.size='compact';model.move(expected,'card',-1);
 await editor.locator('#pbl-save').click();await editor.getByRole('status').filter({hasText:'Layout saved'}).waitFor();assert(equals(expected),'Saved normalized DB value');
 await pos.waitForFunction(()=>document.querySelector('#pos-pay-cash').getAttribute('aria-keyshortcuts')==='F8');
 assert.equal(await pos.locator('#pos-credit').isVisible(),false);
 assert.equal(await pos.locator('.nb-abtn--redeem').isVisible(),false);
 const card=await pos.locator('#pos-pay-card').boundingBox(),cash=await pos.locator('#pos-pay-cash').boundingBox();assert(card.x<cash.x,'Reordered payment controls');
 assert.deepEqual(await pos.locator('#pos-pay-card').evaluate(e=>({action:e.form.getAttribute('action'),method:e.form.elements.paymentMethod.value,token:!!e.form.elements.moquiSessionToken.value})),original);
 console.log('PASS manager save, DB persistence, cross-tab refresh, visibility, order and original native form');
 const repaints=await pos.evaluate(async()=>{let count=0;const r=document.getElementById('pos-terminal-root');const o=new MutationObserver(changes=>{count+=changes.length});o.observe(r,{attributes:true,attributeFilter:['data-pos-button-size']});for(let i=0;i<10;i++)document.getElementById('nb-clock').textContent='Clock '+i;await new Promise(resolve=>setTimeout(resolve,250));o.disconnect();return count;});assert.equal(repaints,0,'Clock changes do not reapply button layout');
 // Conflicts are blocked in the UI and rejected by the server, without modifying the saved value.
 await editor.locator('#pbl-choose').selectOption('card');await editor.locator('[data-id=card] select[data-field=shortcut]').selectOption('F8');
 assert(await editor.locator('#pbl-save').isDisabled());
 const bad=JSON.parse(JSON.stringify(expected));bad.buttons.find(b=>b.id==='card').shortcut='F8';
 const post=async(page,payload,extra={})=>page.evaluate(async({payload,extra})=>{const e=document.getElementById('pos-layout-editor');const r=await fetch(e.dataset.saveUrl,{method:'POST',body:new URLSearchParams({layoutJson:JSON.stringify(payload),expectedOrganizationPartyId:e.dataset.organization,moquiSessionToken:e.dataset.token,...extra}),credentials:'same-origin'});return {status:r.status,data:await r.text()};},{payload,extra});
 const rejected=await post(editor,bad);assert(JSON.parse(rejected.data).success===false);assert(equals(expected));
 const forged=await post(editor,expected,{expectedOrganizationPartyId:'CITEST_ORG_B'});assert(JSON.parse(forged.data).success===false);
 assert.equal(count("ORGANIZATION_PARTY_ID='CITEST_ORG_B' AND SETTING_KEY='POS_BILLING_LAYOUT'"),0);
 console.log('PASS duplicate shortcut validation and foreign-organization parameter rejection');
 await editor.goto(base+'/qapps/zenith/pos/BillingLayout');await editor.locator('.pbl-row:not([hidden])').waitFor();
 assert.equal(await editor.locator('[data-id=cash] select[data-field=shortcut]').inputValue(),'F8');
 for(const width of [390,768,1366]){
  await editor.setViewportSize({width,height:1000});assert(await editor.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Settings containment '+width);
 }
 await editor.setViewportSize({width:1366,height:1000});
 // Move the real control using the keyboard-compatible side panel.
 await editor.locator('#pbl-choose').selectOption('tax');await editor.locator('[data-id=tax] select[data-field=position]').selectOption('toolbar-end');
 assert.equal(await editor.locator('[data-id=tax] select[data-field=position]').inputValue(),'toolbar-end');
 await editor.locator('#pbl-reset').click();assert(equals(expected),'Reset is only a draft until saved');
 await editor.locator('#pbl-save').click();await editor.getByRole('status').filter({hasText:'Layout saved'}).waitFor();
 assert(equals(model.defaults(spec)));await pos.waitForFunction(()=>document.querySelector('#pos-pay-cash').getAttribute('aria-keyshortcuts')==='F2');
 console.log('PASS Quasar settings, responsive widths, predefined positions and explicit saved Reset');
 // Configure again, then add a real product and ensure cart rebuilds retain custom controls.
 await editor.locator('#pbl-choose').selectOption('cash');await editor.locator('[data-id=cash] select[data-field=shortcut]').selectOption('F8');await editor.locator('#pbl-save').click();await editor.getByRole('status').filter({hasText:'Layout saved'}).waitFor();
 await pos.evaluate(()=>window.posSetLayout('advanced'));await pos.locator('.pos-product-grid').getByText('CI Widget 5pct',{exact:true}).click();
 await pos.waitForFunction(()=>document.querySelector('#pos-cart-count').textContent.trim()==='1');
 await pos.waitForFunction(()=>document.querySelector('#pos-pay-cash').getAttribute('aria-keyshortcuts')==='F8');
 assert.equal(await pos.locator('#pos-pay-cash').isEnabled(),true);
 await pos.keyboard.press('F2');assert.equal(await pos.locator('.pos-cash-panel,#posCashTenderOverlay').count(),0,'Old shortcut removed');
 const completedBefore=completed();
 await pos.keyboard.press('F8');await pos.locator('.pos-cash-panel,#posCashTenderOverlay').first().waitFor();
 await pos.keyboard.press('F3');assert.equal(await pos.locator('#posPayConfirmOverlay').count(),0);assert.equal(completed(),completedBefore);
 await pos.locator('.pos-cash-input').fill('10000');await pos.locator('.pos-cash-confirm').click();
 await pos.locator('#posPaySave').waitFor();assert.equal(completed(),completedBefore+1);await pos.locator('#posPaySave').click();
 async function add(){await pos.evaluate(()=>window.posSetLayout('advanced'));await pos.locator('.pos-product-grid').getByText('CI Widget 5pct',{exact:true}).click();await pos.waitForFunction(()=>document.querySelector('#pos-cart-count').textContent.trim()==='1');}
 await add();await pos.locator('#pos-pay-card').click();await pos.locator('#posPaySave').waitFor();assert.equal(completed(),completedBefore+2);await pos.locator('#posPaySave').click();
 await add();await pos.locator('#pos-pay-upi').click();await pos.locator('#posPaySave').waitFor();assert.equal(completed(),completedBefore+3);await pos.locator('#posPaySave').click();
 await add();await pos.locator('#pos-split').click();await pos.locator('.pos-split-panel').waitFor();
 await pos.locator('.pos-split-panel [name=cashAmount]').fill('40');await pos.locator('.pos-split-panel [name=cardAmount]').fill('60');
 await pos.locator('.pos-split-confirm').click();await pos.locator('#posPaySave').waitFor();assert.equal(completed(),completedBefore+4);await pos.locator('#posPaySave').click();
 console.log('PASS cart refresh, remapped shortcut, modal key isolation and exactly one completed bill each for Cash/Card/UPI/Split');
 const cashierCtx=await browser.newContext({serviceWorkers:'block'});await cashierCtx.route('**/*',r=>['127.0.0.1','localhost'].includes(new URL(r.request().url()).hostname)?r.continue():r.abort());
 const cashier=await login(cashierCtx,'pbl.cashier');await cashier.goto(base+'/apps/zenith/pos/BillingLayout');
 await cashier.locator('#pos-layout-editor').waitFor();assert(await cashier.locator('#pbl-save').isDisabled());
 const denied=await post(cashier,model.defaults(spec));assert(denied.status===403||!JSON.parse(denied.data).success);
 assert.equal(count(pref),1);
 console.log('PASS cashier read-only UI and direct write rejection');
 assert.deepEqual(errors,[]);
 await cashierCtx.close();await ctx.close();
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
