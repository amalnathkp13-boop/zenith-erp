// Read-only UI checks on an existing disposable localhost tenant. No plan/payment actions are clicked.
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const base=process.env.SUB_NAV_BASE||'http://127.0.0.1:18190';
assert.ok(['127.0.0.1','localhost'].includes(new URL(base).hostname),'Disposable localhost only');
const username=process.env.SUB_NAV_USER,password=process.env.SUB_NAV_PASSWORD;
assert.ok(username&&password,'Set SUB_NAV_USER and SUB_NAV_PASSWORD for a disposable localhost tenant');
(async()=>{const browser=await chromium.launch({headless:true,executablePath:process.env.SUB_NAV_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'});try{
 const context=await browser.newContext({viewport:{width:1440,height:1000},serviceWorkers:'block'});
 await context.route('**/*',r=>r.request().url().startsWith(base+'/')?r.continue():r.abort());
 const login=await context.request.get(base+'/apps/zenith/Dashboard',{headers:{Authorization:'Basic '+Buffer.from(username+':'+password).toString('base64')}});
 assert.equal(login.status(),200);const page=await context.newPage(),visits=[];
 page.on('framenavigated',f=>{if(f===page.mainFrame())visits.push(f.url())});
 for(const shell of ['apps','qapps'])for(const entry of ['profile','tile']){
  const dashboard='/'+shell+'/zenith/Dashboard',subscription='/'+shell+'/zenith/my-subscription';
  await page.goto(base+dashboard,{waitUntil:'domcontentloaded'});await page.locator('#homeDashboard').waitFor();
  if(entry==='profile'){
   await page.locator(shell==='apps'?'#z-avatar':'.zqtb-avatar').first().click();
   const link=page.locator('#z-profile-menu').getByRole('link',{name:'My Subscription',exact:true});
   assert.equal(new URL(await link.getAttribute('href'),base).pathname,subscription);
   await link.click();
  }else{
   const link=page.locator('#homeDashboard').getByRole('link',{name:'My Subscription',exact:true});
   await link.scrollIntoViewIfNeeded();assert.equal(new URL(await link.getAttribute('href'),base).pathname,subscription);await link.click();
  }
  await page.waitForURL(u=>u.pathname.replace(/\/$/,'')===subscription);await page.locator('.mysub-wrap').waitFor();
  await page.getByRole('heading',{name:'My Subscription',exact:true}).waitFor();
  assert.ok(await page.locator(shell==='apps'?'#z-sidebar':'#zq-sidebar').isVisible());
  if(process.env.SUB_NAV_OUT)await page.screenshot({path:process.env.SUB_NAV_OUT+'/'+shell+'-'+entry+'-subscription.png'});
  await page.getByRole('link',{name:'Back to Dashboard',exact:true}).click();
  await page.waitForURL(u=>u.pathname.replace(/\/$/,'')===dashboard);await page.locator('#homeDashboard').waitFor();
  console.log('PASS '+shell+' '+entry+' → matching subscription layout → matching Dashboard');
 }
 assert.ok(visits.every(u=>!new URL(u).pathname.startsWith('/vapps/')),'Navigation must not enter vapps');
 console.log('PASS no vapps navigation; no subscription or payment writes');
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exit(1)});
