// Real PO status controls against the disposable PurchaseRemaining fixture only.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), cp = require('node:child_process');
const {chromium} = require('playwright');
const {randomUUID} = require('node:crypto');
const base = 'http://127.0.0.1:18085', root = process.env.PURCHASE_QA_RUNTIME, java = process.env.PURCHASE_QA_JAVA, out = process.env.PURCHASE_QA_OUT;
assert(root && java && out, 'Configure disposable Purchase runtime');
const classes = path.join(out, 'classes'); fs.mkdirSync(classes, {recursive:true});
cp.execFileSync(path.join(path.dirname(java), 'javac.exe'), ['-d', classes, path.join(__dirname, 'PurchaseRemainingDbProbe.java')], {windowsHide:true});
function q(sql) { assert.match(sql, /^SELECT /i); return JSON.parse(cp.execFileSync(java, ['-cp', path.join(root, 'WEB-INF/lib/h2-2.4.240.jar') + path.delimiter + classes, 'PurchaseRemainingDbProbe'], {input:sql, encoding:'utf8', windowsHide:true})); }
const checks = [];
function check(name, passed, evidence = {}) { checks.push({name, passed:!!passed, evidence}); }
(async () => {
    const browser = await chromium.launch({headless:true, executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
    try {
        const admin = await browser.newContext();
        const deadline = Date.now() + 150000;
        for (;;) {
            try { const response = await admin.request.get(base + '/apps/zenith/Purchase/FindPurchaseOrder', {timeout:120000, headers:{Authorization:'Basic ' + Buffer.from('john.doe:moqui').toString('base64')}}); if (response.status()===200) break; }
            catch (error) { if (Date.now()>deadline) throw error; }
            if (Date.now()>deadline) throw Error('Disposable Purchase runtime not ready');
            await new Promise(resolve=>setTimeout(resolve,1000));
        }
        if (!q("SELECT party_id FROM party WHERE party_id='PP_QA_A'").length) {
            const p = await admin.newPage(); await p.goto(base + '/apps/zenith/Purchase/FindPurchaseOrder', {waitUntil:'networkidle', timeout:120000});
            const token = await p.locator('[name=moquiSessionToken]').first().inputValue();
            const response = await admin.request.post(base + '/apps/zenith/pricing/PurchaseRemainingQaAcceptance/initialize', {form:{moquiSessionToken:token}});
            assert((await response.json()).initialized);
        }
        await admin.close();
        for (const shell of ['apps', 'qapps']) {
            const ctx = await browser.newContext({viewport:{width:1366, height:900}});
            try {
                await ctx.request.get(base + '/apps/zenith/Purchase/FindPurchaseOrder', {headers:{Authorization:'Basic ' + Buffer.from('purchase.pricing.qa:moqui').toString('base64')}});
                const page = await ctx.newPage(); page.setDefaultNavigationTimeout(120000);
                await page.goto(base + '/apps/zenith/Purchase/FindPurchaseOrder', {waitUntil:'networkidle'});
                const token = await page.locator('[name=moquiSessionToken]').first().inputValue();
                const post = (action, form) => ctx.request.post(`${base}/${shell}/zenith/Purchase/${action}`, {form:{moquiSessionToken:token, ...form}, maxRedirects:0});
                page.on('dialog', dialog => dialog.accept());
                const response = await post('CreatePurchaseOrder/saveDraft', {payloadJson:JSON.stringify({
                    requestId:randomUUID(),vendorPartyId:'PP_QA_SUPPLIER_A',orderName:'Disposable status order',
                    orderDate:'2026-01-02',lines:[{productId:'PP_QA_PRODUCT_A',description:'',quantity:'1',unitAmount:'100'}]
                })});
                const id = (await response.json()).orderId; assert.match(id, /^[A-Za-z0-9_-]+$/);
                const status = () => q(`SELECT status_id FROM order_header WHERE order_id='${id}'`)[0].status_id;
                const rejected = await post('EditPurchaseOrder/updateOrder', {orderId:id, statusId:'OrderCompleted'});
                check(shell + ' direct completion from Open is rejected without writes or exception', rejected.status()<500 && status()==='OrderOpen');
                async function advance(button) {
                    await page.goto(`${base}/${shell}/zenith/Purchase/EditPurchaseOrder?orderId=${id}`, {waitUntil:'networkidle'});
                    const pending = page.waitForResponse(r=>r.request().method()==='POST' && r.url().includes('/updateOrder'));
                    await page.getByRole('button', {name:button, exact:true}).click();
                    assert((await pending).status()<400);
                    await page.waitForLoadState('networkidle');
                }
                await advance('Save & place purchase order');
                check(shell + ' placement follows the configured status flow', ['OrderPlaced','OrderApproved'].includes(status()));
                if (status()==='OrderPlaced') await advance('Approve purchase order');
                check(shell + ' workflow reaches Approved', status()==='OrderApproved');
                await advance('Mark completed');
                const part = q(`SELECT status_id FROM order_part WHERE order_id='${id}'`)[0];
                check(shell + ' completion updates canonical header and part', status()==='OrderCompleted' && part.status_id==='OrderCompleted');
                await page.screenshot({path:path.join(out, shell + '-order-status.png'), fullPage:true});
            } finally { await ctx.close(); }
        }
    } finally { await browser.close(); fs.writeFileSync(path.join(out, 'order-status.json'), JSON.stringify(checks, null, 2)); }
    console.log(JSON.stringify(checks)); assert(checks.every(c=>c.passed), 'Purchase status checks failed');
})().catch(error=>{console.error(error); process.exitCode=1;});
