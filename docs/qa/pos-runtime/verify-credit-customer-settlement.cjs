const crypto = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');

// Uses only the disposable POS fixture and real Contacts/POS services.
module.exports = async function({a, base, check, q, invoke, post, out}) {
    const session = await invoke('open', {terminalId:'POS_QA_A_TERM1', openingCash:'100'});
    const initial = await invoke('cart', {sessionId:session.sessionId});
    await invoke('void', {transactionId:initial.transactionId});
    const phone = '9' + String(Date.now()).slice(-9);
    const name = 'Synthetic settlement customer';
    const customer = await invoke('contact', {partyTypeEnumId:'PtyPerson', firstName:name, contactNumber:phone});
    const state = id => q(`SELECT status_id,paid_amount,customer_party_id FROM pos_transaction WHERE transaction_id='${id}'`)[0];
    const paymentCount = ids => Number(q(`SELECT count(*) AS n FROM pos_payment WHERE transaction_id IN (${ids.map(id=>`'${id}'`).join(',')})`)[0].n);
    const makeBill = async () => {
        const cart = await invoke('cart', {sessionId:session.sessionId});
        await invoke('add', {transactionId:cart.transactionId, productId:'POS_QA_A_P18', quantity:'10', taxOn:'N'});
        return cart.transactionId;
    };
    const first = await makeBill();
    for (const partyId of [undefined, 'WALKIN_POS_QA_A', 'POS_QA_A', 'POS_QA_B_CUST_SAME']) {
        const denied = await post('PosQaAcceptance','invoke', {op:'credit', transactionId:first, customerName:name, customerPhone:phone, ...(partyId?{customerPartyId:partyId}:{})});
        check('invalid credit customer is rejected by server', denied.status()===403 || (await denied.json()).errors?.length);
        check('walk-in, non-customer and foreign contacts cannot issue credit', state(first).status_id==='PtCreated' && paymentCount([first])===0);
    }
    const complete = id => invoke('credit', {transactionId:id, customerPartyId:customer.partyId, customerName:name, customerPhone:phone});
    await complete(first);
    const second = await makeBill(); await complete(second);
    const ids = [first,second];
    const request = (payments, balances={ [first]:'1000.00', [second]:'1000.00' }, transactionIds=ids) => ({
        customerPartyId:customer.partyId, transactionIds, balances, payments, settlementId:crypto.randomUUID()
    });
    const collect = async (input, extra={}) => {
        const response = await post('CreditBills', 'settleCustomerCredits', {payload:JSON.stringify(input), ...extra});
        return response.json();
    };
    const unprotected = await post('CreditBills','settleCustomerCredits', {payload:JSON.stringify(request([{method:'Card',amount:100}]))},a,false);
    check('combined collection requires the session CSRF token', [401,403].includes(unprotected.status()) && paymentCount(ids)===0,
        {status:unprotected.status(),body:await unprotected.text(),payments:paymentCount(ids)});
    for (const input of [request([{method:'Card',amount:2001}]), request([{method:'UPI',amount:-1}]),
        request([{method:'Card',amount:1.001}]), request([{method:'Card',amount:100}], {[first]:'999.00',[second]:'1000.00'}),
        request([{method:'Card',amount:100}], undefined, [first,first])]) {
        const result = await collect(input);
        check('invalid or stale combined collection leaves both bills untouched', !result.success && paymentCount(ids)===0, result);
    }
    const closedDrawer = await invoke('open', {terminalId:'POS_QA_A_TERM_NEG',openingCash:'0'});
    await invoke('close', {sessionId:closedDrawer.sessionId,closingCash:'0'});
    const rollback = await collect(request([{method:'Card',amount:100}, {method:'Cash',amount:1900}]), {sessionId:closedDrawer.sessionId});
    check('failed second tender rolls back every allocation', !rollback.success && paymentCount(ids)===0 && Number(state(first).paid_amount)===0, rollback);
    const partial = request([{method:'Card',amount:1200}]);
    let result = await collect(partial);
    check('combined partial collection pays oldest bill first', result.success && Number(result.outstanding)===800 && Number(state(first).paid_amount)===1000 && Number(state(second).paid_amount)===200, result);
    const count = paymentCount(ids);
    result = await collect(partial);
    check('retry of same collection records no duplicate tender', result.success && paymentCount(ids)===count, result);
    result = await collect({...partial,payments:[{method:'Card',amount:1000}]});
    check('same reference cannot collect a different amount', !result.success && paymentCount(ids)===count, result);
    const third = await makeBill(); await complete(third);
    const split = request([{method:'Card',amount:300},{method:'UPI',amount:1500}], {[second]:'800.00',[third]:'1000.00'}, [second,third]);
    const concurrent = await Promise.all([collect(split),collect(split)]);
    check('concurrent split retries settle exactly once', concurrent.every(r=>r.success&&r.fullyPaid) && Number(state(second).paid_amount)===1000 && Number(state(third).paid_amount)===1000, concurrent);

    // Leave two outstanding sample bills so the localhost preview remains reviewable.
    const fourth = await makeBill(); await complete(fourth);
    const fifth = await makeBill(); await complete(fifth);
    const page = a.p || await a.c.newPage();
    const errors=[]; page.on('pageerror',error=>errors.push(error.message));
    await page.goto(base+'/apps/zenith/pos/CreditBills#bills');
    await page.locator('#credit-search').waitFor();
    await page.locator('#credit-filter-btn').click();
    await page.locator('#credit-customer').selectOption(customer.partyId);
    await page.locator('#credit-filters').getByRole('button',{name:'Apply',exact:true}).click();
    const total = page.locator('#credit-customer-summary');
    await total.waitFor({state:'visible'});
    check('customer filter shows the full combined balance prominently above the bills',
        (await total.innerText()).includes('2 unpaid bills') && (await total.innerText()).includes('₹2,000.00') &&
        await total.evaluate(el=>el.getBoundingClientRect().bottom <= document.querySelector('#credit-list-host').getBoundingClientRect().top));
    await page.locator('#credit-filter-btn').click();
    await page.locator('#credit-from').fill('2099-01-01');
    await page.locator('#credit-filters').getByRole('button',{name:'Apply',exact:true}).click();
    check('customer balance includes every unpaid bill even outside the displayed date range',
        await page.locator('.cbw-bill-row').count()===0 && (await total.innerText()).includes('₹2,000.00'));
    await page.locator('#credit-filter-btn').click();await page.locator('#credit-from').fill('');
    await page.locator('#credit-filters').getByRole('button',{name:'Apply',exact:true}).click();
    await page.locator('#credit-search').fill(fourth);
    check('search cannot hide or reduce the selected customer total', (await total.innerText()).includes('₹2,000.00'));
    await page.locator('#credit-search').fill('');
    await page.locator('#credit-filter-btn').click();
    await page.locator('#credit-status').selectOption('outstanding');
    await page.locator('#credit-filters').getByRole('button',{name:'Apply',exact:true}).click();
    check('customer and status filters show only the two actual unpaid bills',await page.locator('.cbw-bill-row').count()===2);
    const downloaded=page.waitForEvent('download');await page.locator('#credit-export').click();
    const csv=fs.readFileSync(await (await downloaded).path(),'utf8');
    check('export contains only the customer bills shown',csv.trim().split('\n').length===3 && csv.includes(phone));
    await page.locator('.credit-history-btn').first().click();
    await page.locator('#pos-credit-history').getByText('Balance after payment',{exact:true}).waitFor();
    check('History remains available from the compact row',await page.locator('#pos-credit-history').isVisible());
    await page.keyboard.press('Escape');
    await page.locator('[data-cbw-action="more"]').first().click();
    check('compact row preserves view, print, copy and cancel actions',await page.locator('.cbw-row-menu button').count()===4);
    await page.keyboard.press('Escape');
    await total.getByRole('button',{name:'Settle Payment',exact:true}).click();
    check('customer balance opens collection for the complete outstanding amount', (await page.locator('#settle-amt').inputValue())==='2000.00');
    await page.locator('#settle-cancel').click();
    for (const width of [320,390,768,1024,1366,1920]) {
        await page.setViewportSize({width,height:900});
        check('customer summary fits '+width+'px', await total.evaluate(el=>el.getBoundingClientRect().right<=innerWidth+1));
        check('credit page has no horizontal overflow at '+width+'px',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
        check('bill actions remain on one aligned row at '+width+'px',await page.locator('.cbw-row-actions').evaluateAll(rows=>rows.every(row=>{
            const buttons=Array.from(row.children), centers=buttons.map(button=>{const b=button.getBoundingClientRect();return b.top+b.height/2;});
            return Math.max(...centers)-Math.min(...centers)<2;
        })));
        if(out && [390,1366,1920].includes(width))await page.screenshot({path:path.join(out,'credit-redesign-'+width+'.png'),fullPage:true});
    }
    await page.setViewportSize({width:1366,height:900});
    await total.getByRole('button',{name:'Settle Payment',exact:true}).click();
    await page.locator('.sm-opt[data-m="UPI"]').click();
    const collected=page.waitForResponse(response=>response.url().endsWith('/settleCustomerCredits'));
    await page.locator('#settle-confirm').click();
    check('customer total payment settles both bills through one request',
        (await (await collected).json()).success && Number(state(fourth).paid_amount)===1000 && Number(state(fifth).paid_amount)===1000);
    await page.waitForFunction(()=>document.querySelector('#credit-customer-summary strong')?.textContent==='₹0.00');
    check('settled customer summary updates immediately and disables collection',await page.locator('#credit-settle-customer').isDisabled());
    await makeBill();
    await page.goto(base+'/apps/zenith/pos/Terminal?sessionId='+session.sessionId);
    await page.waitForFunction(()=>typeof window.posCreditSale==='function' && window._posOffline);
    await page.locator('#pos-credit').click();
    await page.locator('#credit-name').waitFor();
    check('POS credit dialog requires a saved customer', await page.locator('#credit-add-customer').isHidden());
    await page.locator('#credit-name').fill(phone);
    await page.locator('.cc-row').filter({hasText:phone}).first().click();
    check('saved Contacts record fills credit phone', (await page.locator('#credit-phone').inputValue()).endsWith(phone));
    await page.locator('#credit-cancel').click();
    await page.waitForFunction(()=>window._posOffline.lookup('POS_QA_A_P18'));
    await a.c.setOffline(true);
    await page.waitForFunction(()=>window._posOffline.active());
    await page.locator('#pos-credit').click();
    await page.locator('#credit-name').fill('Unrecorded walk-in');
    await page.locator('#credit-phone').fill('9999999988');
    await page.locator('#credit-confirm').click();
    check('offline credit rejects an unrecorded walk-in without queueing a sale',
        (await page.locator('.ofl-error').innerText()).includes('saved in Contacts') && (await page.evaluate(()=>window._posOffline.getQueue())).length===0);
    await page.locator('#credit-name').fill(phone);
    await page.locator('.cc-row').filter({hasText:phone}).first().click();
    const sync = page.waitForResponse(response=>response.url().endsWith('/syncOfflineTransactions'));
    await page.locator('#credit-confirm').click();
    await page.locator('#posPaySave').click();
    check('offline saved-contact credit is queued once', (await page.evaluate(()=>window._posOffline.getQueue())).length===1);
    await a.c.setOffline(false);
    const synced=await (await sync).json();
    await page.waitForFunction(async()=>!(await window._posOffline.getQueue()).length);
    check('saved-contact credit syncs automatically on reconnect', synced.syncedCount===1 || synced.syncedIds?.length===1,synced);
    const sample = await makeBill(); await complete(sample);
    await page.goto(base+'/apps/zenith/pos/CreditBills#bills');
    await page.locator('#credit-search').waitFor();
    await page.locator('#credit-filter-btn').click();
    await page.locator('#credit-customer').selectOption(customer.partyId);
    await page.locator('#credit-status').selectOption('outstanding');
    await page.locator('#credit-filters').getByRole('button',{name:'Apply',exact:true}).click();
    check('final customer preview includes both outstanding bills',await page.locator('.cbw-bill-row').count()===2 && (await page.locator('#credit-customer-summary').innerText()).includes('₹2,000.00'));
    if(out)await page.screenshot({path:path.join(out,'credit-redesign-preview.png'),fullPage:true});
    check('credit screens have no JavaScript exceptions', errors.length===0, errors);
    console.log('Preview customer: '+name+' / '+phone+'; combined outstanding ₹2000.00');
};
