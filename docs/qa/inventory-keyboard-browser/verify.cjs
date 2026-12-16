// Keyboard regression for INV-UI-007. Use a disposable loopback runtime only.
// Chromium or Playwright WebKit results do not certify actual Apple Safari.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium, webkit} = require('playwright');
const base = process.env.INVENTORY_QA_BASE || 'http://127.0.0.1:18166';
assert.match(base, /^http:\/\/(?:localhost|127\.0\.0\.1):\d+$/);
for (const key of ['USER','PASSWORD','ORG']) assert(process.env['INVENTORY_QA_'+key], key+' required');
const out = process.env.INVENTORY_QA_OUT || path.join(require('node:os').tmpdir(),'inventory-keyboard-browser');
fs.mkdirSync(out,{recursive:true});
const engine = process.env.INVENTORY_QA_ENGINE || 'chromium';
assert(['chromium','webkit'].includes(engine));
const checks=[], attemptedWrites=[], errors=[];
let complete=false;
function check(name, passed, detail={}) {
    checks.push({name,passed,detail});
    console.log((passed?'PASS ':'FAIL ')+name+' '+JSON.stringify(detail));
}
async function active(page) {
    return page.evaluate(()=>({tag:document.activeElement.tagName,id:document.activeElement.id,
        name:document.activeElement.name||'',classes:String(document.activeElement.className)}));
}
(async()=>{
    const browser=await (engine==='webkit'?webkit:chromium).launch({headless:true,...(engine==='chromium'?{channel:process.env.BROWSER_CHANNEL||'chrome'}:{})});
    try {
        const page=await browser.newPage({viewport:{width:1440,height:1000}});
        page.setDefaultTimeout(45000);
        page.setDefaultNavigationTimeout(90000);
        page.on('pageerror',e=>errors.push(e.message));
        await page.route('**/*',async route=>{
            const req=route.request();
            if(req.method()!=='GET'&&/\/(createAdjustment|approveAdjustment|applyAdjustment|receiveDirectStock|receiveTransfer|createTransfer|shipTransfer)(?:[?\/]|$)/.test(req.url())) {
                attemptedWrites.push(req.url());await route.abort();
            } else await route.continue();
        });
        await page.goto(base+'/Login',{waitUntil:'domcontentloaded'});
        for(const [field,key] of [['organizationId','ORG'],['username','USER'],['password','PASSWORD']])
            await page.locator('#login_form [name='+field+']').fill(process.env['INVENTORY_QA_'+key]);
        await page.locator('#login_form button[type=submit]').click();
        await page.waitForURL(u=>!u.pathname.includes('Login'),{waitUntil:'domcontentloaded'});
        for(const shell of ['apps','qapps']) {
            for(const item of [
                {route:'StockLevels',trigger:'.sl-tools button[aria-label="Find Options"]',dialog:'StockLevelForm_hdialog'},
                {route:'StockLevels',trigger:'.sl-filter',dialog:'StockLevelForm_hdialog'},
                {route:'StockTransfers',trigger:'.st-filter',dialog:'TransferListForm_hdialog'},
                {route:'StockTransfers',trigger:'.st-table-options button[aria-label="Find Options"]',dialog:'TransferListForm_hdialog',menu:true},
                {route:'StockAdjustments',trigger:'.sa-find',dialog:'AdjListForm_hdialog'}
            ]) {
                await page.goto(`${base}/${shell}/zenith/Inventory/${item.route}`,{waitUntil:'domcontentloaded'});
                const trigger=page.locator(item.trigger);
                if(!item.menu) await trigger.waitFor();
                const dialog=page.locator('#'+item.dialog);
                for(const key of ['Enter','Space']) {
                    if(item.menu) {
                        await page.locator('.st-tools summary').focus();await page.keyboard.press('Enter');
                        await trigger.waitFor();
                    }
                    await trigger.focus();await page.keyboard.press(key);await dialog.waitFor({state:'visible'});
                    await dialog.locator('.q-dialog__inner--animating').waitFor({state:'detached'});
                    await page.waitForTimeout(250);
                    check(`${shell} ${item.route} ${item.trigger} ${key} opens filters`,true);
                    // Exercise forward and backward traversal inside the native dialog.
                    let contained=true;const outside=[];
                    for(const direction of ['Tab','Shift+Tab']) {
                        for(let i=0;i<8;i++) {
                            await page.keyboard.press(direction);
                            await page.waitForTimeout(25);
                            const inside=await dialog.evaluate(d=>d.contains(document.activeElement)||!!document.activeElement.closest('.select2-dropdown,.selectivity-dropdown,.q-menu'));
                            if(!inside) outside.push(await active(page));
                            contained=contained&&inside;
                        }
                    }
                    check(`${shell} ${item.route} ${key} Tab/Shift+Tab stay in filters`,contained,{outside});
                    // A nested select popup consumes Escape before its parent dialog.
                    for(let i=0;i<3&&await dialog.isVisible();i++) {await page.keyboard.press('Escape');await page.waitForTimeout(250);}
                    await dialog.waitFor({state:'hidden'});
                    // Native close/focus callbacks complete asynchronously on both shells.
                    await page.waitForTimeout(250);
                    const launcher=item.menu?page.locator('.st-tools summary'):trigger;
                    check(`${shell} ${item.route} ${item.trigger} ${key} Escape restores launcher`,
                        await launcher.evaluate(t=>document.activeElement===t),await active(page));
                }
                if(process.env.INVENTORY_QA_SCREENSHOTS==='1')
                    await page.screenshot({path:path.join(out,`${engine}-${shell}-${item.route}-${item.trigger.includes('sl-filter')?'header':'toolbar'}.png`)});
            }
            await page.goto(`${base}/${shell}/zenith/Inventory/StockAdjustments`,{waitUntil:'domcontentloaded'});
            const trigger=page.locator('.sa-new');await trigger.waitFor();
            await trigger.focus();await page.keyboard.press('Enter');
            const dialog=page.locator('#NewAdjDialog');await dialog.waitFor({state:'visible'});
            await dialog.locator('.q-dialog__inner--animating').waitFor({state:'detached'});
            await page.waitForTimeout(250);
            check(`${shell} New Adjustment moves focus inside`,await dialog.evaluate(d=>d.contains(document.activeElement)));
            let contained=true;
            for(let i=0;i<16;i++) {
                await page.keyboard.press(i<8?'Tab':'Shift+Tab');
                await page.waitForTimeout(25);
                contained=contained&&await dialog.evaluate(d=>d.contains(document.activeElement));
            }
            check(`${shell} New Adjustment Tab/Shift+Tab contained`,contained);
            await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
            await page.waitForTimeout(250);
            check(`${shell} New Adjustment Escape restores launcher`,await trigger.evaluate(t=>document.activeElement===t));
            await page.goto(`${base}/${shell}/zenith/Inventory/FindFacility`,{waitUntil:'domcontentloaded'});
            const facility=page.locator('.wf-primary');await facility.waitFor();
            await facility.focus();await page.keyboard.press('Space');
            const facilityDialog=page.locator('#CreateFacilityDialog');await facilityDialog.waitFor({state:'visible'});
            await facilityDialog.locator('.q-dialog__inner--animating').waitFor({state:'detached'});
            await page.keyboard.press('Escape');await facilityDialog.waitFor({state:'hidden'});
            await page.waitForTimeout(250);
            check(`${shell} New Facility Space opens, Escape restores launcher`,await facility.evaluate(t=>document.activeElement===t));
        }
        check('No stock-writing requests attempted',attemptedWrites.length===0,{attemptedWrites});
        check('No browser JavaScript errors',errors.length===0,{errors});
        complete=true;
    } finally {
        await browser.close();
        fs.writeFileSync(path.join(out,'verification.json'),JSON.stringify({engine,actualSafariTested:false,
            passed:complete&&checks.every(c=>c.passed),checks,attemptedWrites,errors},null,2));
    }
    assert(checks.every(c=>c.passed),'One or more keyboard checks failed');
})().catch(e=>{console.error(e);process.exitCode=1});
