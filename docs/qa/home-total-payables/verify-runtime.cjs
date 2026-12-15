// Read-only checks against the explicitly disposable local fixture; never targets a shared runtime.
const assert=require('node:assert/strict'),fs=require('node:fs');
const {chromium}=require('playwright');
const base=process.env.PAYABLE_QA_BASE || 'http://127.0.0.1:18205';
assert(['127.0.0.1','localhost'].includes(new URL(base).hostname));
assert(process.env.PAYABLE_QA_DISPOSABLE==='true' && process.env.PAYABLE_QA_PASSWORD);
const output='tmp/payable-proof';fs.mkdirSync(output,{recursive:true});
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.PAYABLE_QA_CHROME || undefined});
 const checks=[],errors=[];
 const check=(name,value)=>{assert(value,name);checks.push(name)};
 try{
  const context=await browser.newContext({viewport:{width:1536,height:960}});
  const deadline=Date.now()+120000;
  while(true){try{if((await context.request.get(base+'/Login',{timeout:5000})).ok())break}catch{}if(Date.now()>deadline)throw Error('Local preview did not start');await new Promise(r=>setTimeout(r,1000));}
  await context.request.get(base+'/apps/zenith/Dashboard',{timeout:120000,headers:{Authorization:'Basic '+Buffer.from('dashboard.preview.qa:'+process.env.PAYABLE_QA_PASSWORD).toString('base64')}});
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  for(const surface of ['apps','qapps']){
   const root=base+'/'+surface+'/zenith/Dashboard';
   await page.goto(root,{waitUntil:'domcontentloaded',timeout:120000});await page.locator('#homeActivityChart svg').waitFor();
   check(surface+' no failed dashboard source',await page.locator('#homeDashboard .home-notice[role=alert]').count()===0);
   const cards=page.locator('#homeDashboard .zsc');
   const values=(await cards.locator('.zsc-num').allTextContents()).map(x=>Number(x.replace(/[^0-9.-]/g,'')));
   assert.deepEqual(values,[1500.25,5250.5,320.25,220]);checks.push(surface+' corrected payable and original other KPI totals');
   check(surface+' no week/month card additions',await page.locator('#homeDashboard .home-kpi-periods').count()===0);
   check(surface+' no Quick Actions customization addition',await page.locator('#homeQuickActionSettings').count()===0);
   check(surface+' original Bank Recon shortcut',await page.locator('#homeDashboard .zdh-qa a').filter({hasText:'Bank Recon'}).count()===1);
   check(surface+' original card destination',await cards.nth(1).getAttribute('href')==='/'+surface+'/zenith/Purchase/PurchaseInvoices');
   const cardGeometry=await cards.evaluateAll(rows=>rows.map(x=>Math.round(x.getBoundingClientRect().top)));
   check(surface+' original four-card desktop row',new Set(cardGeometry).size===1);
   await page.locator('#homeDashboard .zsc-row').screenshot({path:output+'/'+surface+'-cards.png'});
   await page.goto(root+'?dashDate=2026-11-30&dashDateTo=2026-11-30',{waitUntil:'domcontentloaded'});await page.locator('#homeActivityChart svg').waitFor();
   check(surface+' payable remains an all-time balance',Number((await cards.nth(1).locator('.zsc-num').innerText()).replace(/[^0-9.-]/g,''))===5250.5);
   await page.setViewportSize({width:390,height:960});
   check(surface+' original mobile page has no overflow',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   await page.setViewportSize({width:1536,height:960});
  }
  check('No browser JavaScript errors',errors.length===0);
  fs.writeFileSync(output+'/browser.json',JSON.stringify({checks,errors},null,2));console.log('PAYABLE_RUNTIME_CHECKS_PASSED='+checks.length);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
