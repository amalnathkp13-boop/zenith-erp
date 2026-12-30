// Customer khata: who has to pay, one customer's passbook, one payment over several bills, and the WhatsApp message.
// Disposable tenants only. The gateway address below answers nothing, so no message ever leaves the test.
const {randomUUID}=require('node:crypto');
const path=require('node:path');

module.exports=async function({a,foreign,base,check,q,invoke,post,out,account}) {
    const suffix=randomUUID().slice(0,7), name='Khata '+suffix, phone='9'+String(Date.now()).slice(-9), terminalId='QA_KHATA_'+suffix;
    await post('PosTerminals','createTerminal',{terminalId,terminalName:'Disposable khata counter',facilityId:'POS_QA_A_FAC',stateCode:'33',isActive:'Y'});
    const session=await invoke('open',{terminalId,openingCash:'0'});
    const customer=(await invoke('contact',{partyTypeEnumId:'PtyPerson',firstName:name,contactNumber:phone})).partyId;
    const ids=[];
    for(const upfront of [{upfrontAmount:'18',upfrontMethod:'Card'},{},{}]) {
        const cart=await invoke('cart',{sessionId:session.sessionId});
        await invoke('add',{transactionId:cart.transactionId,productId:'POS_QA_A_P18',quantity:'1',taxOn:'Y'});
        await invoke('credit',{transactionId:cart.transactionId,customerPartyId:customer,customerName:name,customerPhone:phone,...upfront});
        ids.push(cart.transactionId);
    }
    const saved=()=>JSON.stringify(q(`SELECT transaction_id,transaction_number,status_id,payable_amount,paid_amount FROM pos_transaction WHERE customer_party_id='${customer}' ORDER BY transaction_id`));
    const messages=()=>q(`SELECT message_id,phone,body,status_id,error_message FROM whats_app_message WHERE reference_id='${customer}' AND event_type='PosKhata' ORDER BY message_id`);
    const probe=async params=>check('disposable WhatsApp configuration',(await (await post('PosQaAcceptance','whatsAppProbe',params)).json()).configured);
    const ask=async(action,params={},actor=a)=>{
        const response=await post('CreditBills',action,{customerPartyId:customer,...params},actor);
        return response.ok()?response.json():{success:false,status:response.status()};
    };
    const page=await a.c.newPage(), errors=[];page.on('pageerror',error=>errors.push(error.message));
    const rows=()=>page.locator('.cbw-passbook tbody tr').evaluateAll(list=>list.map(row=>Array.from(row.cells).slice(1).map((cell,index)=>index?cell.textContent:cell.firstChild.textContent)));
    try {
        await page.goto(base+'/apps/zenith/pos/CreditBills');
        await page.locator('#credit-person-search').fill(phone);
        const person=page.locator('.cbw-person');
        await person.first().waitFor();
        check('customers open first and show one row per customer with the total to pay',await person.count()===1&&
            (await person.innerText()).includes(name)&&(await person.innerText()).includes('₹336')&&(await person.innerText()).includes('3 bills')&&!await page.locator('#credit-bills-view').isVisible());
        await person.click();
        await page.locator('#credit-khata h2',{hasText:name}).waitFor();
        let book=await rows();
        check('passbook lists each bill and payment with a running balance',book.length===4&&book[1][0]==='Paid by card'&&book[1][2]==='18'&&book.map(row=>row[3]).join()==='118,100,218,336',book);

        await page.locator('#credit-khata-pay').click();
        check('take payment asks for the full amount to pay',Number(await page.locator('#settle-amt').inputValue())===336);
        await page.locator('.sm-opt[data-m="UPI"]').click();await page.locator('#settle-amt').fill('150');
        const collected=page.waitForResponse(response=>response.url().endsWith('/settleCustomerCredits'));
        await page.locator('#settle-confirm').click();
        check('payment for several bills is saved in one request',(await (await collected).json()).success);
        await page.locator('.cbw-owes strong',{hasText:'₹186'}).waitFor();
        book=await rows();
        check('one payment over two bills is one line and the khata stays open',book.length===5&&book[4].join('|')==='Paid by UPI||150|186'&&
            q(`SELECT count(*) AS n FROM pos_payment WHERE transaction_id IN ('${ids.join("','")}') AND payment_method='UPI'`)[0].n==2,book);

        await page.locator('#credit-tab-bills').click();
        await page.locator('#credit-search').fill(name);
        check('bills tab finds the two bills still to be paid',await page.locator('.cbw-bill-row').count()===2&&page.url().endsWith('#bills'),page.url());
        await page.locator('a.cbw-customer-name').first().click();
        await page.locator('#credit-khata h2',{hasText:name}).waitFor();
        await page.goBack();await page.locator('#credit-search').waitFor();
        check('customer name in a bill opens the khata and Back returns to the bills',page.url().endsWith('#bills'),page.url());
        await page.goBack();await page.locator('#credit-khata h2',{hasText:name}).waitFor();
        for(const width of [320,390,768,1024,1366,1920]) {
            await page.setViewportSize({width,height:900});
            check('khata fits '+width+'px',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1&&Array.from(document.querySelectorAll('.cbw-passbook,.cbw-khata-do .cbw-button')).every(el=>el.scrollWidth<=el.clientWidth+1&&el.getBoundingClientRect().right<=innerWidth+1)));
            if(out&&[390,1366].includes(width))await page.screenshot({path:path.join(out,'credit-khata-'+width+'.png'),fullPage:true});
        }
        await page.setViewportSize({width:1366,height:900});

        // The message, with the shop's number switched off: WhatsApp opens on this device with the text typed in.
        const before=saved();
        await probe({enabled:'N',shopUpiId:'synthetic.shop@upi'});
        let khata=await ask('khataMessage');
        check('message has the unpaid bills, the total and the shop UPI ID',khata.success&&!khata.direct&&khata.phone.endsWith(phone)&&khata.text.includes(name)&&
            khata.text.includes('Rs. 68 left of Rs. 118')&&khata.text.includes('*Total to pay: Rs. 186*')&&khata.text.includes('UPI ID: synthetic.shop@upi')&&(khata.text.match(/, bill /g)||[]).length===2,khata);
        const refused=await ask('sendKhata',{phone});
        check('nothing is queued while the shop number is off',!refused.success&&!messages().length,refused);
        await page.evaluate(()=>{window.opened=[];window.open=url=>{window.opened.push(url);return null;};});
        await page.locator('#credit-khata-send').click();await page.locator('#cbw-send-go').click();
        const opened=(await page.evaluate(()=>window.opened)).map(url=>new URL(url));
        check('send opens WhatsApp for the customer with the same text',opened.length===1&&opened[0].hostname==='wa.me'&&opened[0].pathname==='/91'+phone&&opened[0].searchParams.get('text')===khata.text,opened.map(String));

        // Who may read or send it.
        check('another organization cannot read or send this khata',!(await ask('khataMessage',{},foreign)).success&&!(await ask('sendKhata',{phone},foreign)).success);
        const cashier=await account('pos.cashier.qa');
        try{check('a cashier cannot read or send a khata from another counter',!(await ask('khataMessage',{},cashier)).success&&!(await ask('sendKhata',{phone},cashier)).success);}
        finally{await cashier.c.close();}
        for(const action of ['khataMessage','sendKhata']) {
            const kitchen=await (await a.c.request.post(base+'/apps/zenith/kot/CreditBills/'+action,{form:{moquiSessionToken:a.t,customerPartyId:customer,phone},maxRedirects:0})).json();
            check('the KOT page refuses '+action,!kitchen.success&&kitchen.error==='POS khata only.'&&!messages().length,kitchen);
        }
        const unprotected=await post('CreditBills','sendKhata',{customerPartyId:customer,phone},a,false);
        check('sending needs the session token',[401,403].includes(unprotected.status()),{status:unprotected.status()});

        // The shop's own number switched on.
        await probe({mockUrl:'http://host.docker.internal:9',creditReminder:'Y'});
        const wrong=await ask('sendKhata',{phone:'8888888888'});
        check('another number than the saved one is refused',!wrong.success&&wrong.error.includes('different')&&!messages().length,wrong);
        for(let i=1;i<=3;i++){const sent=await ask('sendKhata',{phone});check('khata '+i+' is queued from the shop number',sent.success&&messages().length===i,sent);}
        const fourth=await ask('sendKhata',{phone});
        check('a customer gets at most three a day',!fourth.success&&messages().length===3,fourth);
        check('the queued message is the shown text to the saved number',messages().every(row=>row.phone==='91'+phone&&row.body===khata.text),messages());
        const [late,optedOut]=messages().map(row=>row.message_id), result=id=>messages().find(row=>row.message_id===id);
        await probe({retryMessage:late,ageMinutes:'31'});
        check('a khata held up for over 30 minutes is not sent with an old total',result(late).status_id==='WmFailed'&&result(late).error_message.includes('may have changed'),result(late));
        const again=await ask('sendKhata',{phone});
        check('a khata that was not sent does not use up the daily limit',again.success&&messages().length===4,again);
        await invoke('reminderPolicy',{customerPartyId:customer,consent:'N',channel:'WhatsApp',intervalDays:'2',maxAttempts:'3'});
        await probe({retryMessage:optedOut});
        check('a waiting khata is cancelled when the customer opts out',result(optedOut).status_id==='WmFailed'&&result(optedOut).error_message.includes('opted out'),result(optedOut));
        khata=await ask('khataMessage');
        check('a customer who opted out never gets it from the shop number',khata.success&&khata.direct===false,khata);
        check('khata reading and sending never change a bill',saved()===before);
        check('khata screens have no browser errors',errors.length===0,errors);
    } finally {
        await probe({enabled:'N',creditReminder:'N',shopUpiId:'remove'});
        await page.close();
        await invoke('close',{sessionId:session.sessionId,closingCash:'0'});
    }
};
