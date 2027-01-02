// Browser regression: Ctrl, Cmd and Alt combinations belong to the browser, not to the billing shortcuts.
// Loads the production pos-terminal.js into a synthetic page. No server, tenant or bill is involved.
// Usage: POS_QA_CHROME=<chrome path> NODE_PATH=<node_modules with playwright> node check-modifier-keys.cjs
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');
const script = path.resolve(__dirname, '../../../component/zenith-erp-app/screen/zenithstatic/js/pos-terminal.js');
const base = 'http://localhost/apps/zenith/pos/Terminal';

(async () => {
    const browser = await chromium.launch({
        headless: true,
        executablePath: process.env.POS_QA_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe'
    });
    const failures = [];
    try {
        const page = await browser.newPage();
        await page.route('**/*', route => route.fulfill(route.request().url() === base
            ? { contentType: 'text/html', body: `<div class="pos-checkout-reference">
                <div class="pos-header">
                    <form action="Terminal/toggleTax"><button id="tax">Tax</button></form>
                    <a id="mode1" href="Terminal/changeSalesMode?salesModeId=QA1" style="border-color:#fff">1</a>
                    <a id="mode2" href="Terminal/changeSalesMode?salesModeId=QA2">2</a>
                    <form action="Terminal/closeSession"><button id="close">Close</button></form>
                    <button id="posFullscreenBtn">Fullscreen</button>
                </div>
                <div class="pos-cart"><table><tbody><tr><td>
                    <button class="aj-q" data-seq="1">-</button><button class="aj-q" data-seq="1">+</button><input class="aj-p" value="100">
                </td></tr></tbody></table></div>
                <p id="text">Bill total</p>
                ${['pos-pay-cash', 'pos-pay-card', 'pos-pay-upi', 'pos-split', 'pos-credit', 'pos-hold', 'pos-void', 'pos-recall', 'pos-discount', 'pos-history-btn'].map(id => `<button id="${id}">${id}</button>`).join('')}
                <span id="pos-held-wrap"><button id="held">Hold Bills</button></span><a id="fresh" href="Terminal/freshSale">New</a></div>` }
            : { json: {} }));
        await page.goto(base);
        // Record what each key would press, and stop it there.
        await page.evaluate(() => {
            window.qa = { clicks: [], copied: 0, prevented: null };
            document.addEventListener('click', event => {
                event.preventDefault(); event.stopImmediatePropagation(); window.qa.clicks.push(event.target.id);
            }, true);
            document.addEventListener('copy', () => { window.qa.copied++; });
            window.addEventListener('keydown', event => {
                if (!['Control', 'Meta', 'Alt', 'Shift'].includes(event.key)) window.qa.prevented = event.defaultPrevented;
                // Read the terminal's decision above, then keep a passed-through combination from acting on the test browser.
                if (!(event.key.toLowerCase() === 'c')) event.preventDefault();
            });
        });
        await page.addScriptTag({ path: script });

        async function press(key) {
            await page.evaluate(() => { Object.assign(window.qa, { clicks: [], copied: 0, prevented: null }); document.activeElement.blur(); });
            await page.keyboard.press(key);
            return page.evaluate(() => ({ clicks: window.qa.clicks.join(), prevented: window.qa.prevented, copied: window.qa.copied, focus: document.activeElement.className }));
        }
        async function check(key, expected) {
            const actual = await press(key);
            try { assert.deepEqual(Object.fromEntries(Object.keys(expected).map(name => [name, actual[name]])), expected); }
            catch (error) { failures.push(`${key}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`); }
        }

        const buttons = { t: 'tax', f: 'posFullscreenBtn', c: 'close', m: 'mode2' };
        for (const [key, button] of Object.entries(buttons)) {
            for (const plain of [key, 'Shift+' + key.toUpperCase()]) await check(plain, { clicks: button, prevented: true });
            for (const modifier of ['Control', 'Meta', 'Alt']) await check(modifier + '+' + key, { clicks: '', prevented: false });
        }
        await page.evaluate(() => getSelection().selectAllChildren(document.getElementById('text')));
        await check('ControlOrMeta+c', { clicks: '', copied: 1 });
        await check('Alt+ArrowLeft', { prevented: false });

        // The same handler edits a highlighted cart line: R opens its rate, Ctrl+R is the browser's reload.
        await check('Tab', { prevented: true });
        await check('Control+r', { prevented: false, focus: '' });
        await check('r', { prevented: true, focus: 'aj-p' });

        // F-keys with no saved billing layout: Ctrl+F5 reloads the page and must never press a payment button.
        const fkeys = {
            'pos-checkout-reference': ['pos-discount', 'pos-pay-cash', 'pos-pay-card', 'pos-credit', 'pos-pay-upi', 'pos-split', 'pos-hold', 'pos-void', 'held', 'pos-history-btn'],
            'older-layout': ['pos-pay-cash', 'pos-pay-card', 'pos-pay-upi', 'pos-split', 'pos-recall', 'pos-credit', 'pos-hold', 'pos-void', 'pos-history-btn', 'fresh']
        };
        for (const [layout, ids] of Object.entries(fkeys)) {
            await page.evaluate(name => { document.body.firstElementChild.className = name; }, layout);
            for (const [index, id] of ids.entries()) {
                const key = 'F' + (index + 1);
                for (const plain of [key, 'Shift+' + key]) await check(plain, { clicks: id, prevented: true });
                for (const modifier of ['Control', 'Meta', 'Alt']) await check(modifier + '+' + key, { clicks: '', prevented: false });
            }
        }
    } finally {
        await browser.close();
    }
    assert.deepEqual(failures, []);
    console.log('PASS Ctrl, Cmd and Alt combinations reach the browser; plain and Shift keys still work.');
})().catch(error => { console.error(error); process.exitCode = 1; });
