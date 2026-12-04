// Real native dialogs; no customer messages. Run with Puppeteer installed.
const assert = require('node:assert/strict');
const path = require('node:path');
const puppeteer = require('puppeteer');
(async () => {
    const browser = await puppeteer.launch({headless:true,args:['--no-sandbox']});
    try {
        const page = await browser.newPage();
        await page.setContent('<button id="origin">History</button>');
        await page.addScriptTag({path:path.resolve(__dirname,'../../../component/zenith-erp-app/screen/zenithstatic/js/pos-till-dialogs.js')});
        await page.evaluate(() => {
            window.shareClicks = 0; window.printClicks = 0;
            PosTillDialogs.openReceiptChoice('Cash', 50, () => { window.printClicks++; },
                {billNumber:'SYN-42',onWhatsApp:() => { window.shareClicks++; }});
        });
        assert.equal(await page.$$eval('#posPayWhatsApp', els => els.length), 1, 'online completion offers WhatsApp PDF');
        await page.focus('#posPayWhatsApp');
        await page.keyboard.press('Enter');
        assert.equal(await page.evaluate(() => window.shareClicks), 1, 'keyboard shares without invoking Save/print');
        assert.equal(await page.evaluate(() => window.printClicks), 0);
        assert.equal(await page.$eval('#posPayConfirmOverlay', el => el.open), true, 'sharing preserves payment actions');
        await page.evaluate(() => document.querySelector('#posPayConfirmOverlay').close());
        await page.waitForFunction(() => !document.getElementById('posPayConfirmOverlay'));
        await page.evaluate(() => PosTillDialogs.openReceiptChoice('Cash',50,()=>{}, {billNumber:'LOCAL-1',offline:true}));
        assert.equal(await page.$$eval('#posPayWhatsApp', els => els.length), 0, 'unsynced sale cannot share an authoritative PDF');
        await page.evaluate(() => document.querySelector('#posPayConfirmOverlay').close());
        await page.waitForFunction(() => !document.getElementById('posPayConfirmOverlay'));
        await page.addScriptTag({path:path.resolve(__dirname,'../../../component/zenith-erp-app/screen/zenithstatic/js/pos-whatsapp.js')});
        await page.evaluate(() => {
            window.sendRequests = [];
            window.fetch = async (url, options) => {
                if(options.body.get('prepareOnly')==='Y')return {ok:true,json:async()=>({success:true,serverAllowed:true,phoneLocked:false,recipientPhone:''})};
                window.sendRequests.push({url,body:options.body.toString()});
                return new Promise(resolve => { window.finishShare = () => resolve({ok:true,json:async()=>({queued:true})}); });
            };
            PosWhatsApp.open({transactionId:'SYN-42',url:'/share',token:'synthetic-token'});
        });
        assert.equal(await page.evaluate(() => window.sendRequests.length), 0, 'opening sharing never sends automatically');
        await page.waitForFunction(()=>!document.querySelector('#posWhatsAppDialog button[type=submit]').disabled);
        await page.click('#posWhatsAppDialog button[type=submit]');
        await page.evaluate(() => document.querySelector('#posWhatsAppDialog form').requestSubmit());
        assert.equal(await page.evaluate(() => window.sendRequests.length), 1, 'rapid repeated clicks queue once');
        assert.ok((await page.evaluate(() => window.sendRequests[0].body)).includes('transactionId=SYN-42'));
        await page.keyboard.press('Escape');
        await page.waitForFunction(() => !document.getElementById('posWhatsAppDialog'));
        await page.evaluate(() => PosWhatsApp.open({transactionId:'SYN-42',url:'/share',token:'synthetic-token'}));
        assert.equal(await page.evaluate(() => window.sendRequests.length), 1, 'reopening a pending share observes the same request');
        await page.evaluate(() => window.finishShare());
        await page.waitForFunction(() => document.querySelector('#posWhatsAppDialog [type=submit]').hidden);
        assert.ok((await page.$eval('#posWhatsAppDialog [role=status]', el => el.textContent)).includes('queued'));
        await page.click('#posWhatsAppDialog [data-close]');
        await page.waitForFunction(() => !document.getElementById('posWhatsAppDialog'));
        // The live receipt page must keep free click-to-send without a gateway.
        const fs=require('node:fs');
        const terminal=fs.readFileSync(path.resolve(__dirname,'../../../component/zenith-erp-pos/screen/zenith/pos/Pos/Terminal.xml'),'utf8');
        const legacy=terminal.match(/window\.sendWhatsAppWithPdf=function\(\) \{[\s\S]*?\n\}/)[0];
        await page.addScriptTag({content:legacy});
        await page.evaluate(()=>{
            window._waServer=false;window._waTxn='SYN-LEGACY';window._pdfUrl='/fop/apps/zenith/pos/ReceiptPdf?transactionId=SYN-LEGACY';
            window._rd={customerPhone:'9999999999',storeName:'Synthetic shop',billNo:'SYN-LEGACY',date:'2026-12-04',customer:'Walk-in',
                items:[{name:'சோதனை 100%',qty:0.5,rate:100,total:50}],payments:[{method:'Cash',amount:50}],total:'50.00'};
            window.manualUrls=[];window.open=url=>{window.manualUrls.push(url);return {};};window.sendWhatsAppWithPdf();
        });
        const urls=await page.evaluate(()=>window.manualUrls);
        assert.equal(urls.length,1,'legacy WhatsApp Receipt still opens wa.me when server delivery is off');
        const manual=new URL(urls[0]);
        assert.equal(manual.hostname,'wa.me');assert.equal(manual.pathname,'/919999999999');
        assert.ok(manual.searchParams.get('text').includes('சோதனை 100%'));
        assert.ok(manual.searchParams.get('text').includes('50.00'));
        assert.equal(await page.$('#posWhatsAppDialog'),null,'free sharing does not require a configured gateway dialog');
        const connected=await page.evaluate(()=>{
            const original=PosWhatsApp.open;let prompts=0,opened;
            PosWhatsApp.open=options=>{opened=options;};window._waServer=true;window._rd.customerPhone='';
            window.prompt=()=>{prompts++;return '9999999999';};window.sendWhatsAppWithPdf();PosWhatsApp.open=original;
            return {prompts,opened};
        });
        assert.equal(connected.prompts,0,'connected receipts confirm the number once in the PDF dialog');
        assert.equal(connected.opened.transactionId,'SYN-LEGACY');
        console.log('PASS live wa.me receipt fallback, Tamil and literal percent signs');
        for(const file of ['component/zenith-erp-saas/framework-overrides/webroot/screen/webroot/qapps.xml','docs/infra/ci/base-overrides/qapps.xml']) {
            assert.ok(fs.readFileSync(path.resolve(__dirname,'../../../',file),'utf8').includes("footer_scripts.add('/zenithstatic/js/pos-whatsapp.js?v=2')"),file+' explicitly loads POS sharing');
        }
        await page.evaluate(()=>{
            window.previewRequests=0;window.sendRequests=[];
            window.fetch=async(url,options)=>{
                if(options.body.get('prepareOnly')==='Y') {
                    window.previewRequests++;
                    return {ok:true,json:async()=>({success:true,recipientPhone:'9999999999',phoneLocked:true,serverAllowed:true})};
                }
                window.sendRequests.push(options.body.toString());return {ok:true,json:async()=>({queued:true})};
            };
            PosWhatsApp.open({transactionId:'SYN-SAVED-PHONE',url:'/share',token:'synthetic-token'});
        });
        await page.waitForFunction(()=>document.querySelector('#posWhatsAppPhone')?.readOnly,{timeout:1500});
        assert.equal(await page.$eval('#posWhatsAppPhone',el=>el.value),'9999999999','History shows the real stored recipient before confirmation');
        assert.equal(await page.evaluate(()=>window.sendRequests.length),0,'checking the recipient never queues a message');
        await page.click('#posWhatsAppDialog button[type=submit]');
        await page.waitForFunction(()=>document.querySelector('#posWhatsAppDialog [type=submit]').hidden);
        assert.ok((await page.evaluate(()=>window.sendRequests[0])).includes('phone=9999999999'));
        await page.click('#posWhatsAppDialog [data-close]');
        await page.waitForFunction(()=>!document.getElementById('posWhatsAppDialog'));
        await page.evaluate(()=>{
            window.fetch=async()=>({ok:true,json:async()=>({success:true,recipientPhone:'',phoneLocked:false,serverAllowed:false,
                manualText:'Synthetic bill 100% · Total ₹50.00'})});
            PosWhatsApp.open({transactionId:'SYN-MANUAL',url:'/share',token:'synthetic-token'});
        });
        await page.waitForSelector('#posWhatsAppManual',{timeout:1500});
        await page.type('#posWhatsAppPhone','9999999999');
        const manualLink=await page.$eval('#posWhatsAppManual',el=>el.href);
        assert.equal(new URL(manualLink).hostname,'wa.me');
        assert.equal(new URL(manualLink).pathname,'/919999999999');
        assert.ok(new URL(manualLink).searchParams.get('text').includes('100%'));
        assert.equal(await page.$eval('#posWhatsAppDialog button[type=submit]',el=>el.hidden),true,'unconfigured shops see free manual sharing instead of a failing Send PDF');
        await page.click('#posWhatsAppDialog [data-close]');
        await page.waitForFunction(()=>!document.getElementById('posWhatsAppDialog'));
        console.log('PASS saved recipient confirmation and free fallback for new/History sharing');
        console.log('PASS WhatsApp completion action and keyboard/offline boundaries');
    } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
