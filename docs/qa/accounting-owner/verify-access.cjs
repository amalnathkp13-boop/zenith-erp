const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {execFileSync}=require('node:child_process');
const {randomUUID}=require('node:crypto');
const base='http://localhost:18088';
(async()=>{const browser=await chromium.launch({channel:'chrome',headless:true});const checks=[];let entry;try{
  for(const [name,expectedWrite] of [['owner.qa.writer',true],['owner.qa.viewer',false],['owner.qa.noorg',false]]){
    const canWrite=name==='owner.qa.noorg'?true:expectedWrite;
    const context=await browser.newContext({serviceWorkers:'block'});const page=await context.newPage();
    await page.goto(base+'/Login');await page.locator('#login_form_organizationId').fill('CITEST_A');await page.locator('#login_form_username').fill(name);await page.locator('#auth_password').fill('moqui');
    await Promise.all([page.waitForURL(/\/(apps|qapps)\//),page.locator('#login_form button[type=submit]').click()]);
    await page.goto(base+'/apps/zenith/Accounting/Payments',{waitUntil:'domcontentloaded'});
    const response=await context.request.get(base+'/apps/zenith/Accounting/ownerData');const text=await response.text();
    let data;try{data=JSON.parse(text)}catch{data={error:'Access blocked'}}
    if(canWrite===null){assert(data.error);checks.push('Missing active business does not return accounting records');}
    else {
      assert.equal(data.canWrite,canWrite,JSON.stringify(data));
      const profitResponse=await context.request.get(base+'/apps/zenith/Accounting/ownerData',{params:{queryJson:JSON.stringify({view:'reports',from:'2026-02-15',to:'2026-02-15'})}});
      const profitData=await profitResponse.json();assert.equal(profitData.profit?.netProfit,240,JSON.stringify(profitData));
      assert.equal(profitData.profit.requiresLedgerSetup,false);
      assert(!data.parties.some(p=>p.id.endsWith('_FOREIGN')));
      assert.equal(await page.locator('[data-write-actions]').isVisible(),canWrite);
      const token=await page.locator('[data-owner-accounting]').getAttribute('data-token');
      const r=await context.request.post(base+'/apps/zenith/Accounting/ownerSave',{form:{moquiSessionToken:token,payloadJson:JSON.stringify({kind:'ACCOUNT',requestId:randomUUID(),accountType:'BANK',name:'Synthetic permission check',date:data.today,amount:'0'})}});
      let result;try{result=await r.json()}catch{result={saved:false}}assert.equal(result.saved,canWrite,JSON.stringify(result));
      if(name==='owner.qa.writer') {
        const bankId=execFileSync('docker',['exec','ideaerp-accounting-qa-db-1','psql','-U','moqui','-d','moqui','-Atc',`select category from owner_money_record where record_id='${result.recordId}'`],{encoding:'utf8'}).trim();
        const bill=data.invoices.find(row=>row.direction==='RECEIVE' && row.id.startsWith('OWNQA') && row.id.endsWith('_SALE1') && row.due>=1);
        assert(bill);
        const receipt=await context.request.post(base+'/apps/zenith/Accounting/ownerSave',{form:{moquiSessionToken:token,payloadJson:JSON.stringify({kind:'RECEIVE',requestId:randomUUID(),partyId:bill.partyId,accountId:bankId,method:'BANK',amount:'1',date:data.today,allocations:[{invoiceId:bill.id,amount:'1'}],advance:false})}});
        const receiptResult=await receipt.json();assert(receiptResult.saved,JSON.stringify(receiptResult));
        checks.push('Accountant records and applies an invoice payment without administrator privileges');
        // Undo, by the same person. The bill owes the money again.
        const undone=await(await context.request.post(base+'/apps/zenith/Accounting/ownerSave',{form:{moquiSessionToken:token,payloadJson:JSON.stringify({kind:'REVERSE',requestId:randomUUID(),recordId:receiptResult.recordId})}})).json();assert(undone.saved,JSON.stringify(undone));
        const again=await(await context.request.get(base+'/apps/zenith/Accounting/ownerData')).json();assert.equal(again.invoices.find(row=>row.id===bill.id).due,bill.due);entry=receiptResult.recordId;checks.push('Accountant can undo a wrong entry');
        // Only the platform administrator switches money entry for a shop.
        const db=q=>execFileSync('docker',['exec','ideaerp-accounting-qa-db-1','psql','-U','moqui','-d','moqui','-Atc',q],{encoding:'utf8'}).trim();
        const switched=()=>db("select coalesce((select setting_value from company_settings where organization_party_id='CITEST_ORG_A' and setting_key='OWNER_CASHBOOK_ENABLED'),'')"),setting=switched();
        db("insert into saas_tenant(tenant_id,organization_party_id,tenant_name,status_id,plan_id) values('OWNQA_TENANT','CITEST_ORG_A','Synthetic tenant','SaasTenantActive','CRM_ONLY') on conflict do nothing");
        try{await context.request.post(base+'/apps/zenith/saas-admin/TenantDetail/setMoneyEntry',{form:{moquiSessionToken:token,tenantId:'OWNQA_TENANT',moneyEntryMode:setting==='N'?'Y':'N'}});assert.equal(switched(),setting);}
        finally{db("delete from saas_tenant where tenant_id='OWNQA_TENANT'");}
        checks.push('Shop staff cannot use the SaaS Admin money entry switch');
      }
      if(!canWrite){assert(entry);const undo=await context.request.post(base+'/apps/zenith/Accounting/ownerSave',{form:{moquiSessionToken:token,payloadJson:JSON.stringify({kind:'REVERSE',requestId:randomUUID(),recordId:entry})}});assert(!/"saved":true/.test(await undo.text()));}
      checks.push(name==='owner.qa.noorg'?'Login selects the authorized business when the saved organization is missing':canWrite?'Accountant can read and record an account without administrator privileges':'Auditor can read; write controls hidden and direct save denied');
    }
    await context.close();
  }
  fs.writeFileSync('/tmp/ideaerp-accounting-qa/access-verification.json',JSON.stringify({checks:checks.map(name=>({name,passed:true}))},null,2));console.log(checks.join('\n'));
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
