// Barcode scans, shortcuts and a refused Tax switch on the billing terminal, before and after a layout is saved.
// Disposable loopback stack on port 8080 only (docs/infra/ci). Saves a layout for CITEST_ORG_A; completes no bill.
// Usage: POS_LAYOUT_FIXTURE=1 NODE_PATH=<node_modules with puppeteer> node shortcuts.cjs
const assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
const puppeteer=require('puppeteer');
const layout=require('../../../component/zenith-erp-app/screen/zenithstatic/js/pos-billing-layout.js');
const spec=require('../../../component/zenith-erp-app/screen/zenithstatic/js/pos-billing-layout.json');
const base='http://127.0.0.1:8080',code='T8F0C1M7TFC',wait=ms=>new Promise(r=>setTimeout(r,ms));
assert.equal(process.env.POS_LAYOUT_FIXTURE,'1');
(async()=>{
 const {establishSession}=await import(pathToFileURL(path.resolve(__dirname,'../../infra/ci/session.mjs')).href);
 const browser=await puppeteer.launch({headless:true,args:['--no-sandbox']});
 try{
  const pos=await browser.newPage(),errors=[];pos.on('pageerror',e=>errors.push(e.message));
  await pos.setViewport({width:1440,height:1000});
  await establishSession(pos,base,process.env.SMOKE_USER||'john.doe',process.env.SMOKE_PASS||'moqui');
  async function open(){
   await pos.goto(base+'/apps/zenith/pos/Terminal?sessionId=CITEST_A_SESS&newCart=Y',{waitUntil:'networkidle2'});
   await pos.waitForSelector('#pos-terminal-root[data-pos-layout-bound]');
   // Record which button would be pressed and what would be scanned, and stop it there. Two sales modes, so M has one to switch to.
   await pos.evaluate(buttons=>{window.qa={typed:'',scans:[],clicks:[]};window._posScan=c=>qa.scans.push(c);
    document.querySelector('.nb-modes__menu').insertAdjacentHTML('beforeend','<a href="Terminal/changeSalesMode?salesModeId=QA1">1</a><a href="Terminal/changeSalesMode?salesModeId=QA2">2</a>');
    document.addEventListener('keydown',e=>{if(e.key.length===1)qa.typed+=e.key;});
    document.addEventListener('click',e=>{const b=e.target.closest('button,a,summary');if(!b)return;e.preventDefault();e.stopImmediatePropagation();qa.clicks.push((buttons.find(d=>b.closest(d.selector))||b).id);},true);
    document.querySelectorAll('.pos-summary button:disabled').forEach(b=>{b.disabled=false;});document.activeElement?.blur();},spec.buttons);
  }
  const take=()=>pos.evaluate(()=>{const r=qa;window.qa={typed:'',scans:[],clicks:[]};return r;});
  // With the page focused every character must reach the page's own listeners; in the search box the whole code is scanned.
  async function scan(){
   for(const c of code)await pos.keyboard.press(c);
   assert.equal((await take()).typed,code,'Page focused: no character is swallowed');
   await pos.focus('#cartInlineSearch');for(const c of code)await pos.keyboard.press(c);await pos.keyboard.press('Enter');await wait(50);
   assert.deepEqual((await take()).scans,[code],'Search focused: the whole barcode is scanned');
   await pos.evaluate(()=>document.activeElement.blur());
  }
  async function press(...keys){for(const k of keys.slice(0,-1))await pos.keyboard.down(k);await pos.keyboard.press(keys.at(-1));for(const k of keys.slice(0,-1))await pos.keyboard.up(k);await wait(50);return (await take()).clicks;}
  async function pressed(...keys){const buttons={};for(const k of keys)buttons[k]=(await press(...k.split('+'))).join();return buttons;}
  const custom=()=>pos.evaluate(()=>document.querySelectorAll('[data-pos-custom-action],[data-pos-shortcut]').length);
  const save=value=>pos.evaluate(async({url,value})=>{
   const doc=new DOMParser().parseFromString(await (await fetch(url)).text(),'text/html'),e=doc.getElementById('pos-layout-editor');
   const r=await fetch(e.dataset.saveUrl,{method:'POST',body:new URLSearchParams({layoutJson:JSON.stringify(value),expectedOrganizationPartyId:e.dataset.organization,moquiSessionToken:e.dataset.token})});return r.json();
  },{url:base+'/apps/zenith/pos/BillingLayout',value});

  await open();
  assert.equal(await pos.$eval('#pos-terminal-root',e=>e.dataset.posLayoutConfig),'{}','Start from a business with no saved layout');
  assert.equal(await custom(),0,'No saved layout: the terminal is not decorated');
  await scan();
  assert.deepEqual(await pressed('F2','F3','F5','F9','Shift+F9','T','F','C','M'),
   {F2:'cash',F3:'card',F5:'upi',F9:'held','Shift+F9':'held',T:'tax',F:'fullscreen',C:'close',M:'modes'});
  console.log('PASS no saved layout: untouched buttons, built-in keys, whole barcode');

  // A Tax switch the server refuses leaves the bill as it was, so Cash must still open.
  await pos.goto(base+'/apps/zenith/pos/Terminal?sessionId=CITEST_A_SESS&newCart=Y',{waitUntil:'networkidle2'});
  await pos.evaluate(()=>{window.posSetLayout('advanced');[...document.querySelectorAll('.pos-product-grid *')].find(e=>!e.children.length&&e.textContent.trim()==='CI Widget 5pct').click();});
  await pos.waitForFunction(()=>document.querySelector('#pos-cart-count').textContent.trim()==='1');await wait(1500);
  let refused=0;await pos.setRequestInterception(true);
  const refuse=r=>{if(/action=toggleTax/.test(r.postData()||'')){refused++;return r.respond({status:200,contentType:'application/json',body:JSON.stringify({success:false,error:'Refused by the test'})});}r.continue();};
  pos.on('request',refuse);
  await pos.evaluate(()=>document.querySelector('.pos-header form[action*="toggleTax"] button').click());
  await pos.waitForFunction(()=>document.body.textContent.includes('Refused by the test'));await wait(300);
  await pos.evaluate(()=>document.querySelector('#pos-pay-cash').click());
  await pos.waitForSelector('.pos-cash-panel,#posCashTenderOverlay',{visible:true,timeout:6000}).catch(()=>{throw new Error('A refused Tax switch blocked payment');});
  assert.equal(refused,1);pos.off('request',refuse);await pos.setRequestInterception(false);
  console.log('PASS no saved layout: a refused Tax switch does not block payment');

  const old=layout.defaults(spec);old.buttons.find(b=>b.id==='tax').shortcut='T';
  assert.equal((await save(old)).success,false,'The server refuses single letters');
  const value=layout.defaults(spec),set=(id,key)=>{value.buttons.find(b=>b.id===id).shortcut=key;};
  const show=(visible,...ids)=>ids.forEach(id=>{value.buttons.find(b=>b.id===id).visible=visible;});
  set('cash','F8');set('upi','');set('redeem','F5');show(false,'card','held','tax','modes','fullscreen','close');
  assert.equal(layout.validate(spec,value),'');
  assert.equal((await save(value)).success,true);
  await open();
  assert(await custom()>0,'Saved layout is applied');
  await scan();
  await pos.evaluate(()=>{document.querySelector('.nb-abtn--redeem').disabled=true;});
  // Cash moved to F8 and F5 went to Redeem, which is unavailable. Card, Hold Bills, Tax, Modes, Fullscreen and Close are hidden.
  assert.deepEqual(await pressed('F8','F4','F2','F5','F3','Shift+F3','F9','Shift+F9','Shift+F2','Shift+F5','Control+F5','T','F','C','M'),
   {F8:'cash',F4:'credit',F2:'',F5:'',F3:'','Shift+F3':'',F9:'','Shift+F9':'','Shift+F2':'','Shift+F5':'','Control+F5':'',T:'',F:'',C:'',M:''});
  assert.equal(await pos.evaluate(()=>/TAX toggled/i.test(document.getElementById('posZoneHint')?.textContent||'')),false,'T shows no hint while Tax is hidden');
  // A highlighted button can be hidden from another tab; Enter then clicks it from script.
  await pos.evaluate(()=>document.querySelector('#pos-pay-card').click());
  assert.deepEqual((await take()).clicks,[],'A click on a hidden button does nothing');
  // Modes is hidden, but M on a cart line is that line's own mode.
  await pos.evaluate(()=>{const row=document.createElement('tr');row.innerHTML='<td><button class="aj-q" data-seq="1">1</button><select class="aj-mode"><option>1</option><option>2</option></select></td>';
   row.addEventListener('change',e=>{e.stopPropagation();});document.querySelector('.pos-cart tbody').prepend(row);});
  await press('Tab');await press('M');
  assert.equal(await pos.$eval('.pos-cart tbody .aj-mode',e=>e.value),'2','M still changes the mode of a cart line');
  for(const mod of ['Control','Alt','Shift','Meta']){
   await pos.evaluate(()=>{window.qaKey=0;document.addEventListener('keydown',e=>{if(e.key==='F8')window.qaKey++;});});
   await pos.keyboard.down(mod);await pos.keyboard.press('F8');await pos.keyboard.up(mod);await take();
   assert(await pos.evaluate(()=>window.qaKey)>0,mod+'+F8 still reaches the page');
  }
  for(const id of ['pos-free-approval','posWhatsAppDialog','posOfflineDialog']){
   await pos.evaluate(id=>{const d=document.createElement('div');d.id=id;d.textContent='open';d.style.cssText='position:fixed;inset:0';document.body.append(d);},id);
   const clicks=await press('F8');await pos.evaluate(id=>document.getElementById(id).remove(),id);
   assert(!clicks.includes('cash'),id+' keeps its keys');
  }
  console.log('PASS saved layout: moved keys, hidden buttons ignore every key, whole barcode, modifiers passed through, open dialogs left alone');

  // An input method that is still composing text must not bring the old keys back.
  await take();await pos.evaluate(()=>document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'F5',bubbles:true,cancelable:true,isComposing:true})));
  assert.deepEqual((await take()).clicks,[],'F5 while composing text presses nothing');

  // Tax is hidden, so nobody can retry a failed automatic tax request. Payment must wait for it and retry it.
  await pos.goto(base+'/apps/zenith/pos/Terminal?sessionId=CITEST_A_SESS&newCart=Y',{waitUntil:'networkidle2'});
  await pos.evaluate(()=>{window.posSetLayout('advanced');[...document.querySelectorAll('.pos-product-grid *')].find(e=>!e.children.length&&e.textContent.trim()==='CI Widget 5pct').click();});
  await pos.waitForFunction(()=>document.querySelector('#pos-cart-count').textContent.trim()==='1');await wait(1500);
  let failing=true,failed=0,retried=0;await pos.setRequestInterception(true);
  const flaky=r=>{if(/action=toggleTax/.test(r.postData()||'')){if(failing){failed++;return r.respond({status:200,contentType:'application/json',body:JSON.stringify({success:false,error:'Refused by the test'})});}retried++;}r.continue();};
  pos.on('request',flaky);await pos.reload({waitUntil:'networkidle2'});await wait(500);
  assert(failed>0,'The automatic tax request failed');
  const paying=()=>pos.evaluate(()=>!!document.querySelector('.pos-split-panel'));
  await pos.evaluate(()=>document.activeElement?.blur());await pos.keyboard.press('F6');await wait(1000);
  assert.equal(await paying(),false,'No payment before the tax is confirmed');
  failing=false;for(let i=0;i<8&&!(await paying());i++){await pos.keyboard.press('F6');await wait(1000);}
  assert.deepEqual({paying:await paying(),retried:retried>0},{paying:true,retried:true},'Payment recovers without a reload');
  pos.off('request',flaky);await pos.setRequestInterception(false);await open();
  console.log('PASS saved layout: composing text, and a failed hidden-tax request is retried before payment');

  // Offline the terminal opens held bills on F9 itself, and must follow the layout too. Updated live, as when it is saved in another tab.
  const update=async()=>{await pos.evaluate(v=>new BroadcastChannel('zenith-pos-layout-'+document.querySelector('#pos-terminal-root').dataset.organization).postMessage(v),value);await wait(300);};
  const heldOpen=()=>pos.evaluate(()=>!!document.querySelector('#pos-held-wrap details[open]'));
  const toggles=async key=>{const before=await heldOpen();await press(key);return before!==await heldOpen();};
  await pos.evaluate(()=>window._posOffline.cacheCatalog());await pos.setOfflineMode(true);
  show(true,'held');await update();
  for(let i=0;!(await toggles('F9'));i++){assert(i<20,'Offline F9 opens a visible Hold Bills');await wait(250);}
  show(false,'held');await update();const hidden=await toggles('F9');
  show(true,'held');set('held','F2');await update();
  assert.deepEqual({hidden,oldKey:await toggles('F9'),newKey:await toggles('F2')},{hidden:false,oldKey:false,newKey:true});
  await pos.setOfflineMode(false);
  assert.deepEqual(errors,[]);
  console.log('PASS saved layout offline: Hold Bills follows its own key and ignores F9 when hidden or moved');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
