// Disposable tenants and a local WAHA stub only. No actual WhatsApp traffic.
const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), cp = require('node:child_process');
module.exports = async function ({a,foreign,base,check,q,invoke,post,out,account}) {
    const delivered = [];
    let failNext = false;
    const server = http.createServer(async (request,response) => {
        let text = ''; for await (const chunk of request) text += chunk;
        if(request.method==='GET'){response.writeHead(200,{'Content-Type':'application/json'});response.end(JSON.stringify({status:'WORKING'}));return;}
        delivered.push({path:request.url,body:JSON.parse(text)});
        response.writeHead(failNext ? 503 : 200,{'Content-Type':'application/json'});failNext=false;
        response.end('{"id":{"_serialized":"synthetic-document"}}');
    });
    await new Promise(resolve => server.listen(0,'0.0.0.0',resolve));
    const cid = cp.execFileSync('docker',['compose','-f',process.env.COMPOSE,'ps','-q','moqui'],{encoding:'utf8'}).trim();
    const pdfText = data => cp.execFileSync('docker',['exec','-i','-e','JAVA_TOOL_OPTIONS=',cid,'/opt/java/openjdk/bin/java','--class-path','/opt/moqui/WEB-INF/lib/*','groovy.ui.GroovyMain','-e',
        'org.apache.pdfbox.Loader.loadPDF(System.in.readAllBytes()).withCloseable { print new org.apache.pdfbox.text.PDFTextStripper().getText(it) }'],{input:data,encoding:'utf8',timeout:30000}).replace(/\s+/g,' ').trim();
    const originalName=q("SELECT product_name FROM product WHERE product_id='POS_QA_A_P18'")[0].product_name;
    const host = process.platform==='darwin' ? 'host.docker.internal' : JSON.parse(cp.execFileSync('docker',['inspect',cid],{encoding:'utf8'}))[0].NetworkSettings.Networks;
    const gateway = typeof host==='string' ? host : Object.values(host)[0].Gateway;
    const configure = async extra => {
        const response = await post('PosQaAcceptance','whatsAppProbe',{mockUrl:`http://${gateway}:${server.address().port}`,...extra});
        const body = await response.json();check('disposable WhatsApp configuration',body.configured,body);
    };
    const messages = id => q(`SELECT message_id,status_id,phone,document_name,length(document_data) AS bytes FROM whats_app_message WHERE reference_id='${id}' AND event_type='PosReceipt' ORDER BY created_date`);
    const snapshot = id => JSON.stringify(q(`SELECT transaction_id,transaction_number,status_id,subtotal,discount_total,total_tax_amount,grand_total,payable_amount,paid_amount FROM pos_transaction WHERE transaction_id='${id}'`));
    const waitDelivery = async count => {for(let i=0;i<100 && delivered.length<count;i++) await new Promise(resolve=>setTimeout(resolve,100));check('PDF dispatched asynchronously',delivered.length===count,{count:delivered.length});};
    const share = async (id,phone='9999999999',shell='apps',actor=a,screen='Terminal') => {
        const response=await post(screen,'sendWhatsAppReceipt',{transactionId:id,phone},actor,true,shell);
        if (response.status()===403) return {status:403,queued:false,reason:'Access denied'};
        const result=await response.json(); return {status:response.status(),...result};
    };
    try {
        await configure({productName:'சோதனை பொருள் 100%'});
        const session=await invoke('open',{terminalId:'POS_QA_A_TERM2',openingCash:'0'});
        const cart=await invoke('cart',{sessionId:session.sessionId});
        await invoke('add',{transactionId:cart.transactionId,productId:'POS_QA_A_P18',quantity:'2',discountPercent:'10',taxOn:'Y'});
        let amount=q(`SELECT payable_amount FROM pos_transaction WHERE transaction_id='${cart.transactionId}'`)[0].payable_amount;
        await invoke('pay',{transactionId:cart.transactionId,paymentMethod:'Cash',amount:String(amount)});
        await invoke('complete',{transactionId:cart.transactionId});
        const original=snapshot(cart.transactionId);
        await configure({enabled:'N'});
        let result=await share(cart.transactionId);
        check('disabled WhatsApp returns a setup reason without changing the bill',!result.queued&&result.reason.includes('turned off')&&!messages(cart.transactionId).length&&snapshot(cart.transactionId)===original,result);
        const preview=async(id,shell='apps',actor=a)=>{
            const response=await post('EditTransaction','sendWhatsAppReceipt',{transactionId:id,prepareOnly:'Y'},actor,true,shell);
            return response.status()===403 ? {success:false} : response.json();
        };
        let options=await preview(cart.transactionId);
        check('disabled gateway offers free bill text without queuing or changing totals',options.success&&!options.serverAllowed&&options.manualText.includes('100%')&&options.manualText.includes(Number(amount).toFixed(2))&&!messages(cart.transactionId).length&&snapshot(cart.transactionId)===original,options);
        const legacy=await a.c.newPage();
        try {
            await legacy.goto(`${base}/apps/zenith/pos/Terminal?sessionId=${session.sessionId}&lastCompletedId=${cart.transactionId}`,{waitUntil:'domcontentloaded'});
            await legacy.evaluate(()=>{clearTimeout(window._posAutoNew);window.manualUrls=[];window.open=url=>{window.manualUrls.push(url);return {};};window.prompt=()=> '9999999999';});
            await legacy.getByRole('button',{name:/WhatsApp Receipt/}).click();
            const urls=await legacy.evaluate(()=>window.manualUrls);
            check('live WhatsApp Receipt preserves the free wa.me route with no server delivery',urls.length===1&&new URL(urls[0]).hostname==='wa.me'&&new URL(urls[0]).searchParams.get('text').includes('100%')&&!messages(cart.transactionId).length,urls);
        } finally {await legacy.close();}
        await configure({noGateway:'Y'});
        options=await preview(cart.transactionId,'qapps');
        check('missing gateway also preserves manual sharing on qapps',options.success&&!options.serverAllowed&&options.manualText.includes('100%'),options);
        const denied=await preview(cart.transactionId,'apps',foreign);
        check('manual fallback never exposes another tenant bill',!denied.success,denied);
        await configure({savedPhoneTransaction:cart.transactionId,savedPhone:'9999999999'});
        options=await preview(cart.transactionId);
        check('saved recipient is returned read-only before sending',options.success&&options.phoneLocked&&options.recipientPhone==='9999999999',options);
        result=await share(cart.transactionId,'8888888888');
        check('an edited recipient is rejected instead of silently sending to another number',!result.queued&&result.reason.includes('different')&&!messages(cart.transactionId).length,result);
        await configure({savedPhoneTransaction:cart.transactionId,savedPhone:''});
        await configure({});
        result=await share(cart.transactionId,'');
        check('walk-in number required before queuing',!result.queued&&result.reason.includes('number')&&!messages(cart.transactionId).length,result);
        result=await share(cart.transactionId,'invalid');
        check('invalid number never queues a document',!result.queued&&!messages(cart.transactionId).length,result);
        result=await share(cart.transactionId);
        check('completed bill queues actual PDF',result.queued,result);
        await waitDelivery(1);
        const first=delivered[0];
        check('gateway receives a PDF attachment in the business session',first.path==='/api/sendFile'&&first.body.session==='zenith-POS_QA_A'&&first.body.chatId==='919999999999@c.us'&&first.body.file.mimetype==='application/pdf'&&first.body.file.filename.endsWith('.pdf'),{path:first.path,file:first.body.file.filename});
        const pdf=Buffer.from(first.body.file.data,'base64');
        check('attachment contains PDF bytes, not a private URL',pdf.subarray(0,5).toString()==='%PDF-'&&!first.body.file.url);
        fs.mkdirSync(out,{recursive:true});const pdfFile=path.join(out,'whatsapp-synthetic-receipt.pdf');fs.writeFileSync(pdfFile,pdf);
        const text=pdfText(pdf);
        check('PDF includes Tamil glyphs, complete item text and saved total',/[\u0B80-\u0BFF]/.test(text)&&text.includes('100%')&&text.includes(Number(amount).toFixed(2))&&!text.includes('Latin fonts only'),{total:amount,tamil:true});
        for(let i=0;i<50 && messages(cart.transactionId)[0]?.status_id!=='WmSent';i++) await new Promise(resolve=>setTimeout(resolve,100));
        check('accepted attachment becomes Sent and temporary PDF is removed',messages(cart.transactionId)[0]?.status_id==='WmSent'&&!messages(cart.transactionId)[0]?.bytes,messages(cart.transactionId));
        const historyPage=await a.c.newPage();
        try {
            await historyPage.goto(`${base}/apps/zenith/pos/Terminal?sessionId=${session.sessionId}`,{waitUntil:'domcontentloaded'});
            await historyPage.waitForFunction(()=>typeof window.posOpenHistory==='function');
            await historyPage.evaluate(()=>window.posOpenHistory());
            const action=historyPage.locator(`.hist-bill-row[data-tx-id="${cart.transactionId}"] .hist-whatsapp`);
            await action.click();
            check('terminal History opens optional PDF sharing without editing the old bill',await historyPage.locator('#posWhatsAppDialog').isVisible()&&messages(cart.transactionId).length===1);
            await historyPage.keyboard.press('Escape');
            await historyPage.locator('#posWhatsAppDialog').waitFor({state:'detached'});
            check('History sharing can close and return to the list',await action.isVisible());
        } finally { await historyPage.close(); }
        result=await share(cart.transactionId,'9999999999','apps',foreign);
        check('foreign organization cannot queue a saved receipt',!result.queued&&messages(cart.transactionId).length===1,result);
        const seq=q(`SELECT item_seq_id FROM pos_transaction_item WHERE transaction_id='${cart.transactionId}'`)[0].item_seq_id;
        const revision=await post('Terminal','ajaxCart',{action:'amendBill',sessionId:session.sessionId,editTxId:cart.transactionId,editType:'QTY_CHANGE',editItemSeqId:seq,newQty:'1',editReason:'Disposable PDF revision check'});
        const changed=await revision.json();check('synthetic bill revision saved',changed.success,changed);
        const revised=snapshot(cart.transactionId);
        result=await share(cart.transactionId,'9999999999','qapps',a,'EditTransaction');
        check('old revised bill shares from Quasar transaction details',result.queued,result);
        await waitDelivery(2);
        const revisedFile=path.join(out,'whatsapp-synthetic-revised.pdf');fs.writeFileSync(revisedFile,Buffer.from(delivered[1].body.file.data,'base64'));
        const revisedText=pdfText(Buffer.from(delivered[1].body.file.data,'base64'));
        amount=q(`SELECT payable_amount FROM pos_transaction WHERE transaction_id='${cart.transactionId}'`)[0].payable_amount;
        check('revised PDF uses updated total and revision marker',revisedText.includes('EDITED / REVISED BILL')&&revisedText.includes(Number(amount).toFixed(2)),{total:amount});
        for(const shell of ['apps','qapps']) {
            const page=await a.c.newPage();
            try {
                await page.goto(`${base}/${shell}/zenith/pos/EditTransaction?transactionId=${cart.transactionId}`);
                check(shell+' stays on the requested shell and loads its sharing script',new URL(page.url()).pathname.startsWith('/'+shell+'/')&&await page.evaluate(()=>typeof window.PosWhatsApp?.open==='function'));
                const button=page.locator('[data-pos-whatsapp]');await button.waitFor();await button.click();
                await page.locator('#posWhatsAppPhone').fill('invalid');await page.locator('#posWhatsAppDialog button[type=submit]').click();
                await page.waitForFunction(()=>document.querySelector('#posWhatsAppDialog [role=status]')?.textContent.includes('valid WhatsApp'));
                check(shell+' sharing failure stays inside optional dialog',await page.locator('#posWhatsAppDialog').isVisible()&&snapshot(cart.transactionId)===revised);
                await page.locator('#posWhatsAppDialog [data-close]').click();
                await page.locator('#posWhatsAppDialog').waitFor({state:'detached'});
                check(shell+' Cancel returns to the unchanged bill',!(await page.locator('#posWhatsAppDialog').count())&&snapshot(cart.transactionId)===revised);
            } finally { await page.close(); }
        }
        result=await share(cart.transactionId);check('third explicit share allowed',result.queued,result);await waitDelivery(3);
        result=await share(cart.transactionId);check('three-per-bill cap holds without another message',!result.queued&&messages(cart.transactionId).length===3,result);
        check('all sharing calls leave saved totals and numbering unchanged',snapshot(cart.transactionId)===revised);
        const cashier=await account('pos.cashier.qa');
        try {
            result=await share(cart.transactionId,'9999999999','apps',cashier);
            check('assigned cashier cannot share another terminal or operator bill',!result.queued&&delivered.length===3,result);
            const ownSession=await invoke('open',{terminalId:'POS_QA_A_TERM1',openingCash:'0'},false,cashier);
            const ownCart=await invoke('cart',{sessionId:ownSession.sessionId},false,cashier);
            await invoke('add',{transactionId:ownCart.transactionId,productId:'POS_QA_A_P18',quantity:'1',taxOn:'Y'},false,cashier);
            const due=q(`SELECT payable_amount FROM pos_transaction WHERE transaction_id='${ownCart.transactionId}'`)[0].payable_amount;
            await invoke('pay',{transactionId:ownCart.transactionId,paymentMethod:'Cash',amount:String(due)},false,cashier);
            await invoke('complete',{transactionId:ownCart.transactionId},false,cashier);
            failNext=true;
            result=await share(ownCart.transactionId,'9999999999','apps',cashier);
            check('cashier can share its own saved bill without transaction-detail permission',result.queued,result);
            await waitDelivery(4);
            for(let i=0;i<50 && !messages(ownCart.transactionId)[0]?.bytes;i++) await new Promise(resolve=>setTimeout(resolve,100));
            const retry=messages(ownCart.transactionId)[0];
            check('gateway failure retains the queued PDF snapshot for retry',retry.status_id==='WmQueued'&&retry.bytes>0,retry);
            await configure({retryMessage:retry.message_id});await waitDelivery(5);
            check('retry sends the identical PDF without creating another queue row',delivered[3].body.file.data===delivered[4].body.file.data&&messages(ownCart.transactionId).length===1);
            const expiry=await (await post('PosQaAcceptance','whatsAppProbe',{expiryFixtures:'seed'})).json();
            await configure({retryMessage:expiry.ids.direct});
            const expiredRow=id=>q(`SELECT status_id,document_data FROM whats_app_message WHERE message_id='${id}'`)[0];
            check('direct sending expires an old PDF without contacting the gateway',expiredRow(expiry.ids.direct).status_id==='WmFailed'&&!expiredRow(expiry.ids.direct).document_data&&delivered.length===5);
            await configure({expiryFixtures:'sweep'});
            check('retry sweep removes expired queued and terminal attachments',expiredRow(expiry.ids.sweep).status_id==='WmFailed'&&!expiredRow(expiry.ids.sweep).document_data&&!expiredRow(expiry.ids.terminal).document_data&&delivered.length===5);
            check('retention leaves a fresh queued attachment available for retry',expiredRow(expiry.ids.fresh).status_id==='WmQueued'&&!!expiredRow(expiry.ids.fresh).document_data);
            for(const shell of ['apps','qapps']) {
                const log=await a.c.request.get(`${base}/${shell}/zenith/integrations/WhatsApp`);
                const html=await log.text();
                check(shell+' message log renders without loading attachment data into its page',log.ok()&&!html.includes('JVBERi0='));
            }

            await configure({textTest:'Y'});await waitDelivery(6);
            check('existing text notifications retain their transport',delivered[5].path==='/api/sendText'&&delivered[5].body.text==='Synthetic text regression');
        } finally { await cashier.c.close(); }

    } finally {
        await configure({enabled:'N',productName:originalName});
        await new Promise(resolve=>server.close(resolve));
    }
};
