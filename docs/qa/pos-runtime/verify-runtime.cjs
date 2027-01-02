// Only a disposable loopback runtime. No production endpoints or customer data.
const fs=require('fs'),path=require('path'),cp=require('child_process'),{chromium}=require('playwright');
const base=process.env.POS_QA_BASE||'http://127.0.0.1:18084';
if(!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(base))throw Error('Disposable loopback required');
const out=process.env.POS_QA_OUT||path.resolve(__dirname,'../../../../../pos-runtime/verified');fs.mkdirSync(out,{recursive:true});
let probeClasses; if(process.env.POS_QA_NATIVE_ROOT){probeClasses=path.join(out,'db-probe');fs.mkdirSync(probeClasses,{recursive:true});cp.execFileSync(path.join(path.dirname(process.env.POS_QA_JAVA),'javac.exe'),['-d',probeClasses,path.join(__dirname,'PosDbProbe.java')],{windowsHide:true,timeout:30000});}
const report={productionAccess:false,checks:[],failures:[],pages:[],layouts:[],created:[],consoleErrors:[]};
function check(name,ok,evidence={}){report.checks.push({name,passed:!!ok,evidence});if(!ok){report.failures.push({name,evidence});throw Error(name+': '+JSON.stringify(evidence))}if(report.checks.length%25===0)console.log('POS: '+report.checks.length+' checks passed');}
function q(sql){if(!/^SELECT /i.test(sql))throw Error('Read-only SQL required');if(process.env.POS_QA_NATIVE_ROOT){return JSON.parse(cp.execFileSync(process.env.POS_QA_JAVA,['--class-path',path.join(process.env.POS_QA_NATIVE_ROOT,'WEB-INF/lib/h2-2.4.240.jar')+path.delimiter+probeClasses,'PosDbProbe'],{input:sql,encoding:'utf8',windowsHide:true,timeout:30000,env:{...process.env,POS_QA_DB_URL:process.env.POS_QA_DB_URL||'jdbc:h2:tcp://127.0.0.1:19096/mem:pos-qa;IFEXISTS=TRUE'}}));}
 const db=cp.execFileSync('docker',['compose','-f',process.env.COMPOSE,'ps','-q','db'],{encoding:'utf8'}).trim();if(!db)throw Error('Disposable CI DB missing');return JSON.parse(cp.execFileSync('docker',['exec',db,'psql','-U','moqui','-d','moqui','-tAc',`SELECT coalesce(json_agg(x),'[]') FROM (${sql}) x`],{encoding:'utf8',timeout:30000}));}
