// Prove the native actions against DB state in the disposable H2 fixture, never production.
const assert=require('node:assert/strict'),{execFileSync}=require('node:child_process');
const {chromium}=require('playwright');
const base=process.env.DRIVE_UI_URL||'http://127.0.0.1:18096';
const db=process.env.DRIVE_UI_H2_URL||'jdbc:h2:tcp://127.0.0.1:19123/mem:drive-ui-qa';
assert(['localhost','127.0.0.1'].includes(new URL(base).hostname));
assert(/^jdbc:h2:tcp:\/\/(127\.0\.0\.1|localhost):\d+\/mem:drive-ui-qa$/.test(db));
assert.equal(process.env.DRIVE_UI_FIXTURE,'1');assert(process.env.SMOKE_PASS&&process.env.DRIVE_UI_H2_JAR);
function count(table,where='1=1'){
 assert(/^[A-Z_]+$/.test(table));
 const result=execFileSync('java',['-cp',process.env.DRIVE_UI_H2_JAR,'org.h2.tools.Shell','-url',db,'-user','sa','-password','','-sql',`SELECT COUNT(*) AS QA_COUNT FROM ${table} WHERE ${where}`],{encoding:'utf8'});
 const match=result.match(/QA_COUNT\s+(\d+)/);assert(match,result);return Number(match[1]);
}
const wait=async f=>{for(let i=0;i<40;i++){if(f())return;await new Promise(r=>setTimeout(r,100))}assert(f(),'Expected DB change')};
(async()=>{const browser=await chromium.launch({channel:process.env.DRIVE_UI_BROWSER||'msedge',headless:true});try{
for(const shell of ['apps','qapps']){
 const ctx=await browser.newContext({serviceWorkers:'block'});
 await ctx.route('**/*',r=>['localhost','127.0.0.1'].includes(new URL(r.request().url()).hostname)?r.continue():r.abort());
 const p=await ctx.newPage();p.setDefaultTimeout(15000);const writes=[];p.on('request',r=>{if(r.method()==='POST'&&/\/(saveDashLayout|resetDashLayout|createCategory|createAdjustment|createGatePass)$/.test(new URL(r.url()).pathname))writes.push(r.url())});
 await p.goto(base+'/Login');await p.locator('#login_form_organizationId').fill(process.env.DRIVE_UI_ORGANIZATION||'CITEST_A');await p.locator('#login_form_username').fill(process.env.SMOKE_USER||'john.doe');await p.locator('#login_form input[name="password"]').fill(process.env.SMOKE_PASS);await p.getByRole('button',{name:'Sign in',exact:true}).click();await p.waitForURL('**/zenith/**');
 const go=async route=>{await p.goto(base+'/'+shell+'/zenith/'+route);await p.waitForTimeout(200)};
 const toggle=async(name)=>{const input=p.locator('#DashLayoutForm input[name="'+name+'"]');if(shell==='apps')await input.click();else await input.locator('xpath=ancestor::*[@role="checkbox"][1]').click()};
 const prefWhere="USER_ID='EX_JOHN_DOE' AND PREFERENCE_KEY IN ('HOME_DASH_HIDDEN','HOME_DASH_ORDER','HOME_DASH_SIZE','HOME_DASH_SALES_PERIODS')";
 await go('Dashboard?showSettings=1');
 await toggle('w_modules');const beforeSave=writes.length;await p.locator('#DashLayoutForm_saveBtn').click();await wait(()=>count('USER_PREFERENCE',"USER_ID='EX_JOHN_DOE' AND PREFERENCE_KEY='HOME_DASH_HIDDEN' AND PREFERENCE_VALUE LIKE '%modules%'")===1);assert.equal(writes.length,beforeSave+1);
 await go('Dashboard?showSettings=1');await toggle('w_modules');const beforeClose=count('USER_PREFERENCE',prefWhere);await p.locator('.home-layout-links').getByRole('link',{name:'Close',exact:true}).click();assert.equal(count('USER_PREFERENCE',prefWhere),beforeClose,'Close does not save');
 await go('Dashboard?showSettings=1');const beforeReset=writes.length;await p.locator('.home-layout-links a,.home-layout-links button').filter({hasText:'Reset to Default'}).first().click();await wait(()=>count('USER_PREFERENCE',prefWhere+" AND PREFERENCE_VALUE IS NOT NULL")===0);assert.equal(writes.length,beforeReset+1);
 console.log('PASS',shell,'Save / Close / Reset preference DB contracts');
 const tag='DRIVE_UI_'+shell+'_'+Date.now();
 for(const [screen,id,trigger,transition,table,field]of[
  ['CreateCatalogue','NewCatalogueDialog','New Catalogue','createCategory','PRODUCT_CATEGORY','CATEGORY_NAME'],
  ['StockAdjustments','NewAdjDialog','New Adjustment','createAdjustment','STOCK_ADJUSTMENT','REMARKS'],
  ['GatePasses','NewGatePassDialog','Issue Gate Pass','createGatePass','GATE_PASS','REMARKS']]){
  await go('Inventory/'+screen);await p.getByText(trigger,{exact:true}).first().click();const form=p.locator('#'+id+' form');
  if(screen==='CreateCatalogue')await form.locator('[name="categoryName"]').fill(tag);
  else{
   const facility=screen==='StockAdjustments'?'newFacilityId':'facilityId';
   if(shell==='apps')await form.locator('select[name="'+facility+'"]').selectOption('DRIVE_UI_A');
   else {await form.locator('.q-select').nth(screen==='StockAdjustments'?0:1).click();await p.getByRole('option').filter({hasText:'QA Main Store'}).first().click()}
   await form.locator('textarea').fill(tag);
   if(screen==='GatePasses'){
    if(shell==='qapps'){await form.locator('.q-select').first().click();await p.getByRole('option').filter({hasText:'Returnable (RGP)'}).first().click()}
    const future=new Date(Date.now()+7*86400000).toISOString().slice(0,10);await form.locator('[name="expectedReturnDate"]').fill(future);
   }
  }
  const before=writes.length,assets=count('ASSET',"OWNER_PARTY_ID='CITEST_ORG_A'");
  await form.locator('button[type="submit"]').click();await wait(()=>count(table,field+"='"+tag+"'")===1);assert.equal(writes.length,before+1,'One native create request');assert.equal(count('ASSET',"OWNER_PARTY_ID='CITEST_ORG_A'"),assets,'Creation does not post stock');
  console.log('PASS',shell,transition,'exactly once, DB record and unchanged asset count');
 }
 await ctx.close();
}
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
