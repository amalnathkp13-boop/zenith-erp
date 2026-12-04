// Execute the production input handler with synthetic rows and controlled lookup replies.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const {chromium} = require('playwright');
const source = fs.readFileSync(process.env.POS_SEARCH_SOURCE || path.resolve(__dirname, '../../../component/zenith-erp-app/screen/zenithstatic/js/pos-terminal.js'), 'utf8');
const handler = source.slice(source.indexOf('/* === Cart Inline Search === */'), source.indexOf('/* === Horizontal Resize Splitter'));
const fixtures = [
    {productId:'SYN_PP05', productName:'PP 05-size', pseudoId:'PP05', mrpAmount:10},
    {productId:'SYN_PP06', productName:'PP 06-size', pseudoId:'PP06', mrpAmount:12},
    {productId:'SYN_TAMIL', productName:'PP பால் கோப்பை', pseudoId:'PPTAMIL', mrpAmount:15}
];
const results = [];
(async () => {
    const browser = await chromium.launch({headless:true, executablePath:process.env.POS_QA_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
    async function test(name, run) {
        const page = await browser.newPage();
        try {
            await page.setContent('<div class="pos-product-grid"></div><input id="cartInlineSearch"><div id="cartSearchDropdown" style="display:none"></div><form id="cartInlineAddForm" data-catalog-revision="r1"><input name="posOrganizationPartyId" value="SHOP_A"><input name="posTerminalId" value="TILL_A"><input name="sessionId" value="SESSION_A"><input name="salesModeId" value="RETAIL"><input name="moquiSessionToken" value="synthetic"></form>');
            await page.evaluate(() => {
                window.pending = []; window.grid = []; window.delays = []; window._gridSearch = q => grid.push(q);
                const schedule = window.setTimeout; window.setTimeout = (callback, delay) => { delays.push(delay); return schedule(callback, delay); };
                window.fetch = (url, options) => new Promise(resolve => pending.push({term:new URLSearchParams(options.body).get('term'), reply:rows => resolve({ok:true,json:()=>Promise.resolve(rows)})}));
                const now = Date.now; window.clockOffset = 0; Date.now = () => now() + window.clockOffset;
            });
            await page.addScriptTag({content:handler});
            await page.locator('#cartInlineSearch').fill('pp');
            await page.waitForFunction(() => pending.length === 1);
            await page.evaluate(rows => pending[0].reply(rows), fixtures);
            await page.waitForFunction(() => document.querySelectorAll('.cart-dd-item').length === 3);
            await run(page);
            results.push({name,passed:true});
            console.error('PASS '+name);
        } catch(error) { results.push({name,passed:false,error:error.message}); console.error('FAIL '+name+': '+error.message); }
        finally { await page.close(); }
    }
    const refine = (page, term) => page.evaluate(term => {
        const field = document.getElementById('cartInlineSearch'); const start = performance.now();
        delays.length = 0; field.value = term; field.dispatchEvent(new Event('input'));
        return {rows:Array.from(document.querySelectorAll('.cart-dd-item'), row => ({id:row.dataset.pid,price:Number(row.dataset.price)})), elapsedMs:performance.now()-start, requests:pending.length, lookupDelay:delays.filter(ms => ms === 35 || ms === 100).at(-1)};
    }, term);
    await test('offscreen refined suggestions appear synchronously before their lookup response', async page => {
        const immediate = await refine(page, 'pp 05');
        assert.deepEqual(immediate.rows, [{id:'SYN_PP05',price:10}]);
        assert.equal(immediate.requests, 1);
        assert.equal(immediate.lookupDelay, 35, 'partial previews retain the original remote lookup schedule');
        results.push({measurement:'refinement handler', elapsedMs:immediate.elapsedMs});
        await page.waitForFunction(() => pending.length === 2);
        await page.evaluate(() => pending[1].reply([{productId:'SYN_PP05',productName:'PP 05-size',pseudoId:'PP05',mrpAmount:11}]));
        await page.waitForFunction(() => document.querySelector('.cart-dd-item')?.dataset.price === '11');
    });
    await test('refinement preserves Tamil product matching', async page => {
        assert.deepEqual((await refine(page, 'pp பால்')).rows, [{id:'SYN_TAMIL',price:15}]);
    });
    await test('expired suggestions cannot preview an unrequested refined term', async page => {
        await page.evaluate(() => { window.clockOffset = 31000; });
        assert.deepEqual((await refine(page, 'pp 05')).rows, []);
    });
    for (const key of ['posOrganizationPartyId','posTerminalId','sessionId','salesModeId','catalogRevision']) {
        await test('refinement discards previous '+key+' suggestions', async page => {
            await page.evaluate(key => {
                const form = document.getElementById('cartInlineAddForm');
                if (key === 'catalogRevision') form.dataset.catalogRevision = 'r2';
                else form.elements[key].value += '_CHANGED';
            }, key);
            assert.deepEqual((await refine(page, 'pp 05')).rows, []);
        });
    }
    await test('unrelated query cannot show a cached product', async page => {
        assert.deepEqual((await refine(page, 'tea')).rows, []);
    });
    await test('a visible current product keeps its price and occurs only once', async page => {
        await page.locator('.pos-product-grid').evaluate(grid => {
            grid.innerHTML = '<form data-search-code="PP05"><input name="productId" value="SYN_PP05"><input name="unitPrice" value="13"><input name="salesModeId" value="RETAIL"><button><div>PP 05-size</div></button></form>';
        });
        assert.deepEqual((await refine(page, 'pp 05')).rows, [{id:'SYN_PP05',price:13}]);
    });
    await browser.close();
    console.log(JSON.stringify(results, null, 2));
    if (results.some(result => result.passed === false)) process.exitCode = 1;
})().catch(error => { console.error(error); process.exitCode = 1; });
