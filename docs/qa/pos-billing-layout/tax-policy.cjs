// Financial checks require the explicitly isolated Docker QA database, never the preview/live DB.
const assert=require('node:assert/strict'),{execFileSync}=require('node:child_process'),{chromium}=require('playwright');
const model=require('../../../component/zenith-erp-app/screen/zenithstatic/js/pos-billing-layout.js');
const base=process.env.POS_LAYOUT_URL||'http://localhost:8080';
assert(['localhost','127.0.0.1'].includes(new URL(base).hostname));assert.equal(process.env.POS_LAYOUT_TAX_DB,'zenith_pos_tax_qa');assert(process.env.SMOKE_PASS);
const sql=q=>execFileSync('docker',['exec','zenith-erp-local-db-1','psql','-U','moqui','-d','zenith_pos_tax_qa','-t','-A','-v','ON_ERROR_STOP=1','-c',q],{encoding:'utf8'}).trim();
assert.equal(sql('SELECT current_database()'),'zenith_pos_tax_qa');
const row=id=>JSON.parse(sql("SELECT row_to_json(t) FROM pos_transaction t WHERE transaction_id='"+id+"'"));
const active=()=>sql("SELECT transaction_id FROM pos_transaction WHERE session_id='CITEST_A_SESS' AND status_id='PtCreated' ORDER BY entry_date DESC LIMIT 1");
(async()=>{
 const browser=await chromium.launch({channel:'msedge'}),ctx=await browser.newContext({viewport:{width:1600,height:1000},serviceWorkers:'block'});
 try{
  await ctx.route('**/*',route=>['127.0.0.1','localhost'].includes(new URL(route.request().url()).hostname)?route.continue():route.abort());
  const editor=await ctx.newPage();editor.setDefaultTimeout(15000);
  await editor.goto(base+'/Login');await editor.locator('#login_form_organizationId').fill('CITEST_A');await editor.locator('#login_form_username').fill('john.doe');await editor.locator('#login_form input[name=password]').fill(process.env.SMOKE_PASS);await editor.getByRole('button',{name:'Sign in',exact:true}).click();await editor.waitForURL('**/zenith/**');
  const probe=await ctx.request.get(base+'/apps/zenith/pos/Terminal?sessionId=CITEST_A_SESS&newCart=Y');assert((await probe.text()).includes('PBL_TAX_QA_ONLY'),'HTTP server must use the isolated QA database');
  await editor.goto(base+'/apps/zenith/pos/BillingLayout');await editor.locator('#pbl-choose').selectOption('tax');assert(await editor.locator('#pbl-hidden-tax').isVisible());
  async function save(mode,hidden=true){
   await editor.locator('#pbl-choose').selectOption('tax');await editor.locator('#pbl-hidden-tax').selectOption(mode);await editor.locator('[data-id=tax] input[type=checkbox]').setChecked(!hidden);
   if(await editor.locator('#pbl-save').isEnabled()){await editor.locator('#pbl-save').click();await editor.getByRole('status').filter({hasText:'Layout saved'}).waitFor();}
  }
  const pos=await ctx.newPage();pos.setDefaultTimeout(15000);
  const billIds=[];
  async function fresh(mode){await pos.goto(base+'/apps/zenith/pos/Terminal?sessionId=CITEST_A_SESS&newCart=Y&taxOn='+(mode==='Y'?'N':'Y'));await pos.locator('#pos-terminal-root[data-pos-layout-bound]').waitFor();await pos.waitForFunction(m=>document.querySelector('#pos-terminal-root').dataset.posHiddenTax===m,mode);assert.equal(await pos.locator('.nb-tax').isVisible(),false);}
  async function add(view='advanced'){const before=new Set(sql("SELECT transaction_id FROM pos_transaction WHERE session_id='CITEST_A_SESS'").split('\n'));await pos.evaluate(v=>window.posSetLayout(v),view);if(view==='advanced')await pos.locator('.pos-product-grid').getByText('CI Widget 5pct',{exact:true}).click();else await pos.evaluate(()=>window.posSetLayout('advanced')).then(()=>pos.locator('.pos-product-grid').getByText('CI Widget 5pct',{exact:true}).click()).then(()=>pos.evaluate(()=>window.posSetLayout('normal')));await pos.waitForFunction(()=>document.querySelector('#pos-cart-count').textContent.trim()==='1');for(let i=0;i<100;i++){const id=active();if(id&&!before.has(id))return id;await pos.waitForTimeout(100);}throw Error('No new committed QA cart');}
  async function waitTax(id,tax){await pos.waitForFunction(t=>Number(document.querySelector('#pos-terminal-root').dataset.posHiddenTax==='Y')===(t>0?1:0),tax);for(let i=0;i<50;i++){if(Number(row(id).total_tax_amount)===tax)return;await pos.waitForTimeout(100);}assert.equal(Number(row(id).total_tax_amount),tax);}
  for(const [method,mode,view] of [['Cash','Y','advanced'],['Card','N','normal'],['UPI','Y','normal'],['Split','N','advanced']]){
   await save(mode);await fresh(mode);const id=await add(view);billIds.push(id);const tax=mode==='Y'?5:0,amount=100+tax;
   assert.equal(Number(row(id).total_tax_amount),tax);assert.equal(Number(row(id).payable_amount),amount);
   // Contrary stale/tampered requests cannot override a hidden-button policy.
   const forced=await pos.evaluate(async({mode,id})=>{const p=new URLSearchParams({sessionId:'CITEST_A_SESS',moquiSessionToken:document.querySelector('input[name=moquiSessionToken]').value});p.set('action','toggleTax');p.set('transactionId',id);p.set('taxOn',mode==='Y'?'N':'Y');return fetch('Terminal/ajaxCart',{method:'POST',body:p,credentials:'same-origin'}).then(r=>r.json());},{mode,id});
   assert.equal(forced.success,true);assert.equal(forced.taxOn,mode);assert.equal(Number(row(id).total_tax_amount),tax);
   // The intentional direct request updates the cart revision; bring the real UI back in sync.
   await pos.evaluate(()=>window._posRefreshCart());
   if(method==='Cash'){
    // A policy change updates the already-open unissued bill through the normal tax queue.
    await save('N');await waitTax(id,0);assert.equal(Number(row(id).payable_amount),100);await save('Y');await waitTax(id,5);
    await pos.locator('#pos-pay-cash').click();await pos.locator('.pos-cash-input').fill('105');await pos.locator('.pos-cash-confirm').click();
   }else if(method==='Split'){
    await pos.locator('#pos-split').click();await pos.locator('.pos-split-panel [name=cashAmount]').fill('40');await pos.locator('.pos-split-panel [name=cardAmount]').fill('60');await pos.locator('.pos-split-confirm').click();
   }else await pos.locator(method==='Card'?'#pos-pay-card':'#pos-pay-upi').click();
   await pos.locator('#posPaySave,#posPayConfOk').first().waitFor();if(await pos.locator('#posPayConfOk').isVisible())await pos.locator('#posPayConfOk').click();
   await pos.locator('#posPaySave').waitFor();const stored=row(id);assert.equal(stored.status_id,'PtCompleted');assert.equal(Number(stored.total_tax_amount),tax);assert.equal(Number(stored.payable_amount),amount);assert.equal(Number(stored.paid_amount),amount);await pos.locator('#posPaySave').click();
   console.log('PASS hidden Tax '+mode+' '+method+': database tax '+tax+', payable/paid '+amount);
  }
  assert.equal(Number(row(billIds[0]).total_tax_amount),5,'Later policy changes never change issued bills');
  // With the button visible, the configured hidden mode must not interfere with manual operation.
  await save('Y',false);await pos.goto(base+'/apps/zenith/pos/Terminal?sessionId=CITEST_A_SESS&newCart=Y&taxOn=N');await pos.locator('#pos-terminal-root[data-pos-layout-bound]').waitFor();assert(await pos.locator('.nb-tax').isVisible());
  await add();const manualId=active();assert.equal(Number(row(manualId).total_tax_amount),0);await pos.locator('.nb-tax button').click();for(let i=0;i<50&&Number(row(manualId).total_tax_amount)!==5;i++)await pos.waitForTimeout(100);assert.equal(Number(row(manualId).total_tax_amount),5);
  console.log('PASS visible manual toggle and immutable previously issued bill');
  const spec=await editor.locator('#pos-layout-editor').evaluate(e=>JSON.parse(e.dataset.posLayoutSpec));const bad=model.defaults(spec);bad.hiddenTaxMode='AUTO';
  const rejected=await editor.evaluate(async(config)=>{const e=document.getElementById('pos-layout-editor');return fetch(e.dataset.saveUrl,{method:'POST',credentials:'same-origin',body:new URLSearchParams({layoutJson:JSON.stringify(config),expectedOrganizationPartyId:e.dataset.organization,moquiSessionToken:e.dataset.token})}).then(r=>r.json());},bad);assert.equal(rejected.success,false);
  console.log('PASS server rejection of invalid hidden-tax mode');
  // Offline calculations use the last selected policy, without changing queued/issued snapshots.
  await save('Y');await fresh('Y');await pos.evaluate(()=>window.posSetLayout('advanced'));await pos.evaluate(()=>window._posOffline.cacheCatalog());await ctx.setOffline(true);await pos.locator('.pos-product-grid').getByText('CI Widget 5pct',{exact:true}).click();await pos.waitForFunction(()=>document.querySelector('#pos-cart-count').textContent.trim()==='1');
  const text=await pos.locator('.pos-sum-total').textContent();assert.match(text,/105/);await ctx.setOffline(false);
  console.log('PASS offline hidden Tax On calculation from cached product rates');
  await save('N');await pos.waitForFunction(()=>document.querySelector('.pos-sum-total')?.textContent.includes('100.00'));await ctx.setOffline(true);assert.match(await pos.locator('.pos-sum-total').textContent(),/100/);await ctx.setOffline(false);
  console.log('PASS offline hidden Tax Off calculation after a saved policy change');
 }catch(error){const p=ctx.pages().at(-1);if(p){await p.screenshot({path:'tmp/zenith-docker/tax-policy-failure.png'});}throw error;}finally{await ctx.setOffline(false).catch(()=>{});await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1});