const rows=(table,where)=>q(`SELECT * FROM ${table} WHERE ${where}`),count=(table,where)=>Number(q(`SELECT count(*) AS n FROM ${table} WHERE ${where}`)[0].n),tx=id=>rows('pos_transaction',`transaction_id='${id}'`)[0];
(async()=>{let browser;try{
 for(let i=0;;i++){try{if((await fetch(base+'/Login')).status<500)break}catch{}if(i>60)throw Error('POS runtime did not start');await new Promise(r=>setTimeout(r,1000))}
 browser=await chromium.launch({headless:true,executablePath:process.env.POS_QA_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--no-sandbox','--disable-dev-shm-usage']});
 const createContext=browser.newContext.bind(browser);
 // Service-worker responses bypass request interception and can replace the QZ stub.
 browser.newContext=async function(options){const context=await createContext({serviceWorkers:'block',...options});
  context.setDefaultTimeout(30000);context.setDefaultNavigationTimeout(60000);
  await require('./local-only.cjs')(context, base); // before the QZ stub: the newest route wins
  await context.route('**/qz-tray@*/qz-tray.js',route=>route.fulfill({contentType:'text/javascript',body:'/* Disposable QA: no workstation printer connection. */'}));
  return context;};
 cp.execFileSync(process.execPath,[path.join(__dirname,'check-receipt-layout.cjs')],{stdio:'inherit'});
 cp.execFileSync(process.execPath,[path.join(__dirname,'check-receipt-options.cjs')],{stdio:'inherit'});
 cp.execFileSync(process.execPath,[path.join(__dirname,'check-session-pages.cjs')],{stdio:'inherit'});
 cp.execFileSync(process.execPath,[path.join(__dirname,'check-whatsapp-dialog.cjs')],{stdio:'inherit'});
 cp.execFileSync(process.execPath,[path.join(__dirname,'check-print-routing.cjs')],{stdio:'inherit'});
 cp.execFileSync(process.execPath,[path.join(__dirname,'verify-kot-print-popup.cjs')],{stdio:'inherit'});
 cp.execFileSync(process.execPath,[path.join(__dirname,'verify-offline-cart.cjs')],{stdio:'inherit'});
 cp.execFileSync(process.execPath,[path.join(__dirname,'verify-product-catalog-offline.cjs')],{stdio:'inherit'});
 cp.execFileSync(process.execPath,[path.join(__dirname,'check-idle-lock.cjs')],{stdio:'inherit'});
 cp.execFileSync(process.execPath,[path.join(__dirname,'check-modifier-keys.cjs')],{stdio:'inherit'});
 cp.execFileSync(process.execPath,[path.join(__dirname,'check-shared-chrome.cjs')],{stdio:'inherit'});
 cp.execFileSync(process.execPath,[path.join(__dirname,'check-tablet-checkout.cjs')],{stdio:'inherit'});
 cp.execFileSync(process.execPath,[path.join(__dirname,'check-cart-item-codes.cjs')],{stdio:'inherit'});
 cp.execFileSync(process.execPath,[path.join(__dirname,'check-history-layout.cjs')],{stdio:'inherit'});
 cp.execFileSync(process.execPath,[path.join(__dirname,'check-history-recovery.cjs')],{stdio:'inherit'});
 cp.execFileSync(process.execPath,[path.join(__dirname,'check-search-keyboard.cjs')],{stdio:'inherit'});
 cp.execFileSync(process.execPath,[path.join(__dirname,'check-search-refinement.cjs')],{stdio:'inherit'});
 cp.execFileSync(process.execPath,[path.join(__dirname,'check-payment-entry.cjs')],{stdio:'inherit'});
 cp.execFileSync(process.execPath,[path.join(__dirname,'check-close-session-scroll.cjs')],{stdio:'inherit'});
 cp.execFileSync(process.execPath,[path.join(__dirname,'../product-editor/check-save-response.cjs')],{stdio:'inherit'});
 cp.execFileSync(process.execPath,[path.join(__dirname,'check-navigation-policy.cjs')],{stdio:'inherit'});
 cp.execFileSync(process.execPath,[path.join(__dirname,'check-billing-first-paint.cjs')],{stdio:'inherit'});
 cp.execFileSync(process.execPath,[path.join(__dirname,'../pos-cash-ui/verify.cjs')],{stdio:'inherit',env:{...process.env,POS_CASH_BROWSERS:'chrome',POS_CASH_OUT:path.join(out,'cash-ui')}});
 if(process.env.POS_QA_UI_ONLY!=='true'){
 const bootstrap=await browser.newContext();await bootstrap.request.get(base+'/apps/zenith/Contacts/Customers',{headers:{Authorization:'Basic '+Buffer.from('john.doe:moqui').toString('base64')}});const bp=await bootstrap.newPage();await bp.goto(base+'/apps/zenith/Contacts/Customers');const bt=await bp.locator('[name=moquiSessionToken]').first().inputValue();
 let r=await bootstrap.request.post(base+'/apps/zenith/pos/PosQaAcceptance/initialize',{form:{moquiSessionToken:bt}});let init;try{init=await r.json()}catch{throw Error('Initializer '+r.status()+': '+(await r.text()).slice(0,180))}check('isolated fixtures initialized',r.status()===200&&init.initialized,init);const cutoverResponse=await bootstrap.request.post(base+'/apps/zenith/pos/PosQaAcceptance/verifySellingPriceCutover',{form:{moquiSessionToken:bt},timeout:120000});
 const cutoverResult=await cutoverResponse.json();
 check('Legacy MRP cutover and cleanup regression',cutoverResponse.status()===200&&cutoverResult.passed&&cutoverResult.noFixturesPersisted&&cutoverResult.checks?.length===37,cutoverResult);
 for(const name of cutoverResult.checks)check('Legacy cutover: '+name,true);
 const reviewResponse=await bootstrap.request.post(base+'/apps/zenith/pos/PosQaAcceptance/verifySellingPriceReview',{form:{moquiSessionToken:bt},timeout:120000});
 const reviewResult=await reviewResponse.json();
 check('Reviewed multi-organization cutover and cleanup',reviewResponse.status()===200&&reviewResult.passed&&reviewResult.noFixturesPersisted&&reviewResult.checks?.length===23,reviewResult);
 for(const name of reviewResult.checks)check('Reviewed cutover: '+name,true);
 if(!['literal-product-sync','history-window','history-date-filter','receipt-designs','hold-print','dashboard-today','expenses-ui','quick-actions','session-detail-ui'].includes(process.env.POS_QA_FOCUS))await require('./verify-clean-workspace.cjs')({browser,base,q,check,out,admin:bootstrap,token:bt});await bootstrap.close();
 }
 async function account(user, verifyNoSession=false) {
  const c=await browser.newContext({viewport:{width:1366,height:768}});
  const r=await c.request.get(base+'/apps/zenith/pos/Dashboard',{
   headers:{Authorization:'Basic '+Buffer.from(user+':moqui').toString('base64')}
  });
  const p=await c.newPage();
  await p.goto(base+'/apps/zenith/pos/Terminal');
  const t=await p.locator('[name=moquiSessionToken]').first().inputValue();
  check(user+' authenticated POS access',r.status()===200,{status:r.status()});
  if (verifyNoSession) {
   const back=p.locator('.pos-no-session a').filter({hasText:'Back to POS'});
   check('no-session screen links to POS dashboard',await back.count()===1&&await back.getAttribute('href')==='/apps/zenith/pos/Dashboard');
   await back.click();
   check('no-session Back to POS opens dashboard',new URL(p.url()).pathname==='/apps/zenith/pos/Dashboard');
   await p.goto(base+'/apps/zenith/pos/Terminal');
  }
  return {c,p,t};
 }
 const a=await account('pos.qa',process.env.POS_QA_UI_ONLY!=='true');const foreign=await account('pos.b.qa');const p=a.p;p.on('pageerror',e=>report.consoleErrors.push({url:p.url(),message:e.message,stack:e.stack}));
 async function post(screen,transition,params={},actor=a,csrf=true,shell='apps'){return actor.c.request.post(`${base}/${shell}/zenith/pos/${screen}/${transition}`,{form:{...(csrf?{moquiSessionToken:actor.t}:{}),...params},maxRedirects:0});}
 async function invoke(op,params={},reject=false,actor=a){const r=await post('PosQaAcceptance','invoke',{op,...params},actor);let b;try{b=await r.json()}catch{b={errors:[(await r.text()).slice(0,160)]}}check(op+(reject?' rejected':' succeeded'),reject?(r.status()===403||b.errors?.length>0):r.status()===200&&!b.errors?.length,{status:r.status(),...b});return b.result||{};}
 async function waitForDailyReport(shell,page=p){
  try{await page.locator('#posDailySummary[data-bound="true"]').waitFor();}
  catch(error){
   const state=await page.evaluate(()=>({url:location.href,ready:document.readyState,root:!!document.getElementById('posDailySummary'),bound:document.getElementById('posDailySummary')?.dataset.bound,init:typeof window.initPosDailySummary,scripts:[...document.scripts].map(s=>s.src).filter(s=>s.includes('daily-summary')),text:document.body.innerText.slice(0,2200)}));
   fs.writeFileSync(path.join(out,'daily-summary-'+shell+'-failure.html'),await page.content());
   await page.screenshot({path:path.join(out,'daily-summary-'+shell+'-failure.png'),fullPage:true});
   throw Error('Daily Summary initialization: '+JSON.stringify(state),{cause:error});
  }
 }
 // Fail fast on empty-day document/bootstrap regressions before the full billing matrix.
 if(process.env.POS_QA_UI_ONLY!=='true')for(const shell of ['apps','qapps']){
  await p.goto(`${base}/${shell}/zenith/pos/DailySummary?filterDate=${new Date(Date.now()-86400000).toISOString().slice(0,10)}`,{waitUntil:'networkidle'});
  await waitForDailyReport(shell);
  check(shell+' empty Daily Summary initializes before billing',true);
 }
 if(process.env.POS_QA_FOCUS==='expenses-ui'){await require('./verify-expenses-ui.cjs')({a,foreign,base,check,q,post,out});await browser.close();browser=null;return;}
 if(process.env.POS_QA_FOCUS==='session-detail-ui'){await require('./verify-session-detail-ui.cjs')({a,foreign,base,check,q,invoke,out});await browser.close();browser=null;return;}
 if(process.env.POS_QA_FOCUS==='quick-actions'){await require('./verify-dashboard-quick-actions.cjs')({a,base,check,q,out});await browser.close();browser=null;return;}
 if(process.env.POS_QA_FOCUS==='kot-receipts'){await require('./verify-kot-receipts.cjs')({a,foreign,base,check,q,invoke,post,out});await browser.close();browser=null;return;}
 if(process.env.POS_QA_FOCUS==='kot-module'){await require('./verify-kot-module.cjs')({browser,a,foreign,base,check,q,out});await browser.close();browser=null;return;}
 if(process.env.POS_QA_FOCUS==='kot-offline-multitab'){await require('./verify-kot-offline-multitab.cjs')({a,base,check,q,invoke});await browser.close();browser=null;return;}
 if(process.env.POS_QA_FOCUS==='kot-terminal-policy'){await require('./verify-kot-terminal-policy.cjs')({a,foreign,base,check,q,invoke,post,out});await browser.close();browser=null;return;}
 if(process.env.POS_QA_FOCUS==='kot-workflows'){
  await require('./verify-kot.cjs')({a,foreign,base,post,rows,count,check});
  await require('./verify-kitchen-tables.cjs')({a,foreign,base,post,rows,count,check});
  await require('./verify-kitchen-print.cjs')({a,foreign,base,post,rows,count,check,out});
  await browser.close();browser=null;return;
 }
 if(process.env.POS_QA_FOCUS==='product-mode-prices'){await require('./verify-product-mode-prices.cjs')({a,foreign,base,check,q,invoke,post});await browser.close();browser=null;return;}
 if(process.env.POS_QA_FOCUS==='unpriced-items'){await require('./verify-unpriced-items.cjs')({a,base,check,q,invoke,post});await browser.close();browser=null;return;}
 if(process.env.POS_QA_FOCUS==='product-mode-form'){await require('./verify-product-mode-form.cjs')({a,base,check,out});await browser.close();browser=null;return;}
 if(process.env.POS_QA_FOCUS==='live-mode-pricing'){await require('./verify-live-mode-pricing.cjs')({a,base,check,q,invoke,post,out});await browser.close();browser=null;return;}
 if(process.env.POS_QA_FOCUS==='checkout-recovery'){await require('./verify-checkout-recovery.cjs')({a,foreign,base,check,q,invoke,post,out});await browser.close();browser=null;return;}
 if(process.env.POS_QA_FOCUS==='reconnect-checkout'){await require('./verify-reconnect-checkout.cjs')({a,base,check,q,invoke,post,out});await browser.close();browser=null;return;}
 if(process.env.POS_QA_FOCUS==='idle-session'){await require('./verify-idle-preserved-work.cjs')({a,base,check,q,invoke,post,out});await require('./verify-idle-live-browser.cjs')({a,base,check,q,invoke,post,out});await browser.close();browser=null;return;}
 if(process.env.POS_QA_FOCUS==='kot-compact'){await require('./verify-kot-compact.cjs')({a,foreign,base,check,q,invoke,post,out});await browser.close();browser=null;return;}
 if(process.env.POS_QA_FOCUS==='checkout-reference'){await require('./verify-checkout-reference.cjs')({a,foreign,base,check,q,invoke,post,out});await browser.close();browser=null;return;}
 if(process.env.POS_QA_FOCUS==='printer-billing-resilience'){await require('./verify-printer-billing-resilience.cjs')({a,base,check,q,invoke,post,out});await browser.close();browser=null;return;}
 if(process.env.POS_QA_FOCUS==='offline-workspace'){await require('./verify-offline-workspace.cjs')({a,foreign,base,check,q,invoke,post,out});await browser.close();browser=null;return;}
 if(process.env.POS_QA_FOCUS==='offline-auto-reconcile'){await require('./verify-offline-auto-reconcile.cjs')({a,foreign,base,check,q,invoke,post});await browser.close();browser=null;return;}
 if(process.env.POS_QA_FOCUS==='checkout-outbox'){await require('./verify-checkout-outbox.cjs')({a,base,check,q,invoke,post,out});await browser.close();browser=null;return;}
 if(process.env.POS_QA_FOCUS==='stock-checked-checkout'){await require('./verify-stock-checked-checkout.cjs')({a,base,check,q,invoke,post});await browser.close();browser=null;return;}
 if(process.env.POS_QA_FOCUS==='fifo-cost'){await require('./verify-fifo-cost.cjs')({check,q,invoke});await browser.close();browser=null;return;}
 if(process.env.POS_QA_FOCUS==='literal-product-sync'){await require('./verify-literal-product-sync.cjs')({a,foreign,base,check,q,invoke,post,out});await browser.close();browser=null;return;}
 if(process.env.POS_QA_FOCUS==='offline-session-close'){await require('./verify-offline-session-close.cjs')({a,base,check,q,invoke,post,out});await browser.close();browser=null;return;}
 if(process.env.POS_QA_FOCUS==='receipt-designs'){await require('./verify-receipt-designs.cjs')({a,foreign,base,check,q,invoke,post,out});await browser.close();browser=null;return;}
 if(process.env.POS_QA_FOCUS==='hold-print'){await require('./verify-hold-print.cjs')({a,base,check,q,invoke,post});await browser.close();browser=null;return;}
 if(process.env.POS_QA_FOCUS==='contacts-dashboard'){await require('./verify-contacts-dashboard.cjs')({a,foreign,base,check});await browser.close();browser=null;return;}
 if(process.env.POS_QA_FOCUS==='dashboard-today'){await require('./verify-dashboard-today.cjs')({a,base,check});await browser.close();browser=null;return;}
 if(process.env.POS_QA_FOCUS==='subnav-preference'){await require('./verify-subnav-preference.cjs')({browser,base,check});await browser.close();browser=null;return;}
 if(process.env.POS_QA_FOCUS==='long-cart'){await require('./verify-long-cart.cjs')({a,foreign,base,check,q,invoke,post});await browser.close();browser=null;return;}
 if(process.env.POS_QA_FOCUS==='billing-display'){await require('./verify-billing-display.cjs')({a,base,check,q,invoke,post,out});await browser.close();browser=null;return;}
 if(process.env.POS_QA_FOCUS==='product-removal'){await require('./verify-product-removal.cjs')({a,foreign,base,check,q,invoke,post});await browser.close();browser=null;return;}
 if(process.env.POS_QA_FOCUS==='normal-layout'){await require('./verify-normal-layout.cjs')({a,base,check,q,invoke,post,out});await browser.close();browser=null;return;}
 if(process.env.POS_QA_FOCUS==='credit-collection-drawers'){await require('./verify-credit-collection-drawers.cjs')({a,base,check,q,invoke,post,account});await browser.close();browser=null;return;}
 if(process.env.POS_QA_FOCUS==='credit-terms'){await require('./verify-credit-terms.cjs')({a,foreign,base,check,q,invoke,post,out});await browser.close();browser=null;return;}
 if(process.env.POS_QA_FOCUS==='credit-customer-settlement'){await require('./verify-credit-customer-settlement.cjs')({a,base,check,q,invoke,post,out});await browser.close();browser=null;return;}
 if(process.env.POS_QA_FOCUS==='credit-khata'){await require('./verify-credit-khata.cjs')({a,foreign,base,check,q,invoke,post,out,account});await browser.close();browser=null;return;}
 if(process.env.POS_QA_FOCUS==='loss-warning'){await require('./verify-loss-warning.cjs')({a,foreign,base,check,q,invoke,post,out,account});await browser.close();browser=null;return;}
 if(process.env.POS_QA_FOCUS==='credit-search-history'){await require('./verify-credit-search-history.cjs')({a,base,check,q,invoke,post,out});await browser.close();browser=null;return;}
 if(process.env.POS_QA_FOCUS==='confirmation'){await require('./verify-checkout-confirmation.cjs')({a,base,check,q,invoke,out});await browser.close();browser=null;return;}
 if(process.env.POS_QA_FOCUS==='whatsapp'){await require('./verify-whatsapp.cjs')({a,foreign,base,check,q,invoke,post,out,account});await browser.close();browser=null;return;}
 if(process.env.POS_QA_FOCUS==='payment-complete'){await require('./verify-payment-complete.cjs')({a,base,check,q,invoke,post});await browser.close();browser=null;return;}
 if(process.env.POS_QA_FOCUS==='rate-sync'){await require('./verify-rate-sync.cjs')({a,base,check,q,invoke,post,out});await browser.close();browser=null;return;}
 if(process.env.POS_QA_FOCUS==='terminal-workflows'){
  await require('./verify-free-items.cjs')({browser,base,q,check,out});
  await require('./verify-cashier-entry.cjs')({a,base,check,q,invoke,post,out});
  await require('./verify-history-scope.cjs')({a,foreign,base,check,q,invoke,post,out});
  await require('./verify-rate-sync.cjs')({a,base,check,q,invoke,post,out});
  await require('./verify-receipt-designs.cjs')({a,foreign,base,check,q,invoke,post,out});
  await require('./verify-hold-print.cjs')({a,base,check,q,invoke,post});
  await require('./verify-long-cart.cjs')({a,foreign,base,check,q,invoke,post});
  await require('./verify-subnav-preference.cjs')({browser,base,check});
  await browser.close();browser=null;return;
 }
 if(process.env.POS_QA_FOCUS==='grid-tax-fullscreen'){await require('./verify-grid-tax-fullscreen.cjs')({a,foreign,base,check,q,invoke,post});await browser.close();browser=null;return;}
 if(process.env.POS_QA_FOCUS==='catalog'){await require('./verify-catalog-performance.cjs')({a,foreign,base,check,q,invoke,post,out});await browser.close();browser=null;return;}
 if(process.env.POS_QA_FOCUS==='history-scope'){
  await require('./verify-history-scope.cjs')({a,foreign,base,check,q,invoke,post,out});await browser.close();browser=null;return;
 }
 if(process.env.POS_QA_FOCUS==='cashier-entry'){
  await require('./verify-cashier-entry.cjs')({a,base,check,q,invoke,post,out});
  await require('./verify-rate-sync.cjs')({a,base,check,q,invoke,post,out});await browser.close();browser=null;return;
 }
 if(process.env.POS_QA_UI_ONLY!=='true'||process.env.POS_QA_FOCUS==='history-window')await require('./verify-history-window.cjs')({a,foreign,base,check,q,invoke,post,out});
 if(process.env.POS_QA_FOCUS==='shop-dashboard-access'){await require('./verify-shop-dashboard-access.cjs')({a,browser,base,check,invoke,post,q,out});await browser.close();browser=null;return;}
 if(process.env.POS_QA_FOCUS==='history-date-filter'){await require('./verify-history-date-filter.cjs')({a,base,check,invoke,post,out});await browser.close();browser=null;return;}
 if(process.env.POS_QA_FOCUS==='history-window'){await browser.close();browser=null;return;}
 if(process.env.POS_QA_UI_ONLY!=='true')await require('./verify-catalog-performance.cjs')({a,foreign,base,check,q,invoke,post,out});
 if(process.env.POS_QA_UI_ONLY!=='true'){
 await require('./verify-login-session.cjs')({browser,base,check});
 await require('./verify-kot-terminal-assignment.cjs')({a,base,check,q});
 await require('./verify-pricing-save.cjs')({a,foreign,base,check,q,out});
 const terminalDraft={terminalId:'POS_QA_A_NEW_TERM',terminalName:'Disposable POS new terminal',facilityId:'POS_QA_A_FAC',organizationPartyId:'POS_QA_A',stateCode:'33',isActive:'Y'};
 await post('PosTerminals','createTerminal',{...terminalDraft,facilityId:'POS_QA_B_FAC'});
 check('terminal creation rejects a foreign facility before any write',count('pos_terminal',"terminal_id='POS_QA_A_NEW_TERM'")===0);
 await post('PosTerminals','createTerminal',{...terminalDraft,organizationPartyId:'POS_QA_B'});
 check('terminal creation rejects a forged organization before any write',count('pos_terminal',"terminal_id='POS_QA_A_NEW_TERM'")===0);
 await post('PosTerminals','createTerminal',terminalDraft,foreign);
 check('foreign tenant cannot create a terminal in this organization',count('pos_terminal',"terminal_id='POS_QA_A_NEW_TERM'")===0);
 const createdTerminal=await post('PosTerminals','createTerminal',terminalDraft);
 check('authorized terminal creation persists once in the active organization',createdTerminal.status()<400&&count('pos_terminal',"terminal_id='POS_QA_A_NEW_TERM' AND organization_party_id='POS_QA_A' AND facility_id='POS_QA_A_FAC'")===1,{status:createdTerminal.status()});
 const terminalListPage=await a.c.request.get(base+'/apps/zenith/pos/PosTerminals');
 check('created terminal appears after reload',terminalListPage.status()===200&&(await terminalListPage.text()).includes('Disposable POS new terminal'));
 await post('PosTerminals','createTerminal',terminalDraft);
 check('retry does not create a duplicate terminal',count('pos_terminal',"terminal_id='POS_QA_A_NEW_TERM'")===1);
 }
 if(process.env.POS_QA_UI_ONLY!=='true'){
  await require('./verify-dashboard-today.cjs')({a,base,check});
  await require('./verify-contacts-dashboard.cjs')({a,foreign,base,check});
  await require('./verify-dashboard-quick-actions.cjs')({a,base,check,q,out});
 }
 const open=async(term='POS_QA_A_TERM1',actor=a)=>invoke('open',{terminalId:term,openingCash:'100'},false,actor);
 if(process.env.POS_QA_UI_ONLY!=='true')await require('./verify-session-detail-ui.cjs')({a,foreign,base,check,q,invoke,out});
 const cart=async(s,actor=a)=>invoke('cart',{sessionId:s.sessionId},false,actor);
 const item=async(t,extra={},actor=a)=>invoke('add',{transactionId:t.transactionId,productId:'POS_QA_A_P18',quantity:'1',...extra},false,actor);
 let s,t,discountedTx; if(process.env.POS_QA_UI_ONLY==='true'){s={sessionId:'100000'};t={transactionId:'100000'};} else {
 const formSession=await open('POS_QA_A_TERM2');report.created.push({sessionId:formSession.sessionId});const sessionPage=await a.c.newPage();await sessionPage.goto(base+'/apps/zenith/pos/EditSession?sessionId='+formSession.sessionId);
 await sessionPage.locator('#AddDenomDialog-button').click();await sessionPage.locator('#AddDenomForm_denomination').selectOption('100');await sessionPage.locator('#AddDenomForm_denominationCount').fill('2');await Promise.all([sessionPage.waitForResponse(r=>r.url().includes('/saveDenomination')),sessionPage.locator('#AddDenomForm_submitButton').click()]);await sessionPage.waitForLoadState('networkidle');
 check('session detail denomination form passes its fields to the service',count('cash_denomination',`session_id='${formSession.sessionId}' AND denomination=100 AND denomination_count=2 AND amount=200`)===1,{sessionId:formSession.sessionId});
 await sessionPage.locator('#CloseSessionDialog-button').click();await sessionPage.locator('#CloseSessionForm_closingCash').fill('100');await Promise.all([sessionPage.waitForResponse(r=>r.url().includes('/closeSession')),sessionPage.locator('#CloseSessionForm_submitButton').click()]);await sessionPage.waitForLoadState('networkidle');
 check('session detail Close Session form commits entered cash',count('pos_session',`session_id='${formSession.sessionId}' AND status_id='PsClosed' AND closing_cash=100 AND expected_cash=100 AND cash_difference=0`)===1,{sessionId:formSession.sessionId});await sessionPage.close();
 const quasarSession=await open('POS_QA_A_TERM2');report.created.push({sessionId:quasarSession.sessionId});const quasarPage=await a.c.newPage();await quasarPage.goto(base+'/qapps/zenith/pos/EditSession?sessionId='+quasarSession.sessionId);await quasarPage.locator('button').filter({hasText:'Close Session'}).first().click();await quasarPage.locator('input[name=closingCash]').fill('100');await quasarPage.locator('button').filter({hasText:'Close Session'}).last().click();await quasarPage.waitForLoadState('networkidle');
 check('Quasar session detail closes without dropping the cash field',count('pos_session',`session_id='${quasarSession.sessionId}' AND status_id='PsClosed' AND closing_cash=100`)===1,{sessionId:quasarSession.sessionId});await quasarPage.close();
 s=await open();report.created.push({sessionId:s.sessionId});check('opened session is committed with the authorized terminal and organization',count('pos_session',`session_id='${s.sessionId}' AND terminal_id='POS_QA_A_TERM1' AND organization_party_id='POS_QA_A' AND status_id='PsOpen'`)===1,{sessionId:s.sessionId});
 try {
  const clearScope=await post('PosQaAcceptance','scope',{org:'NONE',sessionId:s.sessionId});
  check('Disposable manager preference cleared for terminal render regression',clearScope.status()===200&&(await clearScope.json()).scope==='NONE');
  for(const [label,scope] of [['explicit session',`sessionId=${s.sessionId}`],['terminal auto-resume','terminalId=POS_QA_A_TERM1']]) {
   const rendered=await a.c.request.get(`${base}/apps/zenith/pos/Terminal?${scope}&searchTerm=POS_QA_A_P18`);
   const html=await rendered.text();
   check(label+' SSR grid has a billable price without active preference',rendered.status()===200&&/data-search-code="POS_QA_A_P18" data-price-pending="false"/.test(html),{status:rendered.status()});
  }
 } finally {
  const restored=await post('PosQaAcceptance','scope',{org:'POS_QA_A',sessionId:s.sessionId});
  check('Disposable manager organization preference restored',restored.status()===200&&(await restored.json()).scope==='POS_QA_A');
 }
 await post('PosTerminals','updateTerminal',{terminalId:'POS_QA_A_TERM1',organizationPartyId:'POS_QA_A',facilityId:''});
 check('active session prevents changing the terminal facility and invoice seller',count('pos_terminal',"terminal_id='POS_QA_A_TERM1' AND organization_party_id='POS_QA_A' AND facility_id='POS_QA_A_FAC'")===1);
 check('new POS session records activity for idle expiry',!!rows('pos_session',`session_id='${s.sessionId}'`)[0].last_activity_date);
 const touch=await post('Terminal','touchSession',{sessionId:s.sessionId});const touchBody=await touch.json();check('cashier touch keeps the authorized session active',touch.status()===200&&touchBody.success&&touchBody.open===true,touchBody);
 const recentIdle=await post('Terminal','closeIdleSession',{sessionId:s.sessionId});const recentIdleBody=await recentIdle.json();check('idle close refuses an active session',recentIdle.status()===200&&recentIdleBody.closed===false&&recentIdleBody.reason==='still_active'&&count('pos_session',`session_id='${s.sessionId}' AND status_id='PsOpen'`)===1,recentIdleBody);
 await invoke('open',{terminalId:'POS_QA_A_TERM2',openingCash:'-1'},true);await invoke('open',{terminalId:'POS_QA_B_TERM1',openingCash:'0'},true);
 t=await cart(s);check('unpaid cart consumes no bill number',!tx(t.transactionId).transaction_number,tx(t.transactionId));
 await invoke('complete',{transactionId:t.transactionId},true);await invoke('credit',{transactionId:t.transactionId,customerName:'Synthetic Credit',customerPhone:'0000000000',customerPartyId:await require('./saved-credit-customer.cjs')({invoke,q},'Synthetic Credit','0000000000')},true);
 for(const bad of [{quantity:'0'},{quantity:'-1'},{unitPrice:'-1'},{discountPercent:'101'},{discountPercent:'-1'},{productId:'POS_QA_B_P18'}])await invoke('add',{transactionId:t.transactionId,productId:'POS_QA_A_P18',quantity:'1',...bad},true);
 await item(t);check('retail intra GST exact golden',Number(tx(t.transactionId).subtotal)===100&&Number(tx(t.transactionId).total_tax_amount)===18&&Number(tx(t.transactionId).payable_amount)===118,tx(t.transactionId));
 for(const bad of [{amount:'-10',paymentMethod:'Cash'},{amount:'0',paymentMethod:'Cash'},{amount:'10',paymentMethod:'InventedTender'}])await invoke('pay',{transactionId:t.transactionId,...bad},true);
 check('invalid tenders create no payment rows',count('pos_payment',`transaction_id='${t.transactionId}'`)===0);
 await invoke('pay',{transactionId:t.transactionId,paymentMethod:'Cash',amount:'200'});await invoke('complete',{transactionId:t.transactionId});check('cash change exact golden',tx(t.transactionId).status_id==='PtCompleted'&&Number(tx(t.transactionId).change_amount)===82,tx(t.transactionId));
 check('completed POS bill uses a business-day sequence distinct from invoice IDs',/^POS\/\d{8}\/\d{5}$/.test(tx(t.transactionId).transaction_number),tx(t.transactionId));
 await invoke('pay',{transactionId:t.transactionId,paymentMethod:'Cash',amount:'200'},true);await invoke('complete',{transactionId:t.transactionId},true);check('duplicate checkout writes one tender',count('pos_payment',`transaction_id='${t.transactionId}'`)===1);
 const idleSession=await open('POS_QA_A_TERM2'),idleCart=await cart(idleSession);await item(idleCart);await invoke('pay',{transactionId:idleCart.transactionId,paymentMethod:'Cash',amount:'50'});
 let clock=await post('PosQaAcceptance','idleClock',{sessionId:idleSession.sessionId});check('disposable idle clock backdated partial-tender session',clock.status()===200&&(await clock.json()).backdated===true);
 let idleResponse=await post('Terminal','closeIdleSession',{sessionId:idleSession.sessionId});let idleBody=await idleResponse.json();check('idle close refuses an unfinished paid cart',idleResponse.status()===200&&idleBody.closed===false&&count('pos_session',`session_id='${idleSession.sessionId}' AND status_id='PsOpen'`)===1&&count('pos_payment',`transaction_id='${idleCart.transactionId}'`)===1,idleBody);
 await invoke('pay',{transactionId:idleCart.transactionId,paymentMethod:'Cash',amount:'68'});await invoke('complete',{transactionId:idleCart.transactionId});
 clock=await post('PosQaAcceptance','idleClock',{sessionId:idleSession.sessionId});check('completed sale can become idle in disposable runtime',clock.status()===200&&(await clock.json()).backdated===true);
 await post('Terminal','closeIdleSession',{sessionId:idleSession.sessionId},foreign);check('foreign shop cannot close another shops idle session',count('pos_session',`session_id='${idleSession.sessionId}' AND status_id='PsOpen'`)===1);
 idleResponse=await post('Terminal','closeIdleSession',{sessionId:idleSession.sessionId});idleBody=await idleResponse.json();
 const unverified=rows('pos_session',`session_id='${idleSession.sessionId}'`)[0];
 check('idle completed-sale session closes without a fabricated cash count',idleResponse.status()===200&&idleBody.closed===true&&unverified.status_id==='PsClosed'&&unverified.close_reason==='IdleUnverifiedCash'&&unverified.closing_cash===null&&unverified.expected_cash===null&&unverified.cash_difference===null&&Number(unverified.total_sales)===118&&tx(idleCart.transactionId).status_id==='PtCompleted'&&count('pos_payment',`transaction_id='${idleCart.transactionId}'`)===2,{session:unverified,bill:tx(idleCart.transactionId)});
 const reopened=await open('POS_QA_A_TERM2');check('idle closure releases the terminal for a new shift',count('pos_session',`session_id='${reopened.sessionId}' AND status_id='PsOpen'`)===1);await invoke('close',{sessionId:reopened.sessionId,closingCash:'100'});
 const idlePage=await a.c.newPage();await idlePage.goto(`${base}/apps/zenith/pos/EditSession?sessionId=${idleSession.sessionId}`,{waitUntil:'networkidle'});check('closed idle session offers a cash review action',await idlePage.locator('#ReviewIdleCashDialog-button').isVisible()&&(await idlePage.locator('body').innerText()).includes('Cash not counted'));
 const qIdlePage=await a.c.newPage();await qIdlePage.goto(`${base}/qapps/zenith/pos/EditSession?sessionId=${idleSession.sessionId}`,{waitUntil:'networkidle'});check('Quasar session detail offers later cash review',await qIdlePage.locator('body').innerText().then(s=>s.includes('Review Cash Count')));await qIdlePage.close();
 await post('EditSession','reviewIdleCash',{sessionId:idleSession.sessionId,closingCash:'215'},foreign);check('foreign shop cannot review another shops drawer',rows('pos_session',`session_id='${idleSession.sessionId}'`)[0].closing_cash===null);
 await post('EditSession','reviewIdleCash',{sessionId:idleSession.sessionId,closingCash:'-1'});check('negative cash review leaves the count unverified',rows('pos_session',`session_id='${idleSession.sessionId}'`)[0].closing_cash===null);
 await idlePage.locator('#ReviewIdleCashDialog-button').click();await idlePage.locator('#ReviewIdleCashForm_closingCash').fill('215');await Promise.all([idlePage.waitForResponse(r=>r.url().includes('/reviewIdleCash')),idlePage.locator('#ReviewIdleCashForm_submitButton').click()]);await idlePage.waitForLoadState('networkidle');
 const reviewed=rows('pos_session',`session_id='${idleSession.sessionId}'`)[0];check('later cash review records actual, expected and difference once',reviewed.close_reason==='IdleReviewed'&&Number(reviewed.closing_cash)===215&&Number(reviewed.expected_cash)===218&&Number(reviewed.cash_difference)===-3&&!!reviewed.cash_reviewed_by_party_id&&!!reviewed.cash_reviewed_date&&tx(idleCart.transactionId).transaction_number,{reviewed});
 await post('EditSession','reviewIdleCash',{sessionId:idleSession.sessionId,closingCash:'218'});check('cash review cannot silently overwrite the recorded count',Number(rows('pos_session',`session_id='${idleSession.sessionId}'`)[0].closing_cash)===215);await idlePage.close();
 const cashSession=await open('POS_QA_A_TERM2');await invoke('cashEntry',{sessionId:cashSession.sessionId,entryType:'CashIn',amount:'10'});const sameCashSession=await open('POS_QA_A_TERM2');check('the cashier resumes the drawer with its recorded cash movement',sameCashSession.sessionId===cashSession.sessionId&&count('pos_session',`session_id='${cashSession.sessionId}' AND status_id='PsOpen'`)===1);await invoke('close',{sessionId:cashSession.sessionId,closingCash:'110'});
 const refundSession=await open('POS_QA_A_TERM2');const ret=await invoke('returnCreate',{sessionId:refundSession.sessionId,originalTransactionId:t.transactionId,refundMethod:'Cash',items:JSON.stringify([{productId:'POS_QA_A_P18',quantity:1,unitPrice:100}])});await invoke('returnComplete',{returnId:ret.returnId});const sameRefundSession=await open('POS_QA_A_TERM2');check('the cashier resumes the drawer with its completed return',sameRefundSession.sessionId===refundSession.sessionId&&count('pos_session',`session_id='${refundSession.sessionId}' AND status_id='PsOpen'`)===1);clock=await post('PosQaAcceptance','idleClock',{sessionId:refundSession.sessionId});check('disposable return session can become idle',clock.status()===200&&(await clock.json()).backdated===true);idleResponse=await post('Terminal','closeIdleSession',{sessionId:refundSession.sessionId});idleBody=await idleResponse.json();check('idle close leaves cash-refund session for manual reconciliation',idleBody.closed===false&&count('pos_session',`session_id='${refundSession.sessionId}' AND status_id='PsOpen'`)===1,idleBody);await invoke('close',{sessionId:refundSession.sessionId,closingCash:'100'});
 const d=await cart(s);discountedTx=d;await item(d,{quantity:'10',discountPercent:'10'});await invoke('pay',{transactionId:d.transactionId,paymentMethod:'Cash',amount:'1062'});await invoke('complete',{transactionId:d.transactionId});const sync=await invoke('sync',{transactionId:d.transactionId});const invoice=rows('invoice',`invoice_id='${sync.invoiceId}'`)[0];check('discounted POS invoice mirrors 1062 inclusive total: 900 taxable + 162 GST',Number(invoice.invoice_total)===1062&&Number(invoice.unpaid_total)===1062&&Number(invoice.total_taxable_amount)===900&&Number(invoice.total_tax_amount)===162,invoice);check('POS bill and GST invoice numbers remain separate',invoice.gst_invoice_number!==tx(d.transactionId).transaction_number&&invoice.gst_invoice_number===invoice.custom_invoice_number&&invoice.gst_invoice_number.startsWith('INV/'),{bill:tx(d.transactionId).transaction_number,invoice:invoice.gst_invoice_number});const again=await invoke('sync',{transactionId:d.transactionId});check('invoice sync idempotent',again.invoiceId===sync.invoiceId&&again.skipped==='already_synced',again);
 const pdf=await a.c.request.get(base+'/fop/apps/zenith/sales/InvoicePrint?invoiceId='+sync.invoiceId);check('discounted synced invoice PDF renders',pdf.status()===200&&(pdf.headers()['content-type']||'').includes('pdf'),{status:pdf.status(),type:pdf.headers()['content-type']});fs.writeFileSync(path.join(out,'discounted-invoice.pdf'),await pdf.body());const receiptPdf=await a.c.request.get(base+'/fop/apps/zenith/pos/ReceiptPdf?transactionId='+d.transactionId);check('POS receipt PDF renders',receiptPdf.status()===200&&(receiptPdf.headers()['content-type']||'').includes('pdf'),{status:receiptPdf.status()});fs.writeFileSync(path.join(out,'discounted-receipt.pdf'),await receiptPdf.body());
 const split=await cart(s);await item(split);await invoke('pay',{transactionId:split.transactionId,paymentMethod:'Cash',amount:'60'});await invoke('pay',{transactionId:split.transactionId,paymentMethod:'Card',amount:'58'});await invoke('complete',{transactionId:split.transactionId});check('split tender exactly reconciles',Number(tx(split.transactionId).paid_amount)===118&&Number(tx(split.transactionId).change_amount)===0,tx(split.transactionId));
 const credit=await cart(s);await item(credit);await invoke('credit',{transactionId:credit.transactionId,customerName:'Synthetic Credit',customerPhone:'0000000000',customerPartyId:await require('./saved-credit-customer.cjs')({invoke,q},'Synthetic Credit','0000000000')});await invoke('settle',{transactionId:credit.transactionId,paymentMethod:'Cash',amount:'50'});check('partial credit retains 68 due',tx(credit.transactionId).is_credit==='Y'&&Number(tx(credit.transactionId).paid_amount)===50,tx(credit.transactionId));await invoke('settle',{transactionId:credit.transactionId,paymentMethod:'UPI',amount:'68'});check('full credit settles once and remains in credit history',tx(credit.transactionId).is_credit==='Y'&&Number(tx(credit.transactionId).paid_amount)===118,tx(credit.transactionId));await invoke('settle',{transactionId:credit.transactionId,paymentMethod:'UPI',amount:'68'},true);
 const modes=await cart(s);await item(modes,{salesModeId:'WHOLESALE'});check('wholesale fixed price golden',Number(tx(modes.transactionId).subtotal)===90&&Number(tx(modes.transactionId).payable_amount)===106,tx(modes.transactionId));await invoke('add',{transactionId:modes.transactionId,productId:'POS_QA_A_NOWS',quantity:'1',salesModeId:'WHOLESALE'});check('wholesale inherits MRP without a fixed price override',Number(tx(modes.transactionId).subtotal)===140);await invoke('void',{transactionId:modes.transactionId});check('void does not consume bill number',!tx(modes.transactionId).transaction_number&&tx(modes.transactionId).status_id==='PtVoided');
 const modeCreate=await post('SalesMode','createMode',{modeName:'Disposable Special',modeCode:'QASPCL',priceSource:'PpsFixedProduct',isTaxInclusive:'N',requireCustomer:'N'});
 const customMode=rows('pos_sales_mode',"organization_party_id='POS_QA_A' AND mode_code='QASPCL'")[0];
 check('created sales mode is persisted for the active shop',modeCreate.status()<400&&!!customMode&&customMode.is_active==='Y',{status:modeCreate.status(),mode:customMode});
 const customId=customMode.sales_mode_id;
 check('new mode is assigned immediately to this shops active terminals',count('pos_terminal_sales_mode',`sales_mode_id='${customId}' AND terminal_id='POS_QA_A_TERM1'`)===1&&count('pos_terminal_sales_mode',`sales_mode_id='${customId}' AND terminal_id='POS_QA_B_TERM1'`)===0);
 const getArchive=await a.c.request.get(`${base}/apps/zenith/pos/SalesMode/deleteMode?salesModeId=${customId}`,{maxRedirects:0});check('GET cannot archive a sales mode',count('pos_sales_mode',`sales_mode_id='${customId}' AND is_active='Y'`)===1,{status:getArchive.status()});
 check('first assignment preserves existing Wholesale choice',count('pos_terminal_sales_mode',"terminal_id='POS_QA_A_TERM1' AND sales_mode_id='WHOLESALE' AND is_active='Y'")===1);
 await post('SalesMode','createMode',{modeName:'Unsupported markup',modeCode:'QAMARK',priceSource:'PpsMarkupList'});check('unimplemented price source cannot create a misleading mode',count('pos_sales_mode',"mode_code='QAMARK'")===0);
 await post('SalesMode','createMode',{modeName:'Duplicate wholesale',modeCode:'WSL',priceSource:'PpsMrp'});check('shop mode cannot reuse shared Wholesale code',count('pos_sales_mode',"mode_code='WSL' AND organization_party_id='POS_QA_A'")===0);
 let displayModeName='Disposable Special';
 for(const shell of ['apps','qapps']){
  const modePage=await a.c.newPage();await modePage.goto(`${base}/${shell}/zenith/pos/SalesMode`,{waitUntil:'networkidle'});
  const card=modePage.locator('.smode-tile').filter({hasText:displayModeName});
  check(shell+' custom mode appears in active cards',await card.count()===1);
  check(shell+' Delete is visible without opening Customize',await card.locator('.smode-tile-actions > form .smode-delete').isVisible());
  check(shell+' default Retail retains its delete protection',await modePage.locator('.smode-tile').filter({hasText:'Standard retail'}).locator('.smode-tile-actions .smode-delete').isDisabled());
  await card.locator('.smode-menu summary').click();
  check(shell+' Customize retains Rename beside visible Delete',await card.getByRole('button',{name:/Rename/}).isVisible()&&await card.getByRole('button',{name:/Delete/}).isVisible());
  await card.getByRole('button',{name:/Rename/}).click();
  check(shell+' Rename opens the editor',await card.locator('dialog:not(.smode-shop-dialog)').isVisible());
  const nextName='Disposable Special '+shell;
  await card.locator('dialog:not(.smode-shop-dialog) [name=modeName]').fill(nextName);
  await card.locator('dialog:not(.smode-shop-dialog) button[type=submit]').click();await modePage.waitForLoadState('networkidle');
  check(shell+' Rename persists for this shop',rows('pos_sales_mode',`sales_mode_id='${customId}'`)[0].mode_name===nextName);
  displayModeName=nextName;await modePage.close();
 }
 const foreignModePage=await foreign.c.request.get(base+'/apps/zenith/pos/SalesMode');check('foreign shop cannot see custom sales mode',!(await foreignModePage.text()).includes('Disposable Special'));
 const pricePage=await a.c.request.get(`${base}/apps/zenith/pos/ProductPricing?modeIds=${customId}`);const priceHtml=await pricePage.text();
 // Other modes are cached as hidden columns for in-place selection. Only the
 // requested custom-mode header may be initially shown; cached prices stay disabled.
 const shownModeHeaders=(priceHtml.match(/<th\b[^>]*data-pp-mode="[^"]+"[^>]*>/g)||[]).filter(tag=>!(/\bhidden\b/.test(tag)));
 check('new fixed mode is selectable as the only product pricing column',pricePage.status()===200&&priceHtml.includes(displayModeName+' Price')&&shownModeHeaders.length===1&&shownModeHeaders[0].includes(`data-pp-mode="${customId}"`),{status:pricePage.status(),shownModeHeaders});
 const priceSave=await post('ProductPricing','savePrices',{productId:'POS_QA_A_P18',modePricesJson:JSON.stringify({[customId]:'80'}),modeThresholdsJson:'{}'});const priceResult=await priceSave.json();check('custom mode price persists without changing hidden Wholesale',priceResult.success&&count('pos_product_mode_price',`product_id='POS_QA_A_P18' AND sales_mode_id='${customId}' AND price=80`)===1&&count('pos_product_mode_price',"product_id='POS_QA_A_P18' AND sales_mode_id='WHOLESALE' AND price=90")===1,priceResult);
 const customCart=await cart(s);await item(customCart,{salesModeId:customId});check('custom mode bills its own product price',Number(tx(customCart.transactionId).subtotal)===80,tx(customCart.transactionId));await post('SalesMode','deleteMode',{salesModeId:customId});check('mixed-mode open cart prevents archiving its line mode',count('pos_sales_mode',`sales_mode_id='${customId}' AND is_active='Y'`)===1);const heldMode=await invoke('hold',{transactionId:customCart.transactionId});await post('SalesMode','deleteMode',{salesModeId:customId});check('held cart prevents archiving its line mode',count('pos_sales_mode',`sales_mode_id='${customId}' AND is_active='Y'`)===1);await invoke('recall',{heldId:heldMode.heldId,sessionId:s.sessionId});await invoke('void',{transactionId:customCart.transactionId});
 await post('SalesMode','assignTerminal',{terminalId:'POS_QA_A_TERM1',salesModeId:customId});check('mode assignment persists for this shop',count('pos_terminal_sales_mode',`terminal_id='POS_QA_A_TERM1' AND sales_mode_id='${customId}'`)===1);
 await post('SalesMode','assignTerminal',{terminalId:'POS_QA_A_TERM1',salesModeId:customId},foreign);check('foreign shop cannot assign this terminal',count('pos_terminal_sales_mode',`terminal_id='POS_QA_A_TERM1' AND sales_mode_id='${customId}'`)===1);
 const getRemove=await a.c.request.get(`${base}/apps/zenith/pos/SalesMode/removeTerminal?terminalId=POS_QA_A_TERM1&salesModeId=${customId}`,{maxRedirects:0});check('GET cannot remove a terminal assignment',count('pos_terminal_sales_mode',`terminal_id='POS_QA_A_TERM1' AND sales_mode_id='${customId}'`)===1,{status:getRemove.status()});
 await post('SalesMode','saveOrgRule',{salesModeId:customId,requireCustomer:'N',minOrderAmount:'0'});check('shop order rule persists',count('pos_sales_mode_org_config',`organization_party_id='POS_QA_A' AND sales_mode_id='${customId}'`)===1);
 const getRuleDelete=await a.c.request.get(`${base}/apps/zenith/pos/SalesMode/deleteOrgRule?salesModeId=${customId}`,{maxRedirects:0});check('GET cannot delete a shop order rule',count('pos_sales_mode_org_config',`organization_party_id='POS_QA_A' AND sales_mode_id='${customId}'`)===1,{status:getRuleDelete.status()});
 await post('SalesMode','deleteOrgRule',{salesModeId:customId});check('POST deletes only this shops order rule',count('pos_sales_mode_org_config',`organization_party_id='POS_QA_A' AND sales_mode_id='${customId}'`)===0);
 const modeChoice=new RegExp(`Terminal/changeSalesMode\\?[^"\\s]*salesModeId=${customId}(?:[^0-9]|$)`);
 const assignedPage=await a.c.request.get(base+'/apps/zenith/pos/Terminal?sessionId='+s.sessionId);check('assigned mode is offered by terminal',modeChoice.test(await assignedPage.text()));
 await post('SalesMode','removeTerminal',{terminalId:'POS_QA_A_TERM1',salesModeId:customId});check('terminal assignment removal persists',count('pos_terminal_sales_mode',`terminal_id='POS_QA_A_TERM1' AND sales_mode_id='${customId}'`)===0);
 const archivePage=await a.c.newPage();await archivePage.goto(base+'/apps/zenith/pos/SalesMode',{waitUntil:'networkidle'});
 const archiveCard=archivePage.locator('.smode-tile').filter({hasText:displayModeName});await archiveCard.locator('.smode-menu summary').click();
 archivePage.once('dialog',dialog=>dialog.accept());await archiveCard.getByRole('button',{name:/Delete/}).click();await archivePage.waitForLoadState('networkidle');
 check('Visible Delete removes the entire owned card after redirect',await archivePage.locator('.smode-tile').filter({hasText:displayModeName}).count()===0);await archivePage.close();
 check('Visible Delete archives the owned definition and retains prices',count('pos_sales_mode',`sales_mode_id='${customId}' AND is_active='N'`)===1&&count('pos_product_mode_price',`sales_mode_id='${customId}'`)===1);
 const archivedPage=await a.c.request.get(base+'/apps/zenith/pos/Terminal?sessionId='+s.sessionId);check('archived custom mode absent from terminal choices',!modeChoice.test(await archivedPage.text()),{status:archivedPage.status()});
 const archivedCart=await cart(s);await invoke('add',{transactionId:archivedCart.transactionId,productId:'POS_QA_A_P18',quantity:'1',salesModeId:customId},true);await invoke('void',{transactionId:archivedCart.transactionId});
 await require('./verify-mode-deletion.cjs')({a,foreign,base,check,q,invoke,post,out,sessionId:s.sessionId,account});
 await require('./verify-discount-tax.cjs')({a,foreign,base,check,q,invoke,post,out});
 const taxMode=await cart(s);const taxLine=await item(taxMode,{taxOn:'N'});
 await invoke('mode',{transactionId:taxMode.transactionId,itemSeqId:taxLine.itemSeqId,salesModeId:'WHOLESALE',taxOn:'N'});
 check('tax-off mode switch stays tax-free with no GST detail',Number(tx(taxMode.transactionId).total_tax_amount)===0&&count('tax_line_detail',`reference_type='PosTransactionItem' AND reference_id='${taxMode.transactionId}'`)===0,tx(taxMode.transactionId));
 await invoke('reprice',{transactionId:taxMode.transactionId,salesModeId:'RETAIL',taxOn:'N'});
 check('tax-off whole-cart reprice stays tax-free',Number(tx(taxMode.transactionId).total_tax_amount)===0&&count('tax_line_detail',`reference_type='PosTransactionItem' AND reference_id='${taxMode.transactionId}'`)===0,tx(taxMode.transactionId));
 await invoke('reprice',{transactionId:taxMode.transactionId,salesModeId:'RETAIL',taxOn:'Y'});
 check('tax-on reprice restores exact line GST detail',Number(tx(taxMode.transactionId).total_tax_amount)===18&&Number(q(`SELECT coalesce(sum(tax_amount),0) AS n FROM tax_line_detail WHERE reference_type='PosTransactionItem' AND reference_id='${taxMode.transactionId}'`)[0].n)===18,tx(taxMode.transactionId));
 await invoke('void',{transactionId:taxMode.transactionId});
  await require('./verify-gst-state-resolution.cjs')({a,base,check,q,invoke,post,out});
  const legacyTaxCart=await cart(s);await item(legacyTaxCart,{taxOn:'N'});
  const legacySeed=await post('PosQaAcceptance','legacyCartStates',{transactionId:legacyTaxCart.transactionId});
  check('disposable legacy cart has blank supply states',legacySeed.status()===200&&!(tx(legacyTaxCart.transactionId).origin_region_geo_id)&&!(tx(legacyTaxCart.transactionId).destination_region_geo_id));
  const taxToggle=await post('Terminal','toggleTax',{transactionId:legacyTaxCart.transactionId,sessionId:s.sessionId,taxOn:'Y'});
  check('GST toggle repairs legacy supply states and records exact tax',taxToggle.status()>=300&&taxToggle.status()<400&&tx(legacyTaxCart.transactionId).origin_region_geo_id==='33'&&tx(legacyTaxCart.transactionId).destination_region_geo_id==='33'&&Number(tx(legacyTaxCart.transactionId).total_tax_amount)===18&&Number(q(`SELECT coalesce(sum(tax_amount),0) AS n FROM tax_line_detail WHERE reference_type='PosTransactionItem' AND reference_id='${legacyTaxCart.transactionId}'`)[0].n)===18,{status:taxToggle.status(),transaction:tx(legacyTaxCart.transactionId)});
  const taxOff=await post('Terminal','toggleTax',{transactionId:legacyTaxCart.transactionId,sessionId:s.sessionId,taxOn:'N'});
  check('GST off clears tax details without changing cart quantity',taxOff.status()>=300&&taxOff.status()<400&&Number(tx(legacyTaxCart.transactionId).total_tax_amount)===0&&count('tax_line_detail',`reference_type='PosTransactionItem' AND reference_id='${legacyTaxCart.transactionId}'`)===0&&Number(rows('pos_transaction_item',`transaction_id='${legacyTaxCart.transactionId}'`)[0].quantity)===1);
  await invoke('void',{transactionId:legacyTaxCart.transactionId});
 const heldCart=await cart(s);await item(heldCart);const h=await invoke('hold',{transactionId:heldCart.transactionId,holdReason:'Disposable recall'});const recalled=await invoke('recall',{heldId:h.heldId,sessionId:s.sessionId});check('recall restores one line',count('pos_transaction_item',`transaction_id='${recalled.transactionId}'`)===1);await invoke('recall',{heldId:h.heldId,sessionId:s.sessionId},true);await invoke('void',{transactionId:recalled.transactionId});
 const bs=await open('POS_QA_B_TERM1',foreign);const bcart=await cart(bs,foreign);await item(bcart,{productId:'POS_QA_B_P18'},foreign);const before=JSON.stringify(tx(bcart.transactionId));
 for(const op of ['pay','complete','receipt','hold','void','sync'])await invoke(op,{transactionId:bcart.transactionId,paymentMethod:'Cash',amount:'118'},true);
 check('foreign transaction unchanged',JSON.stringify(tx(bcart.transactionId))===before);
 for(const shell of ['apps','qapps'])for(const screen of [`EditTransaction?transactionId=${bcart.transactionId}`,`EditSession?sessionId=${bs.sessionId}`]){const r=await a.c.request.get(`${base}/${shell}/zenith/pos/${screen}`);check(shell+' foreign detail denied',r.status()===403,{screen,status:r.status()});}
 const deniedPdf=await a.c.request.get(base+'/fop/apps/zenith/pos/ReceiptPdf?transactionId='+bcart.transactionId);check('standalone receipt PDF denies foreign bill',deniedPdf.status()===403,{status:deniedPdf.status()});
 const badCsrf=await post('Terminal','ajaxCart',{action:'addItem',sessionId:s.sessionId,productId:'POS_QA_A_P18'},a,false);check('missing CSRF rejected',[401,403].includes(badCsrf.status()),{status:badCsrf.status()});
 const gift=await cart(s);await item(gift);await invoke('gift',{transactionId:gift.transactionId,cardNumber:'POS-QA-DEMO-GIFT',amount:'-1'},true);await invoke('points',{transactionId:gift.transactionId,customerPartyId:'POS_QA_A_CUST_INTER',pointsToRedeem:'-1'},true);await invoke('gift',{transactionId:gift.transactionId,cardNumber:'POS-QA-DEMO-GIFT',amount:'100'});check('gift tender equals actual 50 redemption, not requested 100',Number(tx(gift.transactionId).paid_amount)===50&&Number(rows('zenith_gift_card',"gift_card_id='POS_QA_A_GIFT'")[0].current_balance)===0);await invoke('pay',{transactionId:gift.transactionId,paymentMethod:'Card',amount:'68'});await invoke('complete',{transactionId:gift.transactionId});await invoke('handover',{fromSessionId:s.sessionId,toSessionId:bs.sessionId,actualCash:'100'},true);check('foreign shift handover writes nothing',count('pos_shift_handover',`from_session_id='${s.sessionId}'`)===0);
 const mixed=await cart(s);await item(mixed);await item(mixed,{productId:'POS_QA_A_P5'});check('mixed GST exact golden: 100 at 18 plus 200 at 5',Number(tx(mixed.transactionId).subtotal)===300&&Number(tx(mixed.transactionId).total_tax_amount)===28&&Number(tx(mixed.transactionId).payable_amount)===328,tx(mixed.transactionId));await invoke('void',{transactionId:mixed.transactionId});
 const round=await cart(s);await item(round,{unitPrice:'99.915254'});check('whole-rupee round-off reconciles payable',Number(tx(round.transactionId).payable_amount)===118&&Math.abs(Number(tx(round.transactionId).grand_total)+Number(tx(round.transactionId).round_off)-118)<0.00001,tx(round.transactionId));await invoke('void',{transactionId:round.transactionId});
 const qb=await cart(s);await item(qb,{productId:'POS_QA_A_BREAK',quantity:'5'});let qbl=rows('pos_transaction_item',`transaction_id='${qb.transactionId}'`)[0];check('configured quantity break selects wholesale',Number(qbl.unit_price)===90,{line:qbl});await invoke('void',{transactionId:qb.transactionId});
 const manual=await cart(s);await item(manual,{productId:'POS_QA_A_BREAK',quantity:'5',unitPrice:'80'});check('manual price is exempt from quantity break',Number(rows('pos_transaction_item',`transaction_id='${manual.transactionId}'`)[0].unit_price)===80);await invoke('void',{transactionId:manual.transactionId});
 const stock=await cart(s);const sl=await item(stock,{productId:'POS_QA_A_STOCK',quantity:'2'});await invoke('pay',{transactionId:stock.transactionId,paymentMethod:'Card',amount:'236'});await invoke('complete',{transactionId:stock.transactionId});await invoke('sync',{transactionId:stock.transactionId});check('tracked stock depleted exactly once at invoice sync',Number(q("SELECT sum(quantity_on_hand_total) AS qty FROM asset WHERE product_id='POS_QA_A_STOCK' AND owner_party_id='POS_QA_A'")[0].qty)===98);let sr=await post('Terminal','ajaxCart',{action:'amendBill',editTxId:stock.transactionId,editType:'QTY_CHANGE',editItemSeqId:sl.itemSeqId,newQty:'3',editReason:'Synthetic stock delta'});check('amendment applies only tracked-stock delta',sr.status()===200&&(await sr.json()).success&&Number(q("SELECT sum(quantity_on_hand_total) AS qty FROM asset WHERE product_id='POS_QA_A_STOCK' AND owner_party_id='POS_QA_A'")[0].qty)===97);
 // A fully discounted positive-price line may complete without creating a bogus zero payment.
 const free=await cart(s);await item(free,{productId:'POS_QA_A_P5',discountPercent:'100'});await invoke('approveFree',{transactionId:free.transactionId,reason:'Synthetic manager-approved free bill'});await invoke('pay',{transactionId:free.transactionId,paymentMethod:'Cash',amount:'0'});await invoke('complete',{transactionId:free.transactionId});check('free bill completes with a line and no payment',tx(free.transactionId).status_id==='PtCompleted'&&count('pos_payment',`transaction_id='${free.transactionId}'`)===0);
 const freeBillDashboard=await a.c.newPage();
 await freeBillDashboard.goto(base+'/apps/zenith/pos/Dashboard');
 const dashboardWithFreeBill=await freeBillDashboard.locator('.pos-dash-payment-list').count();
 await freeBillDashboard.close();
 check('POS Dashboard renders its payment breakdown with a completed bill that has no tender',dashboardWithFreeBill===1);
 const customerState=id=>JSON.stringify({header:tx(id),items:rows('pos_transaction_item',`transaction_id='${id}'`),tax:rows('tax_line_detail',`reference_id='${id}'`),tenders:rows('pos_payment',`transaction_id='${id}'`)});
 const blockedDestination=await cart(s);await item(blockedDestination,{unitPrice:'80',discountPercent:'10'});
 const blockedBefore=customerState(blockedDestination.transactionId);
 let gr=await post('Terminal','setCustomer',{transactionId:blockedDestination.transactionId,customerPartyId:'POS_QA_A_CUST_INTER',taxOn:'Y'});
 check('filled cart rejects a different customer tax destination without any row changes',gr.status()===200&&!(await gr.json()).success&&customerState(blockedDestination.transactionId)===blockedBefore);
 gr=await post('Terminal','setCustomer',{transactionId:blockedDestination.transactionId,customerPartyId:'POS_QA_A_CUST_SAME',taxOn:'N'});
 check('same-destination customer does not toggle or recompute existing tax',gr.status()===200&&(await gr.json()).success&&Number(tx(blockedDestination.transactionId).total_tax_amount)===12.96&&Number(tx(blockedDestination.transactionId).subtotal)===72);
 await invoke('pay',{transactionId:blockedDestination.transactionId,paymentMethod:'Card',amount:'10'});
 const tenderBefore=customerState(blockedDestination.transactionId);
 gr=await post('Terminal','setCustomer',{transactionId:blockedDestination.transactionId,customerPartyId:'POS_QA_A_CUST_INTER'});
 check('partial tender also blocks destination change and preserves money',gr.status()===200&&!(await gr.json()).success&&customerState(blockedDestination.transactionId)===tenderBefore);
 await invoke('pay',{transactionId:blockedDestination.transactionId,paymentMethod:'Card',amount:'75'});await invoke('complete',{transactionId:blockedDestination.transactionId});
 const gst=await cart(s);gr=await post('Terminal','setCustomer',{transactionId:gst.transactionId,customerPartyId:'POS_QA_A_CUST_INTER',taxOn:'Y'});
 check('empty cart accepts an out-of-state customer before first item',gr.status()===200&&(await gr.json()).success&&tx(gst.transactionId).destination_region_geo_id==='27');
 await item(gst,{unitPrice:'80',discountPercent:'10'});let td=rows('tax_line_detail',`reference_id='${gst.transactionId}'`);
 check('new interstate line calculates IGST without a customer-change recompute',td.some(x=>/IGST/.test(x.tax_name))&&Number(tx(gst.transactionId).subtotal)===72&&Number(rows('pos_transaction_item',`transaction_id='${gst.transactionId}'`)[0].unit_price)===80);
 const clearBefore=customerState(gst.transactionId);gr=await post('Terminal','clearCustomer',{transactionId:gst.transactionId,taxOn:'N'});
 check('clearing interstate customer on a filled cart preserves all rows',gr.status()===200&&!(await gr.json()).success&&customerState(gst.transactionId)===clearBefore);await invoke('void',{transactionId:gst.transactionId});
 const clearEmpty=await cart(s);await post('Terminal','setCustomer',{transactionId:clearEmpty.transactionId,customerPartyId:'POS_QA_A_CUST_INTER'});
 gr=await post('Terminal','clearCustomer',{transactionId:clearEmpty.transactionId});check('empty cart can clear customer before any figures exist',gr.status()===200&&(await gr.json()).success&&tx(clearEmpty.transactionId).destination_region_geo_id==='33');await invoke('void',{transactionId:clearEmpty.transactionId});
 const carry=await cart(s);await post('Terminal','setCustomer',{transactionId:carry.transactionId,customerPartyId:'POS_QA_A_CUST_INTER',taxOn:'N'});await item(carry,{unitPrice:'80',taxOn:'N',salesModeId:'WHOLESALE'});
 const snapshot=JSON.stringify(rows('pos_transaction_item',`transaction_id='${carry.transactionId}'`));const hh=await invoke('hold',{transactionId:carry.transactionId});const rr=await invoke('recall',{heldId:hh.heldId,sessionId:s.sessionId});check('hold recall preserves original cart, manual price, mode, customer and tax-off',rr.transactionId===carry.transactionId&&JSON.stringify(rows('pos_transaction_item',`transaction_id='${carry.transactionId}'`))===snapshot&&tx(carry.transactionId).customer_party_id==='POS_QA_A_CUST_INTER'&&Number(tx(carry.transactionId).total_tax_amount)===0);await invoke('void',{transactionId:rr.transactionId});
 const durableS=await open('POS_QA_A_TERM2'),durable=await cart(durableS);await item(durable);await invoke('pay',{transactionId:durable.transactionId,paymentMethod:'Card',amount:'50'});check('the cashier can resume a session with a partial tender',(await open('POS_QA_A_TERM2')).sessionId===durableS.sessionId);await invoke('close',{sessionId:durableS.sessionId,closingCash:'100'},true);await invoke('void',{transactionId:durable.transactionId},true);const durableBefore=JSON.stringify(tx(durable.transactionId));const resumedTender=await a.c.request.get(base+'/apps/zenith/pos/Terminal?sessionId='+durableS.sessionId+'&freshSale=Y&taxOn=N');check('reopening a partly paid bill preserves the saved total and GST',resumedTender.status()===200&&(await resumedTender.text()).includes('Tax: On')&&JSON.stringify(tx(durable.transactionId))===durableBefore&&Number(tx(durable.transactionId).payable_amount)===118&&Number(tx(durable.transactionId).total_tax_amount)===18);check('session boundaries retain recorded partial tender',count('pos_payment',`transaction_id='${durable.transactionId}'`)===1&&Number(tx(durable.transactionId).paid_amount)===50&&tx(durable.transactionId).status_id==='PtCreated');await invoke('pay',{transactionId:durable.transactionId,paymentMethod:'Card',amount:'100'},true);check('noncash over-tender rejected before insert',count('pos_payment',`transaction_id='${durable.transactionId}'`)===1);await invoke('pay',{transactionId:durable.transactionId,paymentMethod:'Card',amount:'68'});await invoke('complete',{transactionId:durable.transactionId});await invoke('close',{sessionId:durableS.sessionId,closingCash:'100'});
 const untouched=await cart(s);await item(untouched,{taxOn:'N'});const unchanged=JSON.stringify(tx(untouched.transactionId));const sale={offlineId:'POS-QA-OFFLINE-1',organizationPartyId:'POS_QA_A',terminalId:'POS_QA_A_TERM1',sessionId:s.sessionId,items:[{productId:'POS_QA_A_P18',qty:1,price:100}],total:100,taxOn:'N',paymentMethod:'Card'};let off=await invoke('offline',{terminalId:'POS_QA_A_TERM1',transactions:JSON.stringify([JSON.stringify({...sale,offlineId:'POS-QA-OFFLINE-BAD',items:[{qty:0,price:100}]}),JSON.stringify(sale)])});check('offline batch commits valid sale independently and acknowledges only that id',off.syncedCount===1&&off.failedCount===1&&off.syncedIds?.[0]===sale.offlineId,off);check('offline replay never appends to or completes interactive cart',JSON.stringify(tx(untouched.transactionId))===unchanged&&count('pos_transaction_item',`transaction_id='${untouched.transactionId}'`)===1);const offlineCount=count('pos_offline_transaction',"status_id='OtSynced'");off=await invoke('offline',{terminalId:'POS_QA_A_TERM1',transactions:JSON.stringify([JSON.stringify(sale)])});check('offline retry acknowledges without another bill',off.syncedCount===1&&count('pos_offline_transaction',"status_id='OtSynced'")===offlineCount,off);const ownBefore=count('pos_transaction',"organization_party_id='POS_QA_A'");off=await invoke('offline',{terminalId:'POS_QA_A_TERM1',transactions:JSON.stringify([JSON.stringify({...sale,offlineId:'POS-QA-OFFLINE-WRONG-TOTAL',total:999}),JSON.stringify({...sale,offlineId:'POS-QA-OFFLINE-FOREIGN',terminalId:'POS_QA_B_TERM1'})])});check('mismatched money and foreign payload stay unacknowledged and roll back',off.syncedCount===0&&off.failedCount===2&&count('pos_transaction',"organization_party_id='POS_QA_A'")===ownBefore,off);await invoke('void',{transactionId:untouched.transactionId});
 // Concurrent terminal completions retain one consecutive org series.
 const cs=await open('POS_QA_A_TERM2'),ca=await cart(s),cb=await cart(cs);await item(ca);await item(cb);await invoke('pay',{transactionId:ca.transactionId,paymentMethod:'Card',amount:'118'});await invoke('pay',{transactionId:cb.transactionId,paymentMethod:'UPI',amount:'118'});await Promise.all([invoke('complete',{transactionId:ca.transactionId}),invoke('complete',{transactionId:cb.transactionId})]);const nums=[tx(ca.transactionId).transaction_number,tx(cb.transactionId).transaction_number].map(x=>Number(x.split('/').pop())).sort((a,b)=>a-b);check('concurrent completions mint distinct consecutive numbers',nums[1]-nums[0]===1,nums);await invoke('close',{sessionId:cs.sessionId,closingCash:'100'});
 // Only disposable issued bills are amended; no production bill is touched.
 const am=await invoke('sync',{transactionId:ca.transactionId}),al=rows('pos_transaction_item',`transaction_id='${ca.transactionId}'`)[0];const num=tx(ca.transactionId).transaction_number;
 let ar=await post('Terminal','ajaxCart',{action:'amendBill',editTxId:ca.transactionId,editType:'PRICE_CHANGE',editItemSeqId:al.item_seq_id,newPrice:'-1',editReason:'Synthetic validation'});check('negative amendment price rejected without altering issued test bill',ar.status()===200&&!(await ar.json()).success&&Number(tx(ca.transactionId).payable_amount)===118);
 ar=await post('Terminal','ajaxCart',{action:'amendBill',editTxId:ca.transactionId,editType:'QTY_CHANGE',editItemSeqId:al.item_seq_id,newQty:'2',editReason:'Synthetic quantity amendment'});const ab=await ar.json();const ai=rows('invoice',`invoice_id='${am.invoiceId}'`)[0],atd=rows('tax_line_detail',`reference_type='InvoiceItem' AND reference_id='${am.invoiceId}'`);check('amendment preserves number and updates linked invoice total plus historical GST detail',ar.status()===200&&ab.success&&tx(ca.transactionId).transaction_number===num&&Number(ai.invoice_total)===236&&Number(ai.total_tax_amount)===36&&atd.reduce((n,x)=>n+Number(x.tax_amount),0)===36&&count('pos_transaction_amendment',`transaction_id='${ca.transactionId}'`)===1,{response:ab,invoice:ai,tax:atd});
  const editState=()=>JSON.stringify({bill:tx(ca.transactionId),items:rows('pos_transaction_item',`transaction_id='${ca.transactionId}'`),tax:rows('tax_line_detail',`reference_type='PosTransactionItem' AND reference_id='${ca.transactionId}'`),audit:rows('pos_transaction_amendment',`transaction_id='${ca.transactionId}'`)});
 const beforeBatch=editState();
 ar=await post('Terminal','ajaxCart',{action:'amendBill',editTxId:ca.transactionId,editReason:' ',editOps:JSON.stringify([{type:'PRICE_CHANGE',seq:al.item_seq_id,newPrice:'90'}])});
 check('bill edit requires a reason without writing any figure',ar.status()===200&&!(await ar.json()).success&&editState()===beforeBatch);
 ar=await post('Terminal','ajaxCart',{action:'amendBill',editTxId:ca.transactionId,editReason:'Synthetic rejected batch',editOps:JSON.stringify([{type:'PRICE_CHANGE',seq:al.item_seq_id,newPrice:'90'},{type:'ITEM_ADDED',productId:'POS_QA_B_P18',addQty:'1',newPrice:'55'}])});
 check('a foreign product rejects the entire batch before any price change',ar.status()===200&&!(await ar.json()).success&&editState()===beforeBatch);
 ar=await post('Terminal','ajaxCart',{action:'amendBill',editTxId:ca.transactionId,editReason:'Synthetic revised bill',editOps:JSON.stringify([{type:'PRICE_CHANGE',seq:al.item_seq_id,newPrice:'90'},{type:'ITEM_ADDED',productId:'POS_QA_A_P5',addQty:'1',newPrice:'55'}])});
 const revised=await ar.json(),revisedTx=tx(ca.transactionId),revisedInv=rows('invoice',`invoice_id='${am.invoiceId}'`)[0],revisedItems=rows('pos_transaction_item',`transaction_id='${ca.transactionId}'`),revisedTax=rows('tax_line_detail',`reference_type='PosTransactionItem' AND reference_id='${ca.transactionId}'`);
 const added=revisedItems.find(x=>x.product_id==='POS_QA_A_P5');
 check('one reasoned save atomically changes price and adds a custom-price product on the same bill',ar.status()===200&&revised.success&&revisedTx.transaction_number===num&&Number(added?.unit_price)===55&&revisedItems.length===2&&count('pos_transaction_amendment',`transaction_id='${ca.transactionId}'`)===3&&rows('pos_transaction_amendment',`transaction_id='${ca.transactionId}'`).filter(x=>x.reason==='Synthetic revised bill').length===2,{response:revised,items:revisedItems});
 check('added product tax detail and linked invoice match revised billed figures',revisedTax.some(x=>x.reference_seq_id===added.item_seq_id)&&Math.abs(revisedTax.reduce((n,x)=>n+Number(x.tax_amount),0)-Number(revisedTx.total_tax_amount))<0.01&&Number(revisedInv.invoice_total)===Number(revisedTx.grand_total)&&Number(revisedInv.total_tax_amount)===Number(revisedTx.total_tax_amount),{bill:revisedTx,invoice:revisedInv,tax:revisedTax});
 ar=await post('Terminal','ajaxCart',{action:'amendBill',editTxId:ca.transactionId,editReason:'Synthetic item removal',editOps:JSON.stringify([{type:'ITEM_REMOVED',seq:added.item_seq_id}])});
 const removed=await ar.json();
 check('removing a billed product clears its POS and invoice tax detail',ar.status()===200&&removed.success&&count('pos_transaction_item',`transaction_id='${ca.transactionId}' AND item_seq_id='${added.item_seq_id}'`)===0&&count('tax_line_detail',`reference_type='PosTransactionItem' AND reference_id='${ca.transactionId}' AND reference_seq_id='${added.item_seq_id}'`)===0&&Number(rows('invoice',`invoice_id='${am.invoiceId}'`)[0].invoice_total)===Number(tx(ca.transactionId).grand_total));
 await p.goto(base+'/apps/zenith/pos/Terminal?sessionId='+s.sessionId,{waitUntil:'networkidle'});
 await p.evaluate(bill=>window.posOpenCartEditor(bill),removed.bill);
 await p.locator('#ced-rows .ced-price').first().fill('85');
 await p.locator('#ced-rows .ced-price').first().dispatchEvent('change');
 await p.locator('#ced-save').click();
 check('bill editor asks for the reason after Save is selected',await p.locator('#ced-reason-dialog').isVisible()&&count('pos_transaction_amendment',`transaction_id='${ca.transactionId}'`)===4);
 await p.locator('#ced-reason-confirm').click();
 check('empty reason blocks browser submission',await p.locator('#ced-reason-error').innerText()==='Enter a reason before saving this bill.'&&count('pos_transaction_amendment',`transaction_id='${ca.transactionId}'`)===4);
 await p.locator('#ced-reason-cancel').click();p.once('dialog',dialog=>dialog.accept());await p.locator('#ced-cancel').click();
 const ip=await invoke('importProduct',{sku:'POS_QA_A_IMPORT',productName:'Synthetic imported POS item',listPrice:'20',unit:'kg'});const ip2=await invoke('importProduct',{sku:'POS_QA_A_IMPORT',productName:'Synthetic updated POS item',listPrice:'25',unit:'kg'});check('product import upserts within tenant with metric unit',ip.productId===ip2.productId&&rows('product',`product_id='${ip.productId}'`)[0].owner_party_id==='POS_QA_A'&&rows('product',`product_id='${ip.productId}'`)[0].amount_uom_id==='WT_kg');const importPrices=()=>rows('product_price',`product_id='${ip.productId}' AND vendor_party_id='POS_QA_A'`).sort((x,y)=>x.product_price_id.localeCompare(y.product_price_id));
 const importedProduct=rows('product',`product_id='${ip.productId}'`)[0],importedPriceRows=importPrices();
 check('ListPrice import saves Selling Price without inventing MRP',importedProduct.mrp_amount==null&&importedPriceRows.some(x=>x.price_type_enum_id==='PptList'&&Number(x.price)===25));
 const importedBefore=JSON.stringify({product:importedProduct,prices:importedPriceRows});
 await invoke('importProduct',{sku:'POS_QA_A_IMPORT',productName:'Rejected negative',listPrice:'-1'},true);
 check('negative imported price leaves product and Selling Price unchanged',importedBefore===JSON.stringify({product:rows('product',`product_id='${ip.productId}'`)[0],prices:importPrices()}));const scale=await invoke('scale',{terminalId:'POS_QA_A_TERM1',connectionType:'Serial',portName:'QA-NO-HARDWARE',baudRate:'9600'});check('scale config returns persisted identifier',!!scale.weighingScaleConfigId&&count('weighing_scale_config',`scale_config_id='${scale.weighingScaleConfigId}' AND terminal_id='POS_QA_A_TERM1'`)===1);await invoke('scale',{terminalId:'POS_QA_B_TERM1',connectionType:'Serial'},true);
 // Cash Entry UI posts, not just helper service calls, link cash to the selected drawer.
 for(const entry of [{entryType:'CashIn',amount:'10'},{entryType:'CashOut',amount:'5'}]){let r=await post('CashEntry',entry.entryType==='CashIn'?'addCashIn':'addCashOut',{sessionId:s.sessionId,reason:'Synthetic drawer test',...entry});check('Cash Entry transition accepts valid '+entry.entryType,[200,302,303].includes(r.status()),{status:r.status()});}
 check('cash entry rows link to drawer',count('pos_cash_entry',`session_id='${s.sessionId}'`)===2);
 for(const m of [{transactionTypeEnumId:'PcmFloatIn',amount:'50'},{transactionTypeEnumId:'PcmBankDrop',amount:'20'},{transactionTypeEnumId:'PcmSafeCount',amount:'999'}])await invoke('cash',{sessionId:s.sessionId,reason:'Disposable reconciliation',...m});
 await invoke('cash',{sessionId:s.sessionId,transactionTypeEnumId:'PcmFloatIn',amount:'-1'},true);await invoke('cash',{sessionId:s.sessionId,transactionTypeEnumId:'InventedMovement',amount:'1'},true);
 // 100 opening + 118 retail net + 1062 discounted cash + 60 split + 50 credit + 50 float - 20 bank drop.
 await invoke('close',{sessionId:s.sessionId,closingCash:'1425'});const session=rows('pos_session',`session_id='${s.sessionId}'`)[0];check('cash movements and actual cash-only tenders reconcile',Number(session.expected_cash)===1425&&Number(session.cash_difference)===0,session);await invoke('close',{sessionId:s.sessionId,closingCash:'1425'});
 await invoke('pay',{transactionId:bcart.transactionId,paymentMethod:'Card',amount:'118'},false,foreign);await invoke('complete',{transactionId:bcart.transactionId},false,foreign);const br=await invoke('receipt',{transactionId:bcart.transactionId},false,foreign);check('missing-own-template receipt never uses another tenant branding',!JSON.stringify(br).includes('Disposable POS QA A'),br);await foreign.p.goto(base+'/apps/zenith/pos/Terminal?lastCompletedId='+bcart.transactionId+'&sessionId='+bs.sessionId,{waitUntil:'networkidle'});check('terminal post-sale receipt snapshot never falls back to another tenant template',!(await foreign.p.evaluate(()=>[...document.scripts].some(s=>s.textContent.includes('Disposable POS QA A')))));await invoke('close',{sessionId:bs.sessionId,closingCash:'100'},false,foreign);
 }
 if(process.env.POS_QA_UI_ONLY!=='true'){
 // Rich terminal must be tested while billing, rather than only its no-session landing.
 const us=await open('POS_QA_A_TERM2'),uc=await cart(us);await require('./verify-billing-loading.cjs')({a,base,check,q,out,sessionId:us.sessionId,transactionId:uc.transactionId});await p.setViewportSize({width:1366,height:768});const searchRender=await p.goto(base+'/apps/zenith/pos/Terminal?sessionId='+us.sessionId+'&searchTerm=POS_QA_A_P18',{waitUntil:'networkidle'});check('server-rendered product search has its grid offset binding',await p.locator('.pos-product-grid').count()===1&&(await searchRender.text()).includes('Results for'));await p.goto(base+'/apps/zenith/pos/Terminal?sessionId='+us.sessionId,{waitUntil:'networkidle'});check('active terminal renders product grid, cart and one cart engine',await p.locator('#cartInlineAddForm').count()===1&&await p.locator('.pos-cart').count()>0&&await p.evaluate(()=>window.__posTermJsActive===true));
 let adds=0; const watch=req=>{if(req.method()==='POST'&&req.url().includes('/Terminal/ajaxCart')&&['addItem','scanAdd'].includes(new URLSearchParams(req.postData()||'').get('action')))adds++;};p.on('request',watch);
 await p.locator('#cartInlineSearch').fill('POS_QA_A_P18');
 // Even with visible suggestions, bare Enter must resolve this exact product identity.
 await p.locator('#cartSearchDropdown .cart-dd-item[data-pid="POS_QA_A_P18"]').waitFor({state:'visible',timeout:30000});
 const searchAdd=p.waitForResponse(r=>r.request().method()==='POST'&&r.url().includes('/Terminal/ajaxCart')&&new URLSearchParams(r.request().postData()||'').get('action')==='scanAdd');
 await p.locator('#cartInlineSearch').press('Enter');await searchAdd;
 await p.waitForFunction(()=>document.querySelector('#pos-side-item-count')?.innerText==='Subtotal (1 item)');check('search/Enter adds exactly one line at quantity one',adds===1&&Number(rows('pos_transaction_item',`transaction_id='${uc.transactionId}'`)[0]?.quantity)===1,{adds,items:rows('pos_transaction_item',`transaction_id='${uc.transactionId}'`)});check('search-added cart displays product name',await p.locator('.pos-cart').innerText().then(x=>x.includes('Disposable POS A P18')));check('side Bill Summary follows AJAX cart add',await p.locator('#pos-side-item-count').innerText()==='Subtotal (1 item)'&&await p.locator('#pos-side-subtotal').innerText()==='₹100.00');
  check('unissued cart shows the today count without a Last bill badge',await p.locator('#pos-bill-badge').count()===0&&/^\d+$/.test(await p.locator('#pos-today-bills').innerText())&&!tx(uc.transactionId).transaction_number);
  check('terminal has one search and no removed help or credit-history shortcuts',await p.locator('#cartInlineSearch').count()===1&&await p.locator('.pos-search-bar,#posHelpBtn_terminal,.nb-abtn--credit').count()===0);
  await p.locator('details.nb-modes summary').click();
  await p.locator('[data-pos-layout="advanced"]').click();
  check('advanced billing shows the product grid',await p.locator('.pos-product-grid').isVisible());
  check('advanced mode label and trash controls fit their columns',await p.locator('#cartScroll tbody tr').first().evaluate(row=>{const mode=row.querySelector('select'),trash=row.querySelector('.aj-rm');return mode&&mode.getBoundingClientRect().width>=104&&trash&&trash.getBoundingClientRect().right<=trash.closest('td').getBoundingClientRect().right+1;}));
  check('advanced cart uses reference headers and a visible inline scanner',await p.locator('.pos-cart-advanced-label').allTextContents().then(x=>x.join('|')==='Item|Amount (₹)')&&await p.locator('#cartInlineSearch').evaluate(e=>e.getBoundingClientRect().width>100&&getComputedStyle(e.closest('.pos-cart-search')).position==='relative'));
  await p.locator('.pos-cart .aj-mode').first().selectOption('WHOLESALE');await p.waitForFunction(()=>document.querySelector('.pos-cart .aj-mode')?.dataset.priceKind==='wholesale'&&document.querySelector('.pos-cart .aj-p')?.value==='90');
  check('Wholesale chip is orange without changing its saved price',await p.locator('.pos-cart .aj-mode').first().evaluate(e=>getComputedStyle(e).backgroundColor==='rgb(255, 243, 232)')&&Number(rows('pos_transaction_item',`transaction_id='${uc.transactionId}'`)[0]?.unit_price)===90);
  await p.locator('.pos-cart .aj-mode').first().selectOption('RETAIL');await p.waitForFunction(()=>document.querySelector('.pos-cart .aj-mode')?.dataset.priceKind==='retail'&&document.querySelector('.pos-cart .aj-p')?.value==='100');
  const cardBoxes=await p.locator('.pos-product-grid button[type="submit"]').evaluateAll(cards=>cards.slice(0,12).map(c=>{const r=c.getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,bottom:r.bottom};}));
  check('visible product grid cards never overlap',cardBoxes.length>1&&cardBoxes.every(b=>b.right>b.x&&b.bottom>b.y)&&cardBoxes.every((a,i)=>cardBoxes.every((b,j)=>i===j||a.right<=b.x+1||b.right<=a.x+1||a.bottom<=b.y+1||b.bottom<=a.y+1)),{cardBoxes});
  await p.screenshot({path:path.join(out,'terminal-bill-grid.png'),fullPage:false});
  await p.locator('details.nb-modes summary').click();
  await p.locator('[data-pos-layout="normal"]').click();
  // Delay a second add so the optimistic cart is visible while its write is still in flight.
  // A mode click must wait for that write, preserve the line, and apply the saved wholesale price.
  let delayedModeAdd=false;
  const delayModeAdd=async route=>{const req=route.request();if(req.method()==='POST'&&new URLSearchParams(req.postData()||'').get('action')==='addItem'&&!delayedModeAdd){delayedModeAdd=true;await new Promise(resolve=>setTimeout(resolve,900));}await route.continue();};
  await p.route('**/Terminal/ajaxCart',delayModeAdd);
  await p.evaluate(()=>window._posAjax('POS_QA_A_P18',100,'Disposable POS A P18'));
  await p.locator('details.nb-modes summary').click();
  await p.locator('.pos-header a[href*="changeSalesMode"]').filter({hasText:'Wholesale'}).click();
  await p.waitForFunction(()=>document.querySelector('#cartInlineAddForm [name="salesModeId"]')?.value==='WHOLESALE'&&document.querySelector('#pos-side-subtotal')?.textContent==='₹180.00');
  await p.unroute('**/Terminal/ajaxCart',delayModeAdd);
  let modeLine=rows('pos_transaction_item',`transaction_id='${uc.transactionId}'`)[0];
  check('mode switch during pending add preserves cart and applies wholesale price',delayedModeAdd&&count('pos_transaction_item',`transaction_id='${uc.transactionId}'`)===1&&Number(modeLine.quantity)===2&&Number(modeLine.unit_price)===90&&tx(uc.transactionId).sales_mode_id==='WHOLESALE'&&await p.locator('.pos-cart').innerText().then(x=>x.includes('Disposable POS A P18')),{modeLine,transaction:tx(uc.transactionId)});
  await p.locator('.pos-header a[href*="changeSalesMode"]').filter({hasText:'Retail'}).click();
  await p.waitForFunction(()=>document.querySelector('#cartInlineAddForm [name="salesModeId"]')?.value==='RETAIL'&&document.querySelector('#pos-side-subtotal')?.textContent==='₹200.00');
  modeLine=rows('pos_transaction_item',`transaction_id='${uc.transactionId}'`)[0];
  check('return to retail restores retail price without losing cart',Number(modeLine.quantity)===2&&Number(modeLine.unit_price)===100&&tx(uc.transactionId).sales_mode_id==='RETAIL',{modeLine,transaction:tx(uc.transactionId)});
  await p.locator('details.nb-modes summary').click();
  await p.locator('.pos-cart .aj-q[data-q="1"]').first().click();
  await p.waitForFunction(()=>document.querySelector('#pos-side-subtotal')?.textContent==='₹100.00');
  // The shared POS theme keeps this root scrollable even when desktop content fits without a scrollbar.
 for(const mode of ['normal','advanced']){await p.evaluate(m=>{if(document.body.classList.contains('pos-mode-normal')!==(m==='normal'))window.posToggleLayout();},mode);for(const width of [1920,1366,800,390,320]){await p.setViewportSize({width,height:768});await p.waitForTimeout(350);const g=await p.evaluate(()=>{const root=document.getElementById('pos-terminal-root'),cart=document.querySelector('#cartScroll'),header=document.querySelector('.nb-hrow'),row=document.querySelector('.nb-hrow');return {viewport:innerWidth,document:document.documentElement.scrollWidth,cartHeight:cart.getBoundingClientRect().height,headerHeight:header.getBoundingClientRect().height,rowHeight:row.getBoundingClientRect().height,headerBottom:header.getBoundingClientRect().bottom,actionTop:document.querySelector(".nb-actionbar").getBoundingClientRect().top,overflowY:getComputedStyle(root).overflowY,scrollHeight:root.scrollHeight,clientHeight:root.clientHeight};});const desktop=width>=1025;check('active '+mode+' billing '+width+'px retains cart and wrapped header',g.document<=width+2&&g.cartHeight>=(desktop?180:230)&&g.headerHeight>=g.rowHeight-2&&g.actionTop>=g.headerBottom-2&&['auto','scroll','hidden'].includes(g.overflowY),g);await p.locator('#cartScroll').scrollIntoViewIfNeeded();check('active '+mode+' cart '+width+'px reachable',await p.locator('#cartScroll').evaluate(e=>{const r=e.getBoundingClientRect(),root=document.getElementById('pos-terminal-root').getBoundingClientRect();return r.height>80&&r.top<root.bottom&&r.bottom>root.top;}));await p.screenshot({path:path.join(out,'active-terminal-'+mode+'-'+width+'.png'),fullPage:true});await p.locator('.pos-cash-btn').first().scrollIntoViewIfNeeded();check('active '+mode+' cash control '+width+'px reachable',await p.locator('.pos-cash-btn').first().evaluate(e=>{const r=e.getBoundingClientRect(),root=document.getElementById('pos-terminal-root').getBoundingClientRect();return r.height>20&&r.top>=root.top-2&&r.bottom<=root.bottom+2;}));if(mode==='advanced'&&width<768){const buttons=await p.locator('.pos-paywrap button').evaluateAll(es=>es.filter(e=>{const r=e.getBoundingClientRect();return r.height>0;}).map(e=>({width:e.getBoundingClientRect().width,text:e.textContent.trim(),right:e.getBoundingClientRect().right})));check('advanced mobile '+width+'px payment labels have readable width',buttons.length>=4&&buttons.every(e=>e.width>=100&&e.right<=width+2),{buttons});}await p.locator('#pos-terminal-root').evaluate(e=>e.scrollTop=0);}}await p.evaluate(()=>{if(!document.body.classList.contains('pos-mode-normal'))window.posToggleLayout();});check('fullscreen icon uses portable SVG',await p.locator('#fsBtnIcon svg').count()===1);await p.setViewportSize({width:1366,height:768});await p.locator('#cartInlineSearch').fill('POS_QA_A_XSS');await p.locator('#cartSearchDropdown .cart-dd-item[data-pid="POS_QA_A_XSS"]').waitFor({state:'visible',timeout:30000});await p.locator('#cartInlineSearch').press('Enter');await p.waitForFunction(()=>document.querySelector('.pos-cart')?.innerText.includes('<img'));check('active AJAX cart renders product markup literally',await p.locator('.pos-cart').innerText().then(x=>x.includes('<img'))&&await p.locator('.pos-cart img').count()===0&&!await p.evaluate(()=>window.posQaXss));await p.locator('.pos-cart tbody tr').filter({hasText:'POS_QA_A_XSS'}).locator('.aj-rm').click();await p.waitForTimeout(1500);check('side Bill Summary follows AJAX remove',await p.locator('#pos-side-item-count').innerText()==='Subtotal (1 item)'&&await p.locator('#pos-side-subtotal').innerText()==='₹100.00'&&count('pos_transaction_item',`transaction_id='${uc.transactionId}'`)===1);
 await p.locator('.pos-cash-btn').first().click();
 const cashProceed=p.locator('.pos-cash-confirm');
 await cashProceed.waitFor({state:'visible'}); // The catalog check must finish before the cash dialog opens.
 const cashGeometry=await cashProceed.evaluate(e=>{const r=e.getBoundingClientRect();return {top:r.top,bottom:r.bottom,viewport:innerHeight};});
 check('cash Proceed control stays visible above quick amounts',cashGeometry.bottom<=cashGeometry.viewport&&cashGeometry.top>=0,cashGeometry);
 await p.locator('.pos-cash-input').fill('100');check('cash Proceed enables for sufficient tender',await p.locator('.pos-cash-confirm').isEnabled());
 await p.locator('.pos-cash-cancel').click();
 // This assertion exercises browser markup; QZ routing is verified separately with a printer stub.
 await p.evaluate(()=>{window.qz=undefined;});
 const receiptSample=(await invoke('receipt',{transactionId:discountedTx.transactionId})).receipt;receiptSample.items[0].name='<img src=x onerror=window.posQaReceiptXss=1>';receiptSample.bill.customer=receiptSample.items[0].name;receiptSample.store.name=receiptSample.items[0].name;await p.evaluate(({id,data})=>window._posPrintReceipt(id,'QA-PRINT-ONLY','Y',true,data),{id:discountedTx.transactionId,data:receiptSample});await p.waitForFunction(()=>document.querySelector('#pos-receipt-frame')?.contentDocument?.body.innerText.includes('Subtotal'));const receiptDom=await p.evaluate(()=>{const f=document.querySelector('#pos-receipt-frame');return {text:f.contentDocument.body.innerText,images:f.contentDocument.querySelectorAll('img').length,executed:!!f.contentWindow.posQaReceiptXss};});check('browser receipt names stay text and discounted subtotal remains labelled',receiptDom.images===0&&!receiptDom.executed&&receiptDom.text.includes('<img src=x')&&receiptDom.text.includes('Discount included'),receiptDom);
 const ul=rows('pos_transaction_item',`transaction_id='${uc.transactionId}'`)[0];for(const val of ['0','-1','','abc']){const vr=await post('Terminal','ajaxCart',{action:'updateQty',transactionId:uc.transactionId,sessionId:us.sessionId,itemSeqId:ul.item_seq_id,newQty:val});check('invalid qty edit retains line: '+JSON.stringify(val),vr.status()===200&&!(await vr.json()).success&&count('pos_transaction_item',`transaction_id='${uc.transactionId}'`)===1);}
 let vr=await post('Terminal','ajaxCart',{action:'updatePrice',transactionId:uc.transactionId,sessionId:us.sessionId,itemSeqId:ul.item_seq_id,newPrice:'-1'});check('negative cart price edit rejected',vr.status()===200&&!(await vr.json()).success&&Number(rows('pos_transaction_item',`transaction_id='${uc.transactionId}'`)[0].unit_price)===100);
 const frozen=tx(t.transactionId);vr=await post('Terminal','ajaxCart',{action:'updateQty',transactionId:t.transactionId,itemSeqId:'00001',newQty:'999'});check('issued bill cannot be silently edited through cart endpoint',vr.status()===200&&!(await vr.json()).success&&JSON.stringify(tx(t.transactionId))===JSON.stringify(frozen));
 vr=await post('Terminal','ajaxCart',{action:'refresh',transactionId:t.transactionId,sessionId:s.sessionId});const stale=await vr.json();check('issued bill refresh tells browser to discard stale cart',vr.status()===200&&stale.cartClosed===true&&stale.transactionId===''&&JSON.stringify(tx(t.transactionId))===JSON.stringify(frozen),stale);
 // Both shells link to the registered Inventory screen through the canonical apps route.
 for(const shell of ['apps','qapps']){const pricingTab=await a.c.newPage();await pricingTab.goto(base+'/'+shell+'/zenith/pos/ProductPricing',{waitUntil:'networkidle'});const href=await pricingTab.locator('a').filter({hasText:'Add Product'}).first().getAttribute('href');const target=href?new URL(href,base):null;const catalog=target?await a.c.request.get(target.href):null;check(shell+' Add Product opens the Inventory catalog',target?.pathname==='/apps/zenith/Inventory/FindProduct'&&catalog?.status()===200&&(await catalog.text()).includes('id="productCatalog"'),{href,status:catalog?.status()});await pricingTab.close();}
 // Both shells' report children are exercised, not just the default report tab.
 for(const shell of ['apps','qapps'])for(const screen of ['Reports/ItemWise','Reports/PaymentWise','Reports/UserWise','Reports/CancelledBills','Reports/EditedBills','Stock/StockAlerts','Kitchen/KotDashboard','Kitchen/KotBilling','Kitchen/Tables','Kitchen/KotHistory','Kitchen/WaiterManagement','ReceiptConfig/Templates']){const r=await p.goto(`${base}/${shell}/zenith/pos/${screen}`,{waitUntil:'networkidle'});check(shell+' '+screen+' child renders',r.status()===200&&!/Error rendering|ScreenRenderException|HTTP Status 500/.test(await p.locator('body').innerText()),{status:r.status()});check(shell+' '+screen+' stored name does not execute',!await p.evaluate(()=>window.posQaXss));}
 // Finish the active POS cart before the KOT gateway opens another terminal session.
 await p.goto(base+'/apps/zenith/pos/Terminal?sessionId='+us.sessionId+'&transactionId='+uc.transactionId,{waitUntil:'networkidle'});
 await Promise.all([p.waitForNavigation({waitUntil:'networkidle'}),p.locator('#pos-hold').click()]);
 const uiHeld=rows('pos_held_transaction',`session_id='${us.sessionId}' AND status_id='PhHeld'`).find(h=>JSON.parse(h.items_json||'[]').some(i=>i.sourceTransactionId===uc.transactionId));
 check('terminal Hold confirms on server and releases the cart',!!uiHeld&&tx(uc.transactionId).status_id==='PtHeld'&&!new URL(p.url()).searchParams.get('transactionId'),{url:p.url(),heldId:uiHeld?.held_id});
 await invoke('recall',{heldId:uiHeld.held_id,sessionId:us.sessionId}); await invoke('void',{transactionId:uc.transactionId});
 // A staging framework template race can return an incomplete document; retry that read once.
 const closeUrl=base+'/apps/zenith/pos/Terminal?sessionId='+us.sessionId;
 let closeScreen=await p.goto(closeUrl,{waitUntil:'networkidle'});
 const navbarRace=/ConcurrentModificationException|Error rendering template at [^\n]*navbar\.html\.ftl/;
 if(navbarRace.test(await closeScreen.text())) closeScreen=await p.goto(closeUrl,{waitUntil:'networkidle'});
 check('session-close screen renders without a framework template error',closeScreen.status()===200&&!navbarRace.test(await closeScreen.text()));
 await p.locator('.pos-header form[action*="closeSession"] button').click();
 await p.locator('.pos-close-overlay').waitFor({state:'visible'});
 await p.locator('.pos-close-cash').fill('100');
 await p.locator('.pos-close-confirm').click();
 await p.locator('.pos-no-session').waitFor();
 check('terminal session close returns to opening screen and stores closing cash',new URL(p.url()).pathname==='/apps/zenith/pos/Terminal'&&count('pos_session',`session_id='${us.sessionId}' AND status_id='PsClosed' AND closing_cash=100`)===1,{url:p.url(),sessionId:us.sessionId});
 const kotBefore=new Set(rows('kitchen_order_ticket',"organization_party_id='POS_QA_A'").map(k=>k.kot_id));
 const kotSessionId=await require('./kot-test-session.cjs')({a,base});
 const createdKot=await post('Kitchen/KotBilling','createKot',{sessionId:kotSessionId,itemsJson:JSON.stringify([{productId:'POS_QA_A_P18',productName:'Disposable product',quantity:1}]),orderType:'Dine In'});
 const kot=rows('kitchen_order_ticket',"organization_party_id='POS_QA_A'").find(k=>!kotBefore.has(k.kot_id));
 check('KOT billing creates a ticket in the active shop',createdKot.status()<400&&!!kot&&kot.status_id==='KotNew',{status:createdKot.status(),kotId:kot?.kot_id});
 const kitchenPage=await a.c.newPage();await kitchenPage.goto(base+'/qapps/zenith/pos/Kitchen',{waitUntil:'networkidle'});
 check('Kitchen parent route displays the new ticket',await kitchenPage.locator('body').innerText().then(x=>x.includes('Start Preparing')));
 await Promise.all([kitchenPage.waitForNavigation({waitUntil:'networkidle'}),kitchenPage.getByRole('button',{name:'Start Preparing'}).first().click()]);
 check('Start Preparing posts to the nested Kitchen route',!kitchenPage.url().includes('/pos/updateStatus')&&rows('kitchen_order_ticket',`kot_id='${kot.kot_id}'`)[0].status_id==='KotPreparing',{url:kitchenPage.url()});
 const invalid=await post('Kitchen/KitchenDisplay','updateStatus',{kotId:kot.kot_id,statusId:'KotServed'});
 check('Kitchen rejects skipped status transitions',invalid.status()<500&&rows('kitchen_order_ticket',`kot_id='${kot.kot_id}'`)[0].status_id==='KotPreparing',{status:invalid.status()});
 const foreignKot=await post('Kitchen/KitchenDisplay','updateStatus',{kotId:kot.kot_id,statusId:'KotReady'},foreign);
 check('Kitchen rejects another shops status changes',foreignKot.status()<500&&rows('kitchen_order_ticket',`kot_id='${kot.kot_id}'`)[0].status_id==='KotPreparing',{status:foreignKot.status()});
 for(const [label,next] of [['Ready','KotReady'],['Served','KotServed']]){await kitchenPage.goto(base+'/qapps/zenith/pos/Kitchen',{waitUntil:'networkidle'});await Promise.all([kitchenPage.waitForNavigation({waitUntil:'networkidle'}),kitchenPage.getByRole('button',{name:label}).first().click()]);check('Kitchen '+label+' action persists',rows('kitchen_order_ticket',`kot_id='${kot.kot_id}'`)[0].status_id===next,{url:kitchenPage.url()});}
 await kitchenPage.close();
 await invoke('close',{sessionId:kotSessionId,closingCash:'0'});
 await require('./verify-kot.cjs')({a,foreign,base,post,rows,count,check});
 const cashier=await account('pos.cashier.qa');
 const cashierTerminal=await cashier.c.request.get(base+'/apps/zenith/pos/Terminal');
 check('cashier reaches terminal',cashierTerminal.status()===200);
 const cashierInventory=await cashier.c.request.get(base+'/apps/zenith/Inventory/FindProduct');
 check('cashier reaches authorized inventory',cashierInventory.status()===200);
 const accountingUrl=new URL('/apps/zenith/Accounting/AcctgDashboard',base);
 const accounting=await cashier.c.request.get(accountingUrl.href,{maxRedirects:0});
 const location=accounting.headers().location;
 const redirect=location ? new URL(location,accountingUrl) : null;
 const safeRedirect=[301,302,303,307,308].includes(accounting.status()) &&
  redirect?.origin===accountingUrl.origin &&
  ['/apps/zenith/Dashboard','/apps/zenith/pos/Terminal'].includes(redirect.pathname);
 check('cashier cannot access accounting',accounting.status()===403||safeRedirect,{status:accounting.status(),location});
 const scopeResponse=await post('PosQaAcceptance','verifySellingPriceScope',{},cashier);const scopeResult=await scopeResponse.json();
 check('Cashier billing without active preference and exact stock deduction',scopeResponse.status()===200&&scopeResult.passed&&scopeResult.noFixturesPersisted&&scopeResult.stockAfter===980,scopeResult);
 for(const name of scopeResult.checks)check('Cashier pricing scope: '+name,true);
 await cashier.c.close();
 // Opening another terminal preserves this operator's other sessions and carts.
 // Finish the online cart/hold/close assertions before the offline scenario opens its own session.
 await require('./verify-printer-billing-resilience.cjs')({a,base,check,q,invoke,post,out});
 await require('./verify-offline-workspace.cjs')({a,foreign,base,check,q,invoke,post,out});
 await require('./verify-offline-auto-reconcile.cjs')({a,foreign,base,check,q,invoke,post});
 await require('./verify-literal-product-sync.cjs')({a,foreign,base,check,q,invoke,post,out});
 await require('./verify-reconnect-checkout.cjs')({a,base,check,q,invoke,post,out});
 await require('./verify-offline-session-close.cjs')({a,base,check,q,invoke,post,out});
 }
 if(process.env.POS_QA_UI_ONLY!=='true'){
 const recovery=await account('pos.qa'),lp=recovery.p;
 const recoverySession=await open('POS_QA_A_TERM2',recovery),foreignRecoverySession=await open('POS_QA_B_TERM1',foreign);
 const legacySales=[{offlineId:'POS-QA-LEGACY-OWN',terminalId:'POS_QA_A_TERM2',sessionId:recoverySession.sessionId,items:[{productId:'POS_QA_A_P18',qty:1,price:100}],total:100,taxOn:'N',paymentMethod:'Cash',ts:'2026-10-01T00:00:00Z'},
 {offlineId:'POS-QA-LEGACY-FOREIGN',terminalId:'POS_QA_B_TERM1',sessionId:foreignRecoverySession.sessionId,items:[],total:100},
 {offlineId:'POS-QA-LEGACY-UNKNOWN',terminalId:'POS_QA_A_TERM2',sessionId:'POS-QA-MISSING-SESSION',items:[],total:100}];
 await lp.evaluate(sales=>new Promise((resolve,reject)=>{const r=indexedDB.open('ZenithPosOffline',1);r.onupgradeneeded=()=>r.result.createObjectStore('queue',{keyPath:'offlineId'});r.onsuccess=()=>{const tx=r.result.transaction('queue','readwrite');sales.forEach(s=>tx.objectStore('queue').put(s));tx.oncomplete=()=>{r.result.close();resolve()};tx.onerror=reject};r.onerror=reject}),legacySales);
 // Keep automatic boot-time delivery from racing the read-only migration probes below.
 // This scenario controls failed/partial/exact acknowledgements explicitly before testing removal.
 await lp.route('**/Terminal/syncOfflineTransactions',route=>route.fulfill({status:500,contentType:'application/json',body:'{}'}));
 await lp.goto(base+'/apps/zenith/pos/Terminal?sessionId='+recoverySession.sessionId,{waitUntil:'networkidle'});
 const beforePickerInvoices=JSON.stringify(q('SELECT * FROM invoice ORDER BY invoice_id'));
 await lp.evaluate(()=>window.posOpenCustomer());
 const customerRow=lp.locator('.cust-row[data-pid="POS_QA_A_CUST_INTER"]');await customerRow.waitFor();
 await Promise.all([lp.waitForURL(/transactionId=/),customerRow.click()]);
 const pickerTx=new URL(lp.url()).searchParams.get('transactionId');
 check('real picker selects interstate customer before first item without issuing a bill',pickerTx&&tx(pickerTx).customer_party_id==='POS_QA_A_CUST_INTER'&&tx(pickerTx).destination_region_geo_id==='27'&&!tx(pickerTx).transaction_number&&Number(tx(pickerTx).grand_total)===0&&count('pos_transaction_item',`transaction_id='${pickerTx}'`)===0&&JSON.stringify(q('SELECT * FROM invoice ORDER BY invoice_id'))===beforePickerInvoices);
 await invoke('void',{transactionId:pickerTx},false,recovery);
 const recoveryBefore=JSON.stringify(q('SELECT * FROM pos_transaction ORDER BY transaction_id'));
 const scope=await post('Terminal','resolveLegacyOfflineScope',{organizationPartyId:'POS_QA_A',candidates:JSON.stringify(legacySales)},recovery);const scopeResult=await scope.json();
 const recoveryAfter=q('SELECT * FROM pos_transaction ORDER BY transaction_id'),beforeById=new Map(JSON.parse(recoveryBefore).map(row=>[row.transaction_id,row]));
 const recoveryChanges=recoveryAfter.filter(row=>JSON.stringify(row)!==JSON.stringify(beforeById.get(row.transaction_id))).map(row=>({before:beforeById.get(row.transaction_id),after:row}));
 check('legacy resolver validates original session/terminal ownership without a billing write',scope.status()===200&&JSON.stringify(scopeResult.eligibleIds)===JSON.stringify(['POS-QA-LEGACY-OWN'])&&JSON.stringify(recoveryAfter)===recoveryBefore,{status:scope.status(),result:scopeResult,changedRows:recoveryChanges});
 const forged=await post('Terminal','resolveLegacyOfflineScope',{organizationPartyId:'POS_QA_B',candidates:JSON.stringify(legacySales)},recovery);check('legacy resolver rejects a forged active organization',forged.status()===403);
 await lp.goto(base+'/apps/zenith/pos/Terminal?sessionId='+recoverySession.sessionId,{waitUntil:'networkidle'});await lp.waitForFunction(()=>window._posOffline?.recoverLegacy);
 await lp.evaluate(()=>window._posOffline.recoverLegacy());let recovered=await lp.evaluate(()=>window._posOffline.getQueue());
 check('only verified legacy sale becomes visible in the organization queue with original money',recovered.length===1&&recovered[0].offlineId==='POS-QA-LEGACY-OWN'&&recovered[0].organizationPartyId==='POS_QA_A'&&recovered[0].total===100&&recovered[0].taxOn==='N'&&JSON.stringify(recovered[0].items)===JSON.stringify(legacySales[0].items));
 await lp.evaluate(()=>window._posOffline.recoverLegacy());check('repeat recovery never duplicates or overwrites queue records',(await lp.evaluate(()=>window._posOffline.getQueue())).length===1);
 const readLegacy=()=>lp.evaluate(()=>new Promise((resolve,reject)=>{const r=indexedDB.open('ZenithPosOffline');r.onsuccess=()=>{const tx=r.result.transaction('queue','readonly'),q=tx.objectStore('queue').getAll();q.onsuccess=()=>{r.result.close();resolve(q.result)};q.onerror=reject};r.onerror=reject}));
 check('all originals retained before acknowledgement',JSON.stringify(await readLegacy())===JSON.stringify([...legacySales].sort((a,b)=>a.offlineId.localeCompare(b.offlineId))));
 await lp.route('**/Terminal/syncOfflineTransactions',route=>route.fulfill({status:500,contentType:'application/json',body:'{}'}));await lp.evaluate(()=>window._posOffline.sync());check('failed sync preserves both original and recovered copy',(await readLegacy()).length===3&&(await lp.evaluate(()=>window._posOffline.getQueue())).length===1);
 await lp.unroute('**/Terminal/syncOfflineTransactions');await lp.route('**/Terminal/syncOfflineTransactions',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({syncedIds:['POS-QA-LEGACY-FOREIGN']})}));await lp.evaluate(()=>window._posOffline.sync());check('foreign or unrelated acknowledgement cannot delete legacy rows',(await readLegacy()).length===3&&(await lp.evaluate(()=>window._posOffline.getQueue())).length===1);
 await lp.unroute('**/Terminal/syncOfflineTransactions');await lp.route('**/Terminal/syncOfflineTransactions',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({syncedIds:['POS-QA-LEGACY-OWN']})}));
 // An original changed after copying must survive even an acknowledgement of the old copy.
 const writeLegacy=row=>lp.evaluate(row=>new Promise((resolve,reject)=>{const r=indexedDB.open('ZenithPosOffline');r.onsuccess=()=>{const tx=r.result.transaction('queue','readwrite');tx.objectStore('queue').put(row);tx.oncomplete=()=>{r.result.close();resolve()};tx.onerror=reject};r.onerror=reject}),row);
 await writeLegacy({...legacySales[0],total:101});await lp.evaluate(()=>window._posOffline.sync());
 check('changed original survives acknowledgement of an older recovered copy',(await readLegacy()).length===3&&(await readLegacy()).find(s=>s.offlineId==='POS-QA-LEGACY-OWN').total===101&&(await lp.evaluate(()=>window._posOffline.getQueue())).length===0);
 await writeLegacy(legacySales[0]);await lp.evaluate(()=>window._posOffline.recoverLegacy());
 // A different pending sale reusing the id must never authorize deleting the original.
 await lp.evaluate(()=>new Promise((resolve,reject)=>{const r=indexedDB.open('ZenithPosOffline-POS_QA_A');r.onsuccess=()=>{const tx=r.result.transaction('queue','readwrite'),store=tx.objectStore('queue'),q=store.get('POS-QA-LEGACY-OWN');q.onsuccess=()=>store.put({...q.result,total:102});tx.oncomplete=()=>{r.result.close();resolve()};tx.onerror=reject};r.onerror=reject}));
 await lp.evaluate(()=>window._posOffline.recoverLegacy());check('recovery preserves conflicting pending payload',(await lp.evaluate(()=>window._posOffline.getQueue()))[0].total===102);
 await lp.evaluate(()=>window._posOffline.sync());check('acknowledgement for a conflicting payload preserves the original',(await readLegacy()).length===3&&(await readLegacy()).find(s=>s.offlineId==='POS-QA-LEGACY-OWN').total===100);
 await lp.evaluate(()=>window._posOffline.recoverLegacy());await lp.evaluate(()=>window._posOffline.sync());const remainingLegacy=await readLegacy();check('only exact acknowledged verified legacy sale is removed',remainingLegacy.length===2&&!remainingLegacy.some(s=>s.offlineId==='POS-QA-LEGACY-OWN')&&(await lp.evaluate(()=>window._posOffline.getQueue())).length===0);
 check('unresolved legacy storage is visible and remains available for owner recovery',await lp.locator('#pos-legacy-offline-notice').isVisible()&&remainingLegacy.some(s=>s.offlineId==='POS-QA-LEGACY-UNKNOWN'));
 await invoke('close',{sessionId:recoverySession.sessionId,closingCash:'100'},false,recovery);
 await invoke('close',{sessionId:foreignRecoverySession.sessionId,closingCash:'100'},false,foreign);
 await recovery.c.close();
 await require('./verify-credit-collection-drawers.cjs')({a,base,check,q,invoke,post,account});
 }
 if(process.env.POS_QA_UI_ONLY!=='true'){
 // Independent payment-row and change reconciliation, through the actual CSV transition.
 // Capture a real disposable completed bill; test user-local midnight and the day's last millisecond.
 const dateBill=q("SELECT t.transaction_id,t.grand_total,t.total_tax_amount,t.change_amount FROM pos_transaction t WHERE t.organization_party_id='POS_QA_A' AND t.status_id='PtCompleted' AND EXISTS (SELECT 1 FROM pos_payment p WHERE p.transaction_id=t.transaction_id AND p.payment_method='Cash') ORDER BY t.transaction_id")[0];
 const dateCash=Number(q(`SELECT sum(amount) AS n FROM pos_payment WHERE transaction_id='${dateBill.transaction_id}' AND payment_method='Cash'`)[0].n)-Number(dateBill.change_amount||0);
 let originalMillis;
 for(const mode of ['early','late']){const shift=await post('PosQaAcceptance','reportClock',{transactionId:dateBill.transaction_id,mode});const clock=await shift.json();check('Disposable '+mode+' user-day boundary initialized',shift.status()===200&&clock.changed===true);if(originalMillis===undefined)originalMillis=clock.priorMillis;for(const shell of ['apps','qapps']){const r=await a.c.request.get(`${base}/${shell}/zenith/pos/Reports/PaymentWise/exportCsv?fromDate=2040-01-02&thruDate=2040-01-02`);const cashRow=(await r.text()).split(/\r?\n/).find(x=>x.startsWith('Cash,'))?.split(',');check(shell+' '+mode+' local-day payment export includes captured bill',r.status()===200&&Number(cashRow?.[1])===dateCash&&Number(cashRow?.[2])===1,{cashRow,dateCash});}}
 const restoreDate=await post('PosQaAcceptance','reportClock',{transactionId:dateBill.transaction_id,mode:'restore',originalMillis:String(originalMillis)});check('Captured report-date fixture restored',restoreDate.status()===200&&(await restoreDate.json()).changed===true);
 check('Date window checks preserve recorded financial figures',JSON.stringify(q(`SELECT transaction_id,grand_total,total_tax_amount,change_amount FROM pos_transaction WHERE transaction_id='${dateBill.transaction_id}'`)[0])===JSON.stringify(dateBill));
 const cashGross=Number(q("SELECT sum(p.amount) AS amount FROM pos_payment p JOIN pos_transaction t ON p.transaction_id=t.transaction_id WHERE t.organization_party_id='POS_QA_A' AND t.status_id='PtCompleted' AND p.payment_method='Cash'")[0].amount);
 const change=Number(q("SELECT sum(t.change_amount) AS amount FROM pos_transaction t WHERE t.organization_party_id='POS_QA_A' AND t.status_id='PtCompleted' AND EXISTS (SELECT 1 FROM pos_payment p WHERE p.transaction_id=t.transaction_id AND p.payment_method='Cash')")[0].amount);
 const cashBills=Number(q("SELECT count(DISTINCT p.transaction_id) AS n FROM pos_payment p JOIN pos_transaction t ON p.transaction_id=t.transaction_id WHERE t.organization_party_id='POS_QA_A' AND t.status_id='PtCompleted' AND p.payment_method='Cash'")[0].n);
 for(const shell of ['apps','qapps']){const r=await a.c.request.get(`${base}/${shell}/zenith/pos/Reports/PaymentWise/exportCsv?fromDate=2000-01-01&thruDate=2099-12-31`);const csv=await r.text();const cashRow=csv.split(/\r?\n/).find(x=>x.startsWith('Cash,'))?.split(',');check(shell+' payment CSV reconciles retained cash and distinct bills',r.status()===200&&Number(cashRow?.[1])===cashGross-change&&Number(cashRow?.[2])===cashBills,{cashGross,change,cashBills,cashRow});}
 const rp=await a.c.request.get(base+'/fop/apps/zenith/pos/Reports/PaymentWisePdf');check('net payment report PDF renders',rp.status()===200&&(rp.headers()['content-type']||'').includes('pdf'));fs.writeFileSync(path.join(out,'payment-wise.pdf'),await rp.body());
 const beforeExpense=count('pos_expense',"organization_party_id='POS_QA_A'");for(const amount of ['','0','-1','abc']){await post('Expenses/ExpenseEntry','createExpense',{amount,description:'Rejected synthetic expense'});check('invalid expense writes no row: '+JSON.stringify(amount),count('pos_expense',"organization_party_id='POS_QA_A'")===beforeExpense);}
 await require('./verify-expenses-ui.cjs')({a,foreign,base,check,q,post,out});
 for(const bad of [{quantity:'0',unitCost:'1'},{quantity:'1',unitCost:'-1'},{quantity:'abc',unitCost:'1'}]){const r=await post('Wastage/WastageEntry','recordExpiredWastage',{productId:'POS_QA_A_STOCK',...bad});check('expired stock rejects invalid quantity/cost',r.status()===200&&!(await r.json()).success);}
 }
 if(process.env.POS_QA_UI_ONLY!=='true'){
 const creditSession=await open('POS_QA_A_TERM1');report.created.push({sessionId:creditSession.sessionId});
 const invalid=await cart(creditSession);await item(invalid);
 for(const bad of [{customerName:'',customerPhone:'0000000002',upfrontAmount:'50',upfrontMethod:'Cash'},
                   {customerName:'Synthetic Credit',customerPhone:'123',upfrontAmount:'50',upfrontMethod:'Cash'},
                   {customerName:'Synthetic Credit',customerPhone:'0000000002',upfrontAmount:'119',upfrontMethod:'Cash'},
                   {customerName:'Synthetic Credit',customerPhone:'0000000002',upfrontAmount:'50',upfrontMethod:'Unknown'}]){
   await invoke('credit',{transactionId:invalid.transactionId,customerPartyId:await require('./saved-credit-customer.cjs')({invoke,q},'Synthetic Credit','0000000002'),...bad},true);
   check('rejected credit leaves cart and tender untouched',tx(invalid.transactionId).status_id==='PtCreated'&&count('pos_payment',`transaction_id='${invalid.transactionId}'`)===0);
 }
 await invoke('void',{transactionId:invalid.transactionId});
 const partial=await cart(creditSession);await item(partial);
 await invoke('credit',{transactionId:partial.transactionId,customerName:'Synthetic Deposit',customerPhone:'0000000002',customerPartyId:await require('./saved-credit-customer.cjs')({invoke,q},'Synthetic Deposit','0000000002'),upfrontAmount:'50',upfrontMethod:'Cash'});
 const partTx=tx(partial.transactionId),partPays=rows('pos_payment',`transaction_id='${partial.transactionId}'`);
 check('credit deposit leaves 68 receivable and records cash in sale drawer',partTx.is_credit==='Y'&&Number(partTx.payable_amount)===118&&Number(partTx.paid_amount)===50&&partPays.length===1&&partPays[0].payment_method==='Cash'&&partPays[0].collection_session_id===creditSession.sessionId,{transaction:partTx,payments:partPays});
 check('saved credit customer retains its searchable phone contact',count('party_contact_mech',`party_id='${partTx.customer_party_id}'`)===1,{partyId:partTx.customer_party_id});
 await invoke('credit',{transactionId:partial.transactionId,customerName:'Synthetic Deposit',customerPhone:'0000000002',customerPartyId:await require('./saved-credit-customer.cjs')({invoke,q},'Synthetic Deposit','0000000002'),upfrontAmount:'50',upfrontMethod:'Cash'},true);
 check('retry does not duplicate upfront tender',count('pos_payment',`transaction_id='${partial.transactionId}'`)===1);
 const paid=await cart(creditSession);await item(paid);
 await p.goto(base+'/apps/zenith/pos/Terminal?sessionId='+creditSession.sessionId+'&transactionId='+paid.transactionId,{waitUntil:'networkidle'});
 await p.waitForFunction(()=>typeof window.posCreditSale==='function');await p.evaluate(()=>window.posCreditSale());
 check('credit checkout asks for customer and upfront amount',await p.locator('#credit-name').isVisible()&&await p.locator('#credit-phone').isVisible()&&await p.locator('#credit-upfront').isVisible()&&await p.locator('#credit-add-customer').isHidden());
 await p.waitForFunction(()=>{const b=document.querySelector('#credit-confirm');return b&&!b.disabled;});
 await require('./saved-credit-customer.cjs')({invoke,q},'Synthetic Fully Paid','0000000003');await p.locator('#credit-name').fill('Synthetic Fully Paid');await p.locator('.cc-row').filter({hasText:'Synthetic Fully Paid'}).first().click();await p.locator('#credit-days').fill('2');await p.locator('#credit-terms-reason').fill('Synthetic initial credit term');
 const dueText=await p.locator('#credit-due-preview').innerText();const uiDue=Number((dueText.match(/₹([\d,]+(?:\.\d{2})?)/)||[])[1]?.replace(/,/g,''));
 check('credit popup reads a positive current bill balance',uiDue>0,{dueText});
 await p.locator('#credit-upfront').fill(uiDue.toFixed(2));await p.locator('#credit-upfront-method').selectOption('Card');
 check('full upfront preview shows zero due',(await p.locator('#credit-due-preview').innerText()).includes('₹0.00'));
 await Promise.all([p.waitForResponse(r=>r.url().includes('/completeCredit')),p.locator('#credit-confirm').click()]);
 await p.locator('#posPaySave').click();await p.waitForLoadState('networkidle');
 const paidTx=tx(paid.transactionId),paidPays=rows('pos_payment',`transaction_id='${paid.transactionId}'`);
 check('fully paid credit is recorded once in the current session',paidTx.status_id==='PtCompleted'&&paidTx.is_credit==='Y'&&Number(paidTx.paid_amount)===Number(paidTx.payable_amount)&&Number(paidTx.paid_amount)===uiDue&&paidPays.length===1&&paidPays[0].payment_method==='Card'&&paidPays[0].collection_session_id===creditSession.sessionId,{transaction:paidTx,payments:paidPays});
 const creditList=await post('Terminal','ajaxCart',{action:'creditBills',sessionId:creditSession.sessionId});const list=await creditList.json();
 const partialRow=list.bills?.find(b=>b.txId===partial.transactionId),paidRow=list.bills?.find(b=>b.txId===paid.transactionId);
 check('credit history shows both partial due and fully paid credit',creditList.status()===200&&Number(partialRow?.outstanding)===68&&Number(paidRow?.outstanding)===0,{partialRow,paidRow});
 const paidReport=await a.c.request.get(base+'/apps/zenith/pos/Reports/BillWise/exportCsv');const billCsv=await paidReport.text();
 const paidCsvRow=billCsv.split(/\r?\n/).find(row=>row.startsWith(paidTx.transaction_number+','));
 check('fully paid credit appears as completed Card sale in bill report',paidReport.status()===200&&paidCsvRow?.endsWith(',Card,Completed'),{paidCsvRow});
 await invoke('settle',{transactionId:paid.transactionId,paymentMethod:'Cash',amount:'1'},true);
 const closeCredit=await invoke('close',{sessionId:creditSession.sessionId,closingCash:'150'});
 check('upfront cash reconciles in the credit session',Number(rows('pos_session',`session_id='${creditSession.sessionId}'`)[0].cash_difference)===0,{closeCredit});
 }
 if(process.env.POS_QA_UI_ONLY!=='true') await require('./verify-transactions-csv.cjs')({a,foreign,base,check,q,invoke});
 if(process.env.POS_QA_UI_ONLY!=='true')await require('./verify-checkout-confirmation.cjs')({a,base,check,q,invoke,out});
 if(process.env.POS_QA_UI_ONLY!=='true')await require('./verify-payment-complete.cjs')({a,base,check,q,invoke,post});
 if(process.env.POS_QA_UI_ONLY!=='true')await require('./verify-pos-latency.cjs')({a,base,check,q,invoke,post,out});
 if(process.env.POS_QA_UI_ONLY!=='true')await require('./verify-whatsapp.cjs')({a,foreign,base,check,q,invoke,post,out,account});
 // Billing has one canonical surface; verify the actual Quasar navigation entry.
 const billingNav=await a.c.newPage();await billingNav.goto(base+'/qapps/zenith/pos/Dashboard',{waitUntil:'domcontentloaded'});
 const billingLink=billingNav.locator('#zq-subnav a[data-match="/pos/Terminal"]');await billingLink.waitFor();
 const billingHref=await billingLink.getAttribute('href');check('Quasar navigation links to the canonical billing terminal',billingHref==='/apps/zenith/pos/Terminal',{billingHref});await billingNav.close();
 // Quasar may change history during the initial document load; retain the real HTTP response.
 async function gotoScreen(url){let loaded;const capture=r=>{if(r.request().isNavigationRequest()&&r.frame()===p.mainFrame())loaded=r;};p.on('response',capture);try{const response=await p.goto(url,{waitUntil:'domcontentloaded',timeout:60000});if(!response&&!loaded)throw Error('No document response for '+url);return response||loaded;}finally{p.off('response',capture);}}
 const screens=['Dashboard','OwnerDashboard','Terminal','PosTransactions','DailySummary','PosSessions','PosTerminals','CreditBills','CashEntry','Expenses','Wastage','Stock','Reports','BillAuditReport','ProductPricing','PriceOverrides','DiscountSettings','SalesMode','Barcodes','BarcodeLabels','ProductImport','ReceiptConfig','PrinterConfig','Kitchen','BillNumberRegister','OfflineMode',`EditTransaction?transactionId=${t.transactionId}`,`EditSession?sessionId=${s.sessionId}`];
 if(process.env.POS_QA_UI_ONLY!=='true') await require('./verify-item-sequence.cjs')({invoke,check,q});
 for(const shell of ['apps','qapps'])for(const screen of screens){await p.setViewportSize({width:1366,height:768});const r=await gotoScreen(shell==='qapps'&&screen==='Terminal'?base+billingHref:`${base}/${shell}/zenith/pos/${screen}`);if(['Terminal','CreditBills'].includes(screen))await p.locator(screen==='Terminal'?'#pos-terminal-root,.pos-no-session,.pos-receipt-card':'#credit-bills-root').first().waitFor();await p.locator('.z-pos-page').first().waitFor();const text=await p.locator('body').innerText();const error=/Error rendering|ScreenRenderException|500 Internal Server Error|HTTP Status 500|freemarker\.core/i.test(text);report.pages.push({shell,screen,status:r.status(),error,url:p.url()});check(shell+' '+screen+' renders',r.status()===200&&!error,{status:r.status(),error});}
 if(process.env.POS_QA_UI_ONLY!=='true')await require('./verify-idle-logout.cjs')({a,foreign,base,check,q,invoke,post,out});
 if(process.env.POS_QA_UI_ONLY!=='true')await require('./verify-last-bill.cjs')({a,base,check,q,invoke,post,out});
 if(process.env.POS_QA_UI_ONLY!=='true')await require('./verify-shop-bill-count.cjs')({a,base,check,invoke,post});
 if(process.env.POS_QA_UI_ONLY!=='true')await require('./verify-credit-terms.cjs')({a,foreign,base,check,q,invoke,post,out});
 if(process.env.POS_QA_UI_ONLY!=='true')await require('./verify-held-workflows.cjs')({a,foreign,base,check,q,invoke,post,out});
 if(process.env.POS_QA_UI_ONLY!=='true')await require('./verify-credit-customer-settlement.cjs')({a,base,check,q,invoke,post,out});
 if(process.env.POS_QA_UI_ONLY!=='true')await require('./verify-credit-search-history.cjs')({a,base,check,q,invoke,post,out});
 if(process.env.POS_QA_UI_ONLY!=='true')await require('./verify-credit-khata.cjs')({a,foreign,base,check,q,invoke,post,out,account});
 if(process.env.POS_QA_UI_ONLY!=='true')await require('./verify-loss-warning.cjs')({a,foreign,base,check,q,invoke,post,out,account});
 // A populated Daily Summary used to render the FreeMarker ?url charset exception as table rows.
 if(process.env.POS_QA_UI_ONLY!=='true')for(const shell of ['apps','qapps']){
  const date=new Date(tx(t.transactionId).entry_date);
  let found=false,summaryError=false;
  const summaryPage=await a.c.newPage();
  try{
  for(const offset of [-1,0,1]){
   const day=new Date(date.getTime()+offset*86400000).toISOString().slice(0,10);
   await summaryPage.goto(`${base}/${shell}/zenith/pos/DailySummary?filterDate=${day}`,{waitUntil:'networkidle'});
   await waitForDailyReport(shell,summaryPage);
   await summaryPage.locator('#segments [data-filter=Sale]').click();
   const table=summaryPage.locator('#transactions');
   const content=await table.innerText();
   summaryError ||= /url_escaping_charset|Error executing FreeMarker/i.test(content);
   // The compact register opens bill details before linking to the existing editor.
   if(await table.locator('#rows button[data-record]').count()) {
    await table.locator('#rows button[data-record]').first().click();
    const billLink=summaryPage.locator('#modal a').filter({hasText:'Open bill'});
    const target=await billLink.getAttribute('href');
    found=!!target && new URL(target,base).pathname===`/${shell}/zenith/pos/EditTransaction` && !!new URL(target,base).searchParams.get('transactionId');
    await summaryPage.locator('#close2').click();
   }
   if(found||summaryError)break;
  }
  check(shell+' populated Daily Summary renders linked transactions',found&&!summaryError,{found,summaryError});
  }finally{await summaryPage.close();}
 }
 for(const shell of ['apps','qapps']){
  await p.goto(`${base}/${shell}/zenith/pos/PosTerminals`,{waitUntil:'networkidle'});
  const table=p.locator('.pos-terminals-reference .z-termtable');
  check(shell+' terminal table omits GSTIN but retains editable controls',
   await table.count()===1&&!/GSTIN/.test(await table.innerText())&&await table.locator('input').count()>0&&await table.getByText('Update').count()>0);
  if(shell==='qapps'){
   const fields=await table.locator('form.q-form .q-field:has(.q-field__label)').evaluateAll(elements=>elements.map(el=>({padding:getComputedStyle(el).paddingLeft,labelWidth:el.querySelector('.q-field__label').getBoundingClientRect().width,clipped:getComputedStyle(el.querySelector('.q-field__label')).clipPath,outline:getComputedStyle(el.querySelector('.q-field__control')).outlineWidth})));
   check('qapps terminal edit labels do not overlap controls',fields.length>0&&fields.every(field=>field.padding==='0px'&&field.labelWidth<=1&&field.clipped==='inset(50%)'&&field.outline==='1px'),fields);
  }
 }
 if(process.env.POS_QA_UI_ONLY!=='true')await require('./verify-stock-limits.cjs')({a,base,check,q,invoke,post});
 if(process.env.POS_QA_UI_ONLY!=='true')await require('./verify-stock-checked-checkout.cjs')({a,base,check,q,invoke,post});
 if(process.env.POS_QA_UI_ONLY!=='true')await require('./verify-fifo-cost.cjs')({check,q,invoke});
 if(process.env.POS_QA_UI_ONLY!=='true')await require('./verify-default-stock.cjs')({foreign,base,check,q,invoke});
 if(process.env.POS_QA_UI_ONLY!=='true')await require('./verify-stock-value-cost.cjs')({foreign,base,check,q});
 if(process.env.POS_QA_UI_ONLY!=='true')await require('./verify-legacy-stock.cjs')({a,foreign,base,check,q,invoke,post});
 if(process.env.POS_QA_UI_ONLY!=='true')await require('./verify-product-removal.cjs')({a,foreign,base,check,q,invoke,post});
 if(process.env.POS_QA_UI_ONLY!=='true')await require('./verify-wastage.cjs')({a,foreign,base,check,q,invoke,post,out});
 await require('./verify-session-filter-width.cjs')({a,base,check,out});
 await require('./verify-column-dialog.cjs')({a,base,check,out});
 await require('../pos-register/verify-review.cjs')({a,base,check});
 for(const width of [1920,1366,800,390,320])for(const shell of ['apps','qapps'])for(const screen of ['Terminal','PosTransactions','CreditBills','PosSessions','PosTerminals','CashEntry','SalesMode','ProductPricing','ReceiptConfig','Reports']){await p.setViewportSize({width,height:768});await p.goto(shell==='qapps'&&screen==='Terminal'?base+billingHref:`${base}/${shell}/zenith/pos/${screen}`,{waitUntil:'domcontentloaded',timeout:60000});if(['Terminal','CreditBills'].includes(screen))await p.locator(screen==='Terminal'?'#pos-terminal-root,.pos-no-session,.pos-receipt-card':'#credit-bills-root').first().waitFor();await p.locator('.z-pos-page').first().waitFor();const toggle=p.locator('#zq-nav-toggle');if(width<800&&await toggle.count()&&await p.locator('body').evaluate(e=>e.classList.contains('zq-nav-open')))await toggle.click();const g=await p.evaluate(()=>({viewport:innerWidth,document:document.documentElement.scrollWidth,scoped:document.querySelectorAll('.z-pos-page').length,overflow:[...document.querySelectorAll('.z-pos-page input,.z-pos-page select,.z-pos-page button')].filter(e=>{let r=e.getBoundingClientRect();return e.checkVisibility()&&r.width&&(r.right>innerWidth+2||r.left<-2)&&!e.closest('table,.q-table,.z-termtable,.modal,[role=dialog]')}).slice(0,8).map(e=>({id:e.id,name:e.name}))}));report.layouts.push({shell,screen,width,url:p.url(),...g});check(`${shell} ${screen} ${width}px fits viewport`,g.document<=width+2&&g.scoped>0&&g.overflow.length===0,g);if(width===390||width===1366)await p.screenshot({path:path.join(out,`${shell}-${screen}-${width}.png`),fullPage:true});}
 if(process.env.POS_QA_UI_ONLY!=='true')await require('./verify-walkin-tax-clock.cjs')({a,base,check,q,invoke,post,out});
 if(process.env.POS_QA_UI_ONLY!=='true')await require('./verify-grid-tax-fullscreen.cjs')({a,foreign,base,check,q,invoke,post});
 check('POS pages have no JavaScript exceptions',report.consoleErrors.length===0,report.consoleErrors);
 await require('./verify-next-bill.cjs')({a,base,check,q,invoke,post,out});
 await require('./verify-checkout-reference.cjs')({a,foreign,base,check,q,invoke,post,out});
 if(process.env.POS_QA_UI_ONLY!=='true')await require('./verify-normal-layout.cjs')({a,base,check,q,invoke,post,out});
 if(process.env.POS_QA_UI_ONLY!=='true')await require('./verify-free-items.cjs')({browser,base,q,check,out});
 if(process.env.POS_QA_UI_ONLY!=='true'){
  await require('./verify-cashier-entry.cjs')({a,base,check,q,invoke,post,out});
  await require('./verify-history-scope.cjs')({a,foreign,base,check,q,invoke,post,out});
  await require('./verify-rate-sync.cjs')({a,base,check,q,invoke,post,out});
 }
 if(process.env.POS_QA_UI_ONLY!=='true'){
  await require('./verify-receipt-designs.cjs')({a,foreign,base,check,q,invoke,post,out});
  await require('./verify-hold-print.cjs')({a,base,check,q,invoke,post});
 }
 if(process.env.POS_QA_UI_ONLY!=='true'){
  await require('./verify-long-cart.cjs')({a,foreign,base,check,q,invoke,post});
  await require('./verify-subnav-preference.cjs')({browser,base,check});
  await require('./verify-kitchen-tables.cjs')({a,foreign,base,post,rows,count,check});
  await require('./verify-kitchen-print.cjs')({a,foreign,base,post,rows,count,check,out});
  await require('./verify-kot-offline-multitab.cjs')({a,base,check,q,invoke});
  await require('./verify-kot-module.cjs')({browser,a,foreign,base,check,q,out});
  await require('./verify-kot-compact.cjs')({a,foreign,base,check,q,invoke,post,out});
  await require('./verify-kot-terminal-policy.cjs')({a,foreign,base,check,q,invoke,post,out});
  await require('./verify-product-mode-prices.cjs')({a,foreign,base,check,q,invoke,post});
  await require('./verify-unpriced-items.cjs')({a,base,check,q,invoke,post});
  await require('./verify-product-mode-form.cjs')({a,base,check,out});
  await require('./verify-live-mode-pricing.cjs')({a,base,check,q,invoke,post,out});
  await require('./verify-shop-dashboard-access.cjs')({a,browser,base,check,invoke,post,q,out});
  // Session rotation invalidates its browser session; isolate it from the suite's other live pages.
  const checkoutRecovery=await account('pos.qa');await checkoutRecovery.p.close();
  try {await require('./verify-checkout-recovery.cjs')({a:checkoutRecovery,foreign,base,check,q,out,cleanupInvoke:invoke,
   invoke:(op,params,reject=false)=>invoke(op,params,reject,checkoutRecovery),
   post:(screen,transition,params={},actor=checkoutRecovery,csrf=true,shell='apps')=>post(screen,transition,params,actor,csrf,shell)});
  } finally {await checkoutRecovery.c.close();}
  await require('./verify-kot-receipts.cjs')({a,foreign,base,check,q,invoke,post,out});
 }
 cp.execFileSync(process.execPath,[path.join(__dirname,'check-kitchen-navigation.cjs')],{stdio:'inherit'});
 await browser.close();browser=null;
}catch(e){if(!report.failures.length)report.failures.push({name:'runner',error:e.message});throw e}finally{if(browser)await browser.close();report.passed=report.failures.length===0;report.finished=new Date().toISOString();fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({passed:report.passed,checks:report.checks.length,failures:report.failures.length,pages:report.pages.length,layouts:report.layouts.length}));}})().catch(e=>{console.error(e.stack||e.message);process.exitCode=1});
