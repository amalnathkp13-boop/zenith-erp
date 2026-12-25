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
   // Record what would be pressed or scanned, and stop it there.
   await pos.evaluate(()=>{window.qa={typed:'',scans:[],clicks:[]};window._posScan=c=>qa.scans.push(c);
    document.addEventListener('keydown',e=>{if(e.key.length===1)qa.typed+=e.key;});
    document.addEventListener('click',e=>{const b=e.target.closest('button,a,summary');if(!b)return;e.preventDefault();e.stopImmediatePropagation();qa.clicks.push(b.id||b.className);},true);
    document.querySelectorAll('.pos-summary button:disabled').forEach(b=>{b.disabled=false;});document.activeElement?.blur();});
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
  const custom=()=>pos.evaluate(()=>document.querySelectorAll('[data-pos-custom-action],[data-pos-shortcut]').length);
  const save=value=>pos.evaluate(async({url,value})=>{
   const doc=new DOMParser().parseFromString(await (await fetch(url)).text(),'text/html'),e=doc.getElementById('pos-layout-editor');
   const r=await fetch(e.dataset.saveUrl,{method:'POST',body:new URLSearchParams({layoutJson:JSON.stringify(value),expectedOrganizationPartyId:e.dataset.organization,moquiSessionToken:e.dataset.token})});return r.json();
  },{url:base+'/apps/zenith/pos/BillingLayout',value});

  await open();
  assert.equal(await pos.$eval('#pos-terminal-root',e=>e.dataset.posLayoutConfig),'{}','Start from a business with no saved layout');
  assert.equal(await custom(),0,'No saved layout: the terminal is not decorated');
  await scan();
  assert.deepEqual(await press('F2'),['pos-pay-cash']);assert.deepEqual(await press('F3'),['pos-pay-card']);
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
  set('cash','F8');set('clear','');assert.equal(layout.validate(spec,value),'');
  assert.equal((await save(value)).success,true);
  await open();
  assert(await custom()>0,'Saved layout is applied');
  await scan();
  assert.deepEqual(await press('F8'),['pos-pay-cash']);assert.deepEqual(await press('F3'),['pos-pay-card']);
  for(const mod of ['Control','Alt','Shift','Meta']){
   await pos.evaluate(()=>{window.qaKey=0;document.addEventListener('keydown',e=>{if(e.key==='F8')window.qaKey++;});});
   await pos.keyboard.down(mod);await pos.keyboard.press('F8');await pos.keyboard.up(mod);await take();
   assert(await pos.evaluate(()=>window.qaKey)>0,mod+'+F8 still reaches the page');
  }
  for(const id of ['pos-free-approval','posWhatsAppDialog','posOfflineDialog']){
   await pos.evaluate(id=>{const d=document.createElement('div');d.id=id;d.textContent='open';d.style.cssText='position:fixed;inset:0';document.body.append(d);},id);
   const clicks=await press('F8');await pos.evaluate(id=>document.getElementById(id).remove(),id);
   assert(!clicks.includes('pos-pay-cash'),id+' keeps its keys');
  }
  assert.deepEqual(errors,[]);
  console.log('PASS saved layout: remapped keys, whole barcode, modifiers passed through, open dialogs left alone');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
