const {randomUUID} = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');

module.exports = async function({a,base,check,q,invoke,post,out}) {
    const suffix=randomUUID().slice(0,7), terminalId='QA_CREDIT_UI_'+suffix;
    await post('PosTerminals','createTerminal',{terminalId,terminalName:'Disposable customer total preview',facilityId:'POS_QA_A_FAC',stateCode:'33',isActive:'Y'});
    const session=await invoke('open',{terminalId,openingCash:'0'});
    const name='Combined credit '+suffix, phone='9'+String(Date.now()).slice(-9);
    const customer=await invoke('contact',{partyTypeEnumId:'PtyPerson',firstName:name,contactNumber:phone});
    async function bill(partyId=customer.partyId,customerPhone=phone) {
        const cart=await invoke('cart',{sessionId:session.sessionId});
        await invoke('add',{transactionId:cart.transactionId,productId:'POS_QA_A_P18',quantity:'1',taxOn:'Y'});
        await invoke('credit',{transactionId:cart.transactionId,customerPartyId:partyId,customerName:name,customerPhone});
        return cart.transactionId;
    }
    const ids=[await bill(),await bill(),await bill()];
    const p=await a.c.newPage(), errors=[];p.on('pageerror',error=>errors.push(error.message));
    await p.goto(base+'/apps/zenith/pos/CreditBills#bills');
    await p.locator('#credit-search').fill(name.toUpperCase());
    const total=p.locator('#credit-customer-summary');
    await total.waitFor({state:'visible'});
    check('name search automatically sums three same-customer bills at the top',await p.locator('.cbw-bill-row').count()===3 &&
        (await total.innerText()).includes('₹354.00') && (await total.innerText()).includes('3 unpaid bills') &&
        await total.evaluate(el=>el.getBoundingClientRect().bottom<=document.querySelector('#credit-list-host').getBoundingClientRect().top));
    check('workspace and total row use neutral backgrounds',await p.locator('#content').evaluate(el=>getComputedStyle(el).backgroundColor==='rgb(255, 255, 255)') &&
        await total.evaluate(el=>{const c=getComputedStyle(el).backgroundColor.match(/\d+/g).map(Number);return Math.max(...c.slice(0,3))-Math.min(...c.slice(0,3))<4;}));
    for(const width of [320,390,768,1024,1366,1920]) {
        await p.setViewportSize({width,height:900});
        check('neutral customer total fits '+width+'px',await total.evaluate(el=>el.getBoundingClientRect().right<=innerWidth+1) && await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    }
    await p.setViewportSize({width:1366,height:900});
    if(out)await p.screenshot({path:path.join(out,'credit-search-three-bills.png'),fullPage:true});
    async function collect(amount) {
        await total.getByRole('button',{name:'Settle Payment',exact:true}).click();
        await p.locator('.sm-opt[data-m="UPI"]').click();await p.locator('#settle-amt').fill(amount);
        const response=p.waitForResponse(r=>r.url().endsWith('/settleCustomerCredits'));
        await p.locator('#settle-confirm').click();
        check('customer collection succeeds',(await (await response).json()).success);
    }
    await collect('100');
    await p.waitForFunction(()=>document.querySelector('#credit-customer-summary strong')?.textContent==='₹254.00');
    check('partial collection updates the searched total and shows its recorded payment date',
        (await p.locator('.cbw-bill-row[data-tx="'+ids[0]+'"] .cbw-payment-date').innerText())!=='—');
    await collect('254');
    await p.waitForFunction(()=>document.querySelector('#credit-customer-summary strong')?.textContent==='₹0.00');
    check('search keeps the zero balance and final settlement date after payment',await p.locator('#credit-settle-customer').isDisabled() && (await total.innerText()).includes('Last settled:'));
    await p.locator('#credit-filter-btn').click();await p.locator('#credit-status').selectOption('all');
    await p.locator('#credit-filters').getByRole('button',{name:'Apply',exact:true}).click();
    check('each settled bill retains its recorded payment date',await p.locator('.cbw-bill-row').count()===3 &&
        (await p.locator('.cbw-payment-date').allTextContents()).every(text=>text.trim() && text.trim()!=='—'));
    const downloaded=p.waitForEvent('download');await p.locator('#credit-export').click();
    const csv=fs.readFileSync(await (await downloaded).path(),'utf8');
    check('export retains the recorded settlement dates',csv.includes('Settled on') && csv.trim().split('\n').length===4);
    await p.locator('.cbw-bill-row[data-tx="'+ids[0]+'"] .credit-history-btn').click();
    const history=p.locator('#pos-credit-history');
    await history.getByText('Balance after payment',{exact:true}).waitFor();
    check('simple history has essential totals and four payment columns',await history.locator('.pch-summary>div').count()===3 && await history.locator('thead th').count()===4 &&
        await history.locator('tbody tr').count()===2 && await history.getByText('Settled on',{exact:true}).isVisible());
    check('administrative fields and internal references stay out of normal repayment history',await history.locator('#pch-days').isHidden() &&
        !(await history.locator('tbody').innerText()).includes('POS-CUSTOMER:') && !(await history.locator('thead').innerText()).includes('Recorded by'));
    await history.locator('[data-close]').focus();
    await p.keyboard.press('Tab');
    check('collapsed history options remain keyboard accessible',await history.locator('.pch-advanced>summary').evaluate(el=>document.activeElement===el));
    const payments=q(`SELECT payment_date,amount FROM pos_payment WHERE transaction_id='${ids[0]}' ORDER BY payment_date,payment_id`);
    check('settlement dates and partial allocations persist in the database',payments.length===2 && payments.every(row=>row.payment_date) && payments.reduce((n,row)=>n+Number(row.amount),0)===118);
    if(out)await p.screenshot({path:path.join(out,'credit-simple-repayment-history.png'),fullPage:true});
    await p.setViewportSize({width:390,height:844});
    check('simple repayment history fits a phone',await history.locator('.pch-dialog').evaluate(el=>el.getBoundingClientRect().right<=innerWidth));
    if(out)await p.screenshot({path:path.join(out,'credit-simple-repayment-history-mobile.png'),fullPage:true});
    await p.keyboard.press('Escape');await p.setViewportSize({width:1366,height:900});
    await p.reload();await p.locator('#credit-search').fill(phone);
    await total.waitFor({state:'visible'});
    check('final settlement date survives a page reload',(await total.innerText()).includes('Last settled:') && (await total.innerText()).includes('₹0.00'));
    const duplicatePhone='8'+String(Date.now()).slice(-9), other=await invoke('contact',{partyTypeEnumId:'PtyPerson',firstName:name,contactNumber:duplicatePhone});
    await bill(other.partyId,duplicatePhone);
    await p.locator('#credit-refresh').click();await p.waitForFunction(()=>!document.querySelector('#credit-bills-root').hasAttribute('aria-busy'));await p.locator('#credit-search').fill(name);
    check('identical customer names never merge different account balances',await total.isHidden());
    check('customer-search and history screens have no browser errors',errors.length===0,errors);
    await p.close();
};
