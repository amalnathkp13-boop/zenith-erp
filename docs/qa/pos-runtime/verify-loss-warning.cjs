// Loss warning: the mark on the bill, the question before payment, and the line in the owner's nightly message.
// Disposable tenants only. The gateway address below answers nothing, so no message ever leaves the test.
const {randomUUID}=require('node:crypto');
const path=require('node:path');

module.exports=async function({a,foreign,base,check,q,invoke,post,out}) {
    const terminalId='QA_LOSS_'+randomUUID().slice(0,7), counter='Loss counter '+terminalId.slice(-7), COST=78;
    const probe=async params=>(await post('PosQaAcceptance','whatsAppProbe',params)).json();
    const cart=async(params,actor=a)=>{const response=await post('Terminal','ajaxCart',{taxOn:'N',...params},actor);return response.ok()?response.json():{success:false,status:response.status()};};
    await post('PosTerminals','createTerminal',{terminalId,terminalName:counter,facilityId:'POS_QA_A_FAC',stateCode:'33',isActive:'Y'});
    const {sessionId}=await invoke('open',{terminalId,openingCash:'0'});
    const bill=async(unitPrice,extra={})=>{
        const {transactionId}=await invoke('cart',{sessionId,reuseOpenCart:'false'});
        await invoke('add',{transactionId,productId:'POS_QA_A_P18',quantity:'1',unitPrice:String(unitPrice),taxOn:'N',...extra});
        return transactionId;
    };
    const look=transactionId=>cart({action:'refresh',transactionId,sessionId});
    const sell=async(transactionId,amount)=>{await invoke('pay',{transactionId,paymentMethod:'Card',amount:String(amount)});await invoke('complete',{transactionId});return transactionId;};
    const page=await a.c.newPage(), errors=[];page.on('pageerror',error=>errors.push(error.message));
    try {
        await probe({lossCost:''});
        const plain=await bill(70);
        check('no saved purchase price means no warning',(await look(plain)).items[0].atLoss===false);
        await page.setViewportSize({width:1366,height:768});
        await page.goto(`${base}/apps/zenith/pos/Terminal?sessionId=${sessionId}&transactionId=${plain}&taxOn=N`);
        await page.locator('#pos-pay-cash').click();await page.locator('#posCashTenderOverlay').waitFor();
        check('a shop that enters no purchase price goes straight to payment',await page.locator('.pos-loss-note,#pos-loss-warning').count()===0);
        await page.locator('#posCashCancel').click();
        await page.reload();await page.waitForFunction(()=>typeof window.posCreditSale==='function');await page.evaluate(()=>window.posCreditSale());
        check('Credit still opens at once when nothing sells at a loss',await page.locator('#credit-name').isVisible());
        await page.goto('about:blank');
        await probe({lossCost:'0'});
        check('a purchase price of zero is treated as not entered',(await look(plain)).items[0].atLoss===false);
        await invoke('void',{transactionId:plain});

        await probe({lossCost:String(COST)});
        const low=await bill(70), reply=await look(low);
        check('a price below the purchase price is marked',reply.items[0].atLoss===true,reply.items[0]);
        check('the purchase price is never sent to the billing screen',!/purchasePrice|unitCost/i.test(JSON.stringify(reply))&&!Object.values(reply.items[0]).some(value=>Number(value)===COST),reply.items[0]);
        // The bill shows 80 with GST inside (67.80 without it). The owner typed 78, so this must not warn.
        await post('SalesMode','createMode',{modeName:'Disposable inclusive loss',modeCode:'QALOSS',priceSource:'PpsFixedProduct',isTaxInclusive:'Y',requireCustomer:'N'});
        const salesModeId=q("SELECT sales_mode_id FROM pos_sales_mode WHERE organization_party_id='POS_QA_A' AND mode_code='QALOSS'")[0].sales_mode_id;
        const inclusive=await bill(80,{salesModeId,taxOn:'Y'}), inside=(await look(inclusive)).items[0];
        const line=q(`SELECT unit_price,taxable_amount FROM pos_transaction_item WHERE transaction_id='${inclusive}'`)[0];
        check('GST inside the price does not cause a false warning',Number(line.unit_price)===80&&Math.abs(Number(line.taxable_amount)-67.8)<0.01&&inside.atLoss===false,{line,inside});
        await invoke('void',{transactionId:inclusive});
        const equal=await bill(COST);
        check('selling at the purchase price is not a loss',(await look(equal)).items[0].atLoss===false);
        const discounted=await bill(100);
        check('a full price has no mark',(await look(discounted)).items[0].atLoss===false);
        const discount=await cart({action:'applyDiscount',transactionId:discounted,sessionId,billDiscType:'pct',billDiscValue:'25'});
        check('a bill discount that goes below the purchase price is marked',discount.success&&(await look(discounted)).items[0].atLoss===true,discount);
        const free=await bill(0);
        check('a free item keeps its own approval and is not a loss line',(await look(free)).items[0].atLoss===false);
        const outside=await cart({action:'refresh',transactionId:low,sessionId},foreign);
        check('another shop cannot read the mark',!(outside.items||[]).length,outside);
        for(const transactionId of [free,discounted,equal,low]) await invoke('void',{transactionId});

        const screenBill=await bill(70,{quantity:'100'});
        await page.setViewportSize({width:1366,height:768});
        await page.goto(`${base}/apps/zenith/pos/Terminal?sessionId=${sessionId}&transactionId=${screenBill}&taxOn=N`);
        const note=page.locator('.pos-cart .pos-loss-note'), ask=page.locator('#pos-loss-warning');
        // Cash opens as a dialog, or as a panel in the summary once the summary has been redrawn.
        const tender=page.locator('#posCashTenderOverlay,.pos-cash-panel').first(), cancel=page.locator('#posCashCancel,.pos-cash-cancel').first();
        await note.waitFor();
        check('the bill line says it is selling at a loss',await note.count()===1&&await note.innerText()==='Selling at a loss');
        await page.locator('#pos-pay-cash').click();await ask.waitFor();
        const words=await ask.innerText();
        check('payment asks first, names the item and price, and hides the purchase price',words.includes('Disposable POS A P18')&&words.includes('70')&&!words.includes(String(COST)),words);
        await page.screenshot({path:path.join(out,'loss-warning.png')});
        await page.keyboard.press('Escape');await ask.waitFor({state:'detached'});
        check('leaving the question starts no payment and selects the price',await tender.count()===0&&await page.evaluate(()=>document.activeElement.classList.contains('aj-p')));
        await page.locator('#pos-credit').click();await ask.waitFor();await ask.locator('[data-change]').click();
        check('credit asks too',await page.locator('#posCreditOverlay').count()===0);
        await page.locator('#pos-split').click();await ask.waitFor();await ask.locator('[data-change]').click();
        check('split asks too',await page.locator('.pos-split-panel').count()===0);
        for(const width of [320,390,768,1366]) {
            await page.setViewportSize({width,height:800});await page.evaluate(()=>document.querySelector('#pos-pay-cash').click());await ask.waitFor();
            check('the question fits '+width+'px',await ask.evaluate(box=>{const at=box.getBoundingClientRect();return at.left>=0&&at.right<=innerWidth+1&&at.bottom<=innerHeight+1;}));
            await page.keyboard.press('Escape');await ask.waitFor({state:'detached'});
        }
        await page.locator('#pos-pay-cash').click();await ask.waitFor();await ask.locator('[data-sell]').click();
        await tender.waitFor();
        await cancel.click();
        await page.locator('#pos-pay-cash').click();await tender.waitFor();
        check('the same price is asked only once',await ask.count()===0);
        await cancel.click();
        // Credit opens at once, so the popup itself asks when the fresh bill shows a loss the page did not know about.
        const credit=page.locator('#posCreditOverlay'), open=()=>page.evaluate(()=>window.posCreditSale());
        const show=async transactionId=>{await page.goto(`${base}/apps/zenith/pos/Terminal?sessionId=${sessionId}&transactionId=${transactionId}&taxOn=N`);await page.waitForFunction(()=>typeof window.posCreditSale==='function');};
        await probe({lossCost:''});
        const late=await bill(70);await show(late);await probe({lossCost:String(COST)});
        await open();await ask.waitFor();await ask.locator('[data-change]').click();
        check('Credit asks when the purchase price was saved after the page opened',await credit.count()===0);
        await open();await ask.waitFor();await ask.locator('[data-sell]').click();
        await page.waitForFunction(()=>document.querySelector('#credit-confirm')?.disabled===false);
        check('Credit continues after Sell anyway without asking twice',await ask.count()===0&&await credit.count()===1);
        await invoke('void',{transactionId:late});
        const reduced=await bill(100);await show(reduced);
        await page.route('**/ajaxCart',async route=>{if((route.request().postData()||'').includes('action=refresh'))await new Promise(done=>setTimeout(done,700));await route.continue();});
        await page.evaluate(()=>window.posDiscount());await page.locator('#pd-bill').fill('25');await page.locator('#pd-apply').click();
        await page.locator('#posDiscountOverlay').waitFor({state:'detached'});await open();await ask.waitFor();
        check('Credit asks when a discount below the purchase price is still being shown',(await ask.innerText()).includes('less discount'));
        await ask.locator('[data-change]').click();await page.unroute('**/ajaxCart');
        await invoke('void',{transactionId:reduced});
        // A rate refused during a tax or mode switch can be left in the box without being saved.
        const unsaved=await bill(100);await show(unsaved);
        await page.locator('.pos-cart .aj-p').first().evaluate(input=>{input.value='70';});
        await open();await ask.waitFor();
        const kept=(await look(unsaved)).items[0];
        check('Credit saves a rate left in the box and asks about the loss',(await ask.innerText()).includes('70')&&Number(kept.price)===70&&kept.atLoss===true,kept);
        await ask.locator('[data-change]').click();
        await invoke('void',{transactionId:unsaved});
        await sell(screenBill,7000);
        const saved=q(`SELECT status_id,payable_amount FROM pos_transaction WHERE transaction_id='${screenBill}'`)[0];
        check('staff can still sell and the bill amount is unchanged',saved.status_id==='PtCompleted'&&Number(saved.payable_amount)===7000,saved);
        check('billing has no browser errors',errors.length===0,errors);

        // The message lists the three biggest losses and earlier tests leave losses behind. The sales checked here are of
        // 100 pieces, so they come first. These small losses fill the rest of the list.
        for(let i=0;i<3;i++) await sell(await bill(5),5);
        // Sold at 70 from stock bought at 60: a later purchase at 78 must not turn this into a loss.
        const older=await sell(await bill(70,{quantity:'100'}),7000);
        check('sold stock keeps its own cost',(await probe({soldStockFor:older,soldStockCost:'60'})).configured);
        await sell(await bill(100),100);
        // No purchase price on this product: even a known stock cost above the selling price stays silent.
        const silent=await sell(await bill(71,{productId:'POS_QA_A_P5',quantity:'100'}),7100);
        check('a product without a purchase price can have a stock cost',(await probe({soldStockFor:silent,soldStockCost:'90'})).configured);
        // Its name contains < and >. It is today's best seller, so it is always in the message.
        await sell(await bill(1,{productId:'POS_QA_A_LITERAL',quantity:'900'}),900);
        check('owner message is switched on',(await probe({mockUrl:'http://172.17.0.1:9',ownerSummary:'Y'})).configured);
        const day=q("SELECT to_char(now() AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD') AS day")[0].day;
        const run=await probe({ownerSummaryRun:'Y'});
        const messages=q(`SELECT body FROM whats_app_message WHERE organization_party_id='POS_QA_A' AND event_type='OwnerDailySummary' AND reference_id='${day}'`);
        const text=messages[0]?.body||'', mine=text.split('\n').filter(line=>line.includes(counter));
        check('the owner gets one nightly message',run.sentCount===1&&messages.length===1,{run,messages});
        check('a product name with < or > does not stop the message',/^Top items: <b>Literal QA<\/b>.* < 5 > 1 \(\d+\)/m.test(text),text);
        check('it lists only real losses, with what they were bought and sold at, the counter and the time',/Sold at a loss: \d+ item\(s\), Rs\. \d/.test(text)&&
            /bought at Rs\. 78\.00, sold at Rs\. 70\.00 \(Loss counter \w+, \d{1,2}:\d\d [AP]M\)$/.test(mine[0]||'')&&
            mine.slice(1).every(line=>line.includes('bought at Rs. 78.00, sold at Rs. 5.00 (')),text);
        // Only this product has a purchase price. The sale from stock bought at 60 is the one exception below 78.
        const below=q(`SELECT count(*) AS lines FROM pos_transaction_item i JOIN pos_transaction t ON t.transaction_id=i.transaction_id
            WHERE t.transaction_id IN ('${run.bills.join("','")}') AND coalesce(t.transaction_type,'')<>'Return'
              AND i.product_id='POS_QA_A_P18' AND t.transaction_id<>'${older}'
              AND i.quantity>0 AND i.unit_price*i.quantity-coalesce(i.discount_amount,0)>0
              AND i.unit_price*i.quantity-coalesce(i.discount_amount,0)<${COST}*i.quantity`)[0].lines;
        check('it counts every sale below cost and no other',Number(text.match(/Sold at a loss: (\d+) item/)?.[1])===Number(below),{below,text});
        check('the biggest loss comes first and the rest are only counted',/^Sold at a loss: .*\n- .*sold at Rs\. 70\.00 .*\n- .*\n- .*\n- and \d+ more$/m.test(text),text);
    } finally {
        await probe({lossCost:''});
        await probe({enabled:'N',ownerSummary:'N'});
        await page.close();
        await invoke('close',{sessionId,closingCash:'0'});
    }
};
