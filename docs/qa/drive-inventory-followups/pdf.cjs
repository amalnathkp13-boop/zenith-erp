const assert=require('node:assert/strict'),fs=require('node:fs'),{chromium}=require('playwright');
assert.equal(process.env.DRIVE_UI_FIXTURE,'1');assert(process.env.SMOKE_PASS);
const base=process.env.DRIVE_UI_URL||'http://localhost:18096';assert(['localhost','127.0.0.1'].includes(new URL(base).hostname));
(async()=>{const browser=await chromium.launch({channel:'msedge'}),ctx=await browser.newContext({serviceWorkers:'block'}),p=await ctx.newPage();try{
 await ctx.route('**/*',r=>['localhost','127.0.0.1'].includes(new URL(r.request().url()).hostname)?r.continue():r.abort());
 await p.goto(base+'/Login');await p.locator('#login_form_organizationId').fill('CITEST_A');await p.locator('#login_form_username').fill('john.doe');await p.locator('#login_form input[name=password]').fill(process.env.SMOKE_PASS);await p.getByRole('button',{name:'Sign in',exact:true}).click();await p.waitForURL('**/zenith/**');
 fs.mkdirSync('tmp/followup-evidence',{recursive:true});
 for(const [name,query] of [['all',''],['filtered','&searchText=QA%20Sample%20Product%2002'],['empty','&searchText=NO_FOLLOWUP_MATCH'],['supplier','&supplierFilter=QA%20Supplier%20%26%20Sons'],['category','&categoryFilter=QA%20Followup%20Group']]){
  const r=await ctx.request.get(base+'/apps/zenith/Inventory/ExpiryDashboard/printExpiry?withinDays=all'+query);
  assert.equal(r.status(),200);assert.match(r.headers()['content-type'],/application\/pdf/);assert.match(r.headers()['content-disposition']||'',/expiry-risk-report\.pdf/);
  const bytes=await r.body();assert.equal(bytes.subarray(0,5).toString(),'%PDF-');assert(bytes.subarray(-100).includes(Buffer.from('%%EOF')));fs.writeFileSync('tmp/followup-evidence/final-'+name+'.pdf',bytes);console.log('PASS PDF',name,r.status(),bytes.length,'bytes');
 }
 const anonymous=await browser.newContext();const denied=await anonymous.request.get(base+'/apps/zenith/Inventory/ExpiryDashboard/printExpiry?withinDays=all');assert(!/application\/pdf/.test(denied.headers()['content-type']||''),'Anonymous requests must not receive a report');await anonymous.close();console.log('PASS PDF authentication boundary');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1});
