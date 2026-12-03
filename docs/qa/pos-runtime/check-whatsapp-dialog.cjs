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
                window.sendRequests.push({url,body:options.body.toString()});
                return new Promise(resolve => { window.finishShare = () => resolve({ok:true,json:async()=>({queued:true})}); });
            };
            PosWhatsApp.open({transactionId:'SYN-42',url:'/share',token:'synthetic-token'});
        });
        assert.equal(await page.evaluate(() => window.sendRequests.length), 0, 'opening sharing never sends automatically');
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
        console.log('PASS WhatsApp completion action and keyboard/offline boundaries');
    } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
