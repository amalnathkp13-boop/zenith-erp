/* Disposable Accounting acceptance only. Never run against a customer tenant. */
const { chromium, webkit } = require('playwright');
const { execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const base = process.env.OWNER_QA_URL || 'http://localhost:18088';
assert.equal(base,'http://localhost:18088','This suite is restricted to the disposable local stack');
const output = process.env.OWNER_QA_OUTPUT || '/tmp/ideaerp-accounting-qa';
fs.mkdirSync(output,{recursive:true});
const results = [];
function pass(name) { results.push({name,passed:true}); console.log('PASS',name); }
function sql(query) { return execFileSync('docker',['exec','ideaerp-accounting-qa-db-1','psql','-U','moqui','-d','moqui','-Atc',query],{encoding:'utf8'}).trim(); }
function id(value) { assert.match(value,/^[A-Z0-9_a-z-]+$/); return "'" + value + "'"; }
function amount(query) { return Number(sql(query)); }
async function login(context) {
  const page=await context.newPage();
  await page.goto(base+'/Login');
  await page.locator('#login_form_organizationId').fill('CITEST_A');
  await page.locator('#login_form_username').fill('john.doe');
  await page.locator('#auth_password').fill('moqui'); // Public disposable CI account, never a live credential.
  await Promise.all([page.waitForURL(/\/(qapps|apps)\//),page.locator('#login_form button[type=submit]').click()]);
  await page.goto(base+'/apps/zenith/Accounting/Payments',{waitUntil:'domcontentloaded'});
  await page.locator('[data-content][aria-busy=false]').waitFor();
  return page;
}
(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try {
    const context=await browser.newContext({viewport:{width:1440,height:1024},serviceWorkers:'block'});
    context.setDefaultNavigationTimeout(60000);
    const page=await login(context);
    const root=page.locator('[data-owner-accounting]');
    const token=await root.getAttribute('data-token');
    const request=context.request;
    async function post(url,payload,csrf=token) {
      const response=await request.post(base+url,{form:{...(csrf?{moquiSessionToken:csrf}:{}),...payload}});
      const text=await response.text();
      let json; try { json=JSON.parse(text); } catch { json={saved:false,error:'Non-JSON response',status:response.status()}; }
      return {status:response.status(),...json};
    }
    const read=async()=>await(await request.get(base+'/apps/zenith/Accounting/ownerData')).json();
    const save=async(payload)=>post('/apps/zenith/Accounting/ownerSave',{payloadJson:JSON.stringify({date:(await read()).today,requestId:randomUUID(),...payload})});
    const setup=await post('/apps/zenith/Accounting/OwnerQa/setup',{fixturePrefix:'OWNQA'+Date.now().toString(36).toUpperCase()});
    assert.equal(setup.ready,true,JSON.stringify(setup));
    const fixture=setup.ids;
    let data=await read();
    assert(!data.parties.some(p=>p.id===fixture.foreign));
    assert(!data.invoices.some(i=>i.id===fixture.foreignBill));
    pass('Read lists exclude the other synthetic organization');
    assert(data.periods.some(p=>p.id===fixture.period));
    assert(!data.periods.some(p=>p.id===fixture.foreignPeriod));
    const cash=await save({kind:'ACCOUNT',name:'Synthetic shop cash',accountType:'CASH',amount:'10000'});
    assert(cash.saved,JSON.stringify(cash));
    data=await read();
    const cashId=sql(`select category from owner_money_record where record_id=${id(cash.recordId)}`);
    assert.equal(amount(`select actual_balance from financial_account where fin_account_id=${id(cashId)}`),10000);
    pass('Opening balance persists in the native financial account');
    const payload={kind:'RECEIVE',date:data.today,requestId:randomUUID(),partyId:fixture.customer,accountId:cashId,method:'CASH',amount:'2000',allocations:[{invoiceId:fixture.sale1,amount:'2000'}],advance:false,reference:'Synthetic receipt reference'};
    const receipt=await save(payload);
    assert(receipt.saved,JSON.stringify(receipt));
    assert.equal(amount(`select unpaid_total from invoice where invoice_id=${id(fixture.sale1)}`),3000);
    assert.equal(amount(`select actual_balance from financial_account where fin_account_id=${id(cashId)}`),12000);
    assert.equal(amount(`select sum(amount_applied) from payment_application where payment_id=${id(receipt.paymentId)}`),2000);
    pass('Partial customer receipt updates native application, dues and cash balance');
    const repeats=await Promise.all([save(payload),save(payload)]);
    assert(repeats.every(r=>r.saved&&r.repeated));
    assert.equal(amount(`select count(*) from owner_money_record where request_id=${id(payload.requestId)}`),1);
    assert.equal(amount(`select actual_balance from financial_account where fin_account_id=${id(cashId)}`),12000);
    assert(!(await save({...payload,amount:'2001'})).saved);
    pass('Concurrent retries save once and a changed retry is rejected');
    const payment=await save({kind:'PAY',partyId:fixture.supplier,accountId:cashId,method:'CASH',amount:'5000',allocations:[{invoiceId:fixture.purchase,amount:'5000'}],advance:false});
    assert(payment.saved,JSON.stringify(payment));
    assert.equal(amount(`select unpaid_total from invoice where invoice_id=${id(fixture.purchase)}`),3000);
    assert.equal(amount(`select actual_balance from financial_account where fin_account_id=${id(cashId)}`),7000);
    pass('Supplier payment reduces the payable and cash balance');
    const multi=await save({kind:'RECEIVE',partyId:fixture.customer,accountId:cashId,method:'CASH',amount:'4500',allocations:[{invoiceId:fixture.sale1,amount:'3000'},{invoiceId:fixture.sale2,amount:'1000'}],advance:true});
    assert(multi.saved,JSON.stringify(multi));
    assert.equal(amount(`select sum(unpaid_total) from invoice where invoice_id in (${id(fixture.sale1)},${id(fixture.sale2)})`),0);
    assert.equal(amount(`select unapplied_total from payment where payment_id=${id(multi.paymentId)}`),500);
    pass('Multiple bills settle with the remaining amount retained as an advance');
    const advance=await save({kind:'RECEIVE',partyId:fixture.customer,accountId:cashId,method:'CASH',amount:'250',allocations:[],advance:true});
    assert(advance.saved,JSON.stringify(advance));
    assert.equal(amount(`select unapplied_total from payment where payment_id=${id(advance.paymentId)}`),250);
    pass('Advance without an invoice retains its native unapplied total');
    const before=amount(`select actual_balance from financial_account where fin_account_id=${id(cashId)}`);
    const denied=[
      {kind:'PAY',partyId:fixture.supplier,method:'CASH',amount:'999999',allocations:[],advance:true},
      {kind:'RECEIVE',partyId:fixture.customer,method:'CASH',amount:'50',allocations:[{invoiceId:fixture.legacy,amount:'50'}],advance:false},
      {kind:'RECEIVE',accountId:fixture.foreignAccount,partyId:fixture.customer,method:'CASH',amount:'50',allocations:[],advance:true},
      {kind:'RECEIVE',partyId:fixture.foreign,method:'CASH',amount:'50',allocations:[],advance:true},
      {kind:'RECEIVE',partyId:fixture.customer,method:'CASH',amount:'50',allocations:[{invoiceId:fixture.foreignBill,amount:'50'}]},
      {kind:'RECEIVE',partyId:fixture.customer,method:'CASH',amount:'1.001',allocations:[],advance:true},
      {kind:'RECEIVE',partyId:fixture.customer,method:'UPI',amount:'50',allocations:[],advance:true},
      {kind:'RECEIVE',partyId:fixture.customer,method:'CASH',amount:'50',allocations:[],advance:false}
    ];
    const countBefore=amount('select count(*) from owner_money_record');
    const nativeBefore=sql('select (select count(*) from payment),(select count(*) from payment_application),(select count(*) from financial_account_trans)');
    for (const p of denied) {
      const rejection=await save({accountId:cashId,...p});
      assert(!rejection.saved,JSON.stringify(p));
      assert(rejection.error && rejection.error!=='Non-JSON response',JSON.stringify(rejection));
    }
    assert.equal(amount('select count(*) from owner_money_record'),countBefore);
    assert.equal(sql('select (select count(*) from payment),(select count(*) from payment_application),(select count(*) from financial_account_trans)'),nativeBefore);
    assert.equal(amount(`select actual_balance from financial_account where fin_account_id=${id(cashId)}`),before);
    pass('Invalid amount, insufficient funds, foreign party/bill, wrong account type and unassigned money roll back');
    const csrf=await post('/apps/zenith/Accounting/ownerSave',{payloadJson:JSON.stringify({...payload,requestId:randomUUID()})},null);
    assert(!csrf.saved);
    const getWrite=await request.get(base+'/apps/zenith/Accounting/ownerSave?payloadJson='+encodeURIComponent(JSON.stringify(payload)));
    assert(!((await getWrite.text()).includes('"saved" : true')));
    pass('Money writes require POST and a session CSRF token');
    const bank=await save({kind:'ACCOUNT',name:'Synthetic UPI bank',accountType:'BANK',amount:'0'});
    assert(bank.saved,JSON.stringify(bank));
    const bankId=sql(`select category from owner_money_record where record_id=${id(bank.recordId)}`);
    const transfer=await save({kind:'TRANSFER',accountId:cashId,otherAccountId:bankId,amount:'1000',description:'Synthetic deposit'});
    assert(transfer.saved,JSON.stringify(transfer));
    assert.equal(amount(`select actual_balance from financial_account where fin_account_id=${id(bankId)}`),1000);
    const expense=await save({kind:'EXPENSE',accountId:bankId,amount:'200',category:'Utilities',description:'Synthetic utility payment'});
    assert(expense.saved,JSON.stringify(expense));
    assert.equal(amount(`select actual_balance from financial_account where fin_account_id=${id(bankId)}`),800);
    const upi=await save({kind:'RECEIVE',partyId:fixture.customer,accountId:bankId,method:'UPI',amount:'100',allocations:[],advance:true,reference:'Synthetic UPI reference'});
    assert(upi.saved,JSON.stringify(upi));
    assert.equal(amount(`select actual_balance from financial_account where fin_account_id=${id(bankId)}`),900);
    pass('Cash-to-bank transfer, paid expense and UPI receipt persist correct balances');
    const edit=await post('/apps/zenith/Accounting/OwnerQa/paymentEdit',{paymentId:receipt.paymentId});
    assert(!edit.changed);
    assert.equal(amount(`select amount from payment where payment_id=${id(receipt.paymentId)}`),2000);
    pass('Recorded payment amount is protected from edits');
    const originalBalance=amount(`select actual_balance from financial_account where fin_account_id=${id(cashId)}`);
    const voidResult=await post('/apps/zenith/Accounting/OwnerQa/paymentStatus',{paymentId:receipt.paymentId,targetStatus:'PmntVoid'});
    assert(voidResult.changed,JSON.stringify(voidResult));
    assert.equal(amount(`select actual_balance from financial_account where fin_account_id=${id(cashId)}`),originalBalance-2000);
    assert.equal(amount(`select unpaid_total from invoice where invoice_id=${id(fixture.sale1)}`),2000);
    assert.equal(amount(`select sum(amount) from financial_account_trans where payment_id=${id(receipt.paymentId)}`),0);
    pass('Native payment void restores invoice dues and reverses cashbook once');
    const restored=await post('/apps/zenith/Accounting/OwnerQa/paymentStatus',{paymentId:receipt.paymentId,targetStatus:'PmntDelivered'});
    // Native status policy may reject reopening a void. If permitted, the cashbook must follow it exactly.
    if(restored.changed) {
      assert.equal(amount(`select actual_balance from financial_account where fin_account_id=${id(cashId)}`),originalBalance);
      pass('Re-delivery restores exactly one cashbook movement');
    } else pass('Native policy prevents reopening a void payment');
    data=await read();
    assert(data.movements.some(row=>row.reference==='Synthetic UPI reference' && row.advance===100));
    pass('Payment references and advance balances are visible in the workspace');
    const reversedExpense=await post('/apps/zenith/Accounting/OwnerQa/reverseExpense',{recordId:expense.recordId});
    assert(reversedExpense.changed,JSON.stringify(reversedExpense));
    const afterExpense=await read();
    assert(!afterExpense.expenses.some(row=>row.id===sql(`select fin_account_trans_id from owner_money_record where record_id=${id(expense.recordId)}`)));
    assert.equal(amount(`select actual_balance from financial_account where fin_account_id=${id(bankId)}`),1100);
    pass('A reversed paid expense leaves the active expense total and restores its account balance');
    const screenshots=[];
    for (const surface of ['apps','qapps']) {
      for (const screen of ['AcctgDashboard','Payments','CashBank','CustomerDues','SupplierDues','OwnerExpenses','OwnerReports']) {
        await page.goto(`${base}/${surface}/zenith/Accounting/${screen}`,{waitUntil:'domcontentloaded'});
        await page.locator('[data-content][aria-busy=false]').waitFor();
        assert.equal(await page.locator('[data-notice].oa-error:not([hidden])').count(),0,`${surface}/${screen}`);
        assert.equal(await page.locator('[data-content] .oa-loading').count(),0);
        if (screen==='OwnerReports') assert.equal(await page.getByText('Unavailable',{exact:true}).count(),1);
        if(surface==='apps' && ['AcctgDashboard','CustomerDues','Payments'].includes(screen)) {
          const file=`${surface}-${screen}.png`;await page.screenshot({path:path.join(output,file),fullPage:true});screenshots.push(file);
        }
      }
      pass(`${surface}: all seven screens render without page data errors`);
    }
    await page.goto(base+'/apps/zenith/Accounting/CustomerDues',{waitUntil:'domcontentloaded'});
    await page.locator('[data-content][aria-busy=false]').waitFor();
    await page.locator('[data-search]').fill('NoSuchSyntheticName');
    assert.equal(await page.getByText('No matching records',{exact:true}).count(),1);
    await page.locator('[data-search]').fill('');
    await page.locator('[data-content] [data-action=RECEIVE]').first().click();
    await page.locator('[data-money-dialog][open]').waitFor();
    await page.locator('input[name=amount]').fill('100');
    assert.equal(await page.locator('[data-payment-summary]').isVisible(),true);
    await page.screenshot({path:path.join(output,'receipt-dialog-desktop.png'),fullPage:true});
    await page.keyboard.press('Escape');
    pass('Search, prefilled collection and keyboard dismissal work');
    await page.goto(base+'/apps/zenith/Accounting/Payments',{waitUntil:'domcontentloaded'});
    await page.locator('[data-content][aria-busy=false]').waitFor();
    await page.locator('[data-write-actions] [data-action=RECEIVE]').click();
    await page.locator('select[name=partyId]').selectOption(fixture.customer);
    await page.locator('input[name=amount]').fill('10');
    await page.locator('select[name=accountId]').selectOption(cashId);
    await page.locator('[data-invoice-id]').evaluateAll(inputs=>inputs.forEach(input=>{input.value='';input.dispatchEvent(new Event('input',{bubbles:true}));}));
    await page.locator('input[name=advance]').check();
    await page.locator('[data-save]').click();
    await page.locator('[data-money-dialog][open]').waitFor({state:'hidden'});
    assert.equal(amount(`select actual_balance from financial_account where fin_account_id=${id(cashId)}`),originalBalance-1990);
    const downloadPromise=page.waitForEvent('download');
    await page.locator('[data-export]').click();
    const download=await downloadPromise;
    assert(download.suggestedFilename().endsWith('.csv'));
    pass('Receipt saves through the actual form and the CSV download starts');
    await page.goto(base+'/apps/zenith/Accounting/CustomerDues',{waitUntil:'domcontentloaded'});
    await page.locator('[data-content][aria-busy=false]').waitFor();
    await page.setViewportSize({width:390,height:844});
    await page.reload({waitUntil:'domcontentloaded'});
    await page.locator('[data-content][aria-busy=false]').waitFor();
    await page.screenshot({path:path.join(output,'customer-dues-mobile.png'),fullPage:true});
    assert(await page.locator('[data-owner-accounting]').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await page.locator('[data-write-actions] [data-action=RECEIVE]').click();
    await page.screenshot({path:path.join(output,'receipt-dialog-mobile.png'),fullPage:true});
    assert(await page.locator('[data-money-dialog]').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    pass('390px mobile records and payment form fit without content overflow');
    const safari=await webkit.launch({headless:true});
    try {
      const wc=await safari.newContext({storageState:await context.storageState(),viewport:{width:390,height:844}});
      const wp=await wc.newPage();
      await wp.goto(base+'/apps/zenith/Accounting/Payments',{waitUntil:'domcontentloaded'});
      await wp.locator('[data-content][aria-busy=false]').waitFor();
      await wp.locator('[data-write-actions] [data-action=RECEIVE]').click();
      assert(await wp.locator('[data-money-dialog]').evaluate(el=>el.open));
      await wp.screenshot({path:path.join(output,'webkit-receipt-mobile.png'),fullPage:true});
      pass('WebKit mobile renders records and opens the native payment dialog');
    } finally { await safari.close(); }
    fs.writeFileSync(path.join(output,'verification.json'),JSON.stringify({date:new Date().toISOString(),environment:'Disposable localhost:18088; synthetic CI organizations only',checks:results},null,2));
    console.log('Evidence',output);
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);fs.writeFileSync(path.join(output,'failed-check.json'),JSON.stringify({checks:results,error:error.message},null,2));process.exitCode=1;});
