/* Synthetic disposable runtime only. Never install ProfitQa.xml in production. */
const {chromium,webkit}=require('playwright');
const {execFileSync}=require('node:child_process');
const {randomUUID}=require('node:crypto');
const fs=require('node:fs');const assert=require('node:assert/strict');
const base='http://localhost:18088',out='/tmp/ideaerp-profit-qa';fs.mkdirSync(out,{recursive:true});
const checks=[];const pass=name=>{checks.push({name,passed:true});console.log('PASS',name)};
const sql=q=>execFileSync('docker',['exec','ideaerp-accounting-qa-db-1','psql','-U','moqui','-d','moqui','-Atc',q],{encoding:'utf8'}).trim();
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
 const ctx=await browser.newContext({viewport:{width:1440,height:1024},serviceWorkers:'block'});ctx.setDefaultNavigationTimeout(90000);
 const page=await ctx.newPage();await page.goto(base+'/Login',{waitUntil:'domcontentloaded'});
 await page.locator('#login_form_organizationId').fill('CITEST_A');await page.locator('#login_form_username').fill('john.doe');await page.locator('#auth_password').fill('moqui');
 await Promise.all([page.waitForURL(/\/(qapps|apps)\//),page.locator('#login_form button[type=submit]').click()]);
 await page.goto(base+'/apps/zenith/Accounting/OwnerReports',{waitUntil:'domcontentloaded'});await page.locator('[data-content][aria-busy=false]').waitFor();
 const token=await page.locator('[data-owner-accounting]').getAttribute('data-token');
 const post=async(path,payload)=>{const r=await ctx.request.post(base+'/apps/zenith/Accounting/'+path,{form:{moquiSessionToken:token,...payload}});const t=await r.text();try{return JSON.parse(t)}catch{throw Error(path+' '+r.status()+' '+t.slice(0,1000))}};
 const read=async(from='2026-02-15',to=from)=>{const r=await ctx.request.get(base+'/apps/zenith/Accounting/ownerData',{params:{queryJson:JSON.stringify({view:'reports',from,to})}});const d=await r.json();assert(!d.error,JSON.stringify(d));return d};
 const save=payload=>post('ownerSave',{payloadJson:JSON.stringify({date:'2026-02-15',requestId:randomUUID(),...payload})});
 const scenario=async(name)=>{const r=await post('ProfitQa/scenario',{scenario:name});assert(r.changed,JSON.stringify(r));return(await read()).profit};
 if(!sql("select transaction_id from pos_transaction where transaction_id='PROFQA_POS'")){const setup=await post('ProfitQa/setup',{});assert(setup.ready,JSON.stringify(setup));}
 let d=await read();assert([280,240].includes(d.profit.netProfit),JSON.stringify(d.profit));
 assert.equal(Number(sql("select unit_cost from asset_detail where description='POS sale PROFQA_POS'")),60);
 assert.equal(Number(sql("select quantity_on_hand_total from asset where asset_id='PROFQA_STOCK'")),10);
 pass('Real POS stock issue stores sale-time cost and preserves expected stock quantity');
 const cash=await save({kind:'ACCOUNT',name:'Synthetic profit cash',accountType:'CASH',amount:'1000'});assert(cash.saved,JSON.stringify(cash));
 const cashId=sql("select category from owner_money_record where record_id='"+cash.recordId+"'");
 if(d.profit.netProfit===280){const expense=await save({kind:'EXPENSE',accountId:cashId,amount:'40',category:'Utilities',description:'Synthetic profit operating cost'});assert(expense.saved,JSON.stringify(expense));}
 sql("insert into pos_stock_wastage (wastage_id,organization_party_id,wastage_date,product_id,quantity,unit_cost,total_loss) values ('PROFQA_ZERO_WASTE','CITEST_ORG_A','2026-02-15 12:00:00','PROFQA_UNKNOWN',1,0,0) on conflict (wastage_id) do nothing");
 let p=(await read()).profit;
 assert.deepEqual([p.sales,p.returns,p.netSales,p.costOfGoods,p.grossProfit,p.operatingExpenses,p.stockLoss,p.netProfit],[1120,180,940,600,340,70,30,240]);assert(p.complete&&!p.estimated&&!p.requiresLedgerSetup);
 pass('Profit equals 240 after discount, GST exclusion, good return, expenses, partial claim and stock loss');
 pass('Linked POS invoice, drafts, voids and another organization are excluded');
 const source=sql("select transaction_number,grand_total,payable_amount,subtotal from pos_transaction where transaction_id='PROFQA_POS'");
 const bank=await save({kind:'ACCOUNT',name:'Synthetic profit bank',accountType:'BANK',amount:'0'});assert(bank.saved,JSON.stringify(bank));
 const bankId=sql("select category from owner_money_record where record_id='"+bank.recordId+"'");
 for(const payload of [{kind:'TRANSFER',accountId:cashId,otherAccountId:bankId,amount:'100'},{kind:'RECEIVE',accountId:cashId,partyId:'CITEST_A_CUST',method:'CASH',amount:'50',allocations:[],advance:true}]){const r=await save(payload);assert(r.saved,JSON.stringify(r));}
 assert.equal((await read()).profit.netProfit,240);pass('Opening balances, account transfer and customer advance do not change profit');
 assert.equal((await scenario('changeCosts')).netProfit,240);pass('Later purchase cost changes cannot rewrite snapshotted sale profit');
 assert.equal((await scenario('damaged')).netProfit,120);assert.equal((await scenario('good')).netProfit,240);pass('Damaged returns retain goods cost; good returns reverse original cost');
 p=await scenario('unknown');assert.equal(p.netProfit,null);assert.equal(p.missingCostCount,1);assert(!p.complete);pass('Missing cost blocks the total instead of using MRP or zero cost');
 assert.equal((await scenario('unknownVoid')).netProfit,240);
 assert.equal((await scenario('returnLater')).netProfit,300);assert.equal((await read('2026-03-15')).profit.netProfit,-60);assert.equal((await scenario('returnRestore')).netProfit,240);pass('A later-month return uses the original sale-time cost');
 assert.equal(sql("select transaction_number,grand_total,payable_amount,subtotal from pos_transaction where transaction_id='PROFQA_POS'"),source);pass('Profit reads leave source bill number and amounts unchanged');
 p=await scenario('edgeCases');assert.equal(p.netProfit,300.5,JSON.stringify(p));assert(p.complete&&p.estimated);assert.equal((await scenario('edgeCasesVoid')).netProfit,240);pass('Tax-inclusive legacy invoice, real zero after discount, service, credit note, rounding and foreign currency are handled');
 async function checkUi(p,browserName){for(const surface of ['apps','qapps']){await p.goto(`${base}/${surface}/zenith/Accounting/OwnerReports`,{waitUntil:'domcontentloaded'});await p.locator('[data-content][aria-busy=false]').waitFor();await p.locator('[data-periods] summary').click();await p.locator('[data-dates] input[name=dashDate]').fill('2026-02-15');await p.locator('[data-dates] input[name=dashDateTo]').fill('2026-02-15');await p.locator('[data-dates] button[type=submit]').click();await p.locator('[data-content][aria-busy=false]').waitFor();assert.match(await p.locator('[data-profit-amount]').innerText(),/240/);assert.equal(await p.getByText('Financial period',{exact:true}).count(),0);assert(await p.locator('[data-owner-accounting]').evaluate(el=>el.scrollWidth<=el.clientWidth+1));await p.screenshot({path:`${out}/${browserName}-${surface}-profit.png`,fullPage:true});}pass(`${browserName}: automatic profit displayed on apps and qapps without ledger controls`);}
 await checkUi(page,'chrome-desktop');await page.setViewportSize({width:390,height:844});await checkUi(page,'chrome-mobile');
 await scenario('unknown');await page.locator('[data-periods] summary').click();await page.locator('[data-dates] button[type=submit]').click();await page.locator('[data-content][aria-busy=false]').waitFor();assert.match(await page.locator('[data-profit-amount]').innerText(),/Cost details needed/);await page.screenshot({path:out+'/missing-cost-mobile.png',fullPage:true});await scenario('unknownVoid');pass('Missing-cost state is visible on phone layout');
 const wk=await webkit.launch({headless:true});try{const wc=await wk.newContext({storageState:await ctx.storageState(),viewport:{width:390,height:844}});const wp=await wc.newPage();await checkUi(wp,'webkit-mobile');}finally{await wk.close();}
 fs.writeFileSync(out+'/verification.json',JSON.stringify({date:new Date().toISOString(),environment:'Synthetic disposable localhost:18088',checks},null,2));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);fs.writeFileSync(out+'/failed.json',JSON.stringify({checks,error:e.message},null,2));process.exitCode=1;});
