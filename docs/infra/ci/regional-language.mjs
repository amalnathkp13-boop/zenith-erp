// Client regression: explicitly marked UI only, fallback and SPA fragments, all six languages.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const require = createRequire(import.meta.url);
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = fileURLToPath(new URL('../../../', import.meta.url));
const read = relative => readFile(root + relative, 'utf8');
const app = 'component/zenith-erp-app/';
const catalog = JSON.parse(await read(app + 'script/RegionalLanguageMessages.json'));
const browser = await chromium.launch({headless:true, ...(process.env.CHROMIUM_PATH ? {executablePath:process.env.CHROMIUM_PATH} : {})});
try {
    const page = await browser.newPage();
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.setContent(`<div id="z-language-config" data-language="en"></div><div id="z-app-toolbtns"></div>
      <span data-z-i18n="Dashboard">Dashboard</span><span data-z-i18n="Unknown label">Unknown label</span>
      <span id="customer">Cash</span><input id="product" value="குண்டு உளுந்து"/>
      <span id="amount">₹1,234.50</span><span class="material-icons">translate</span>
      <input data-z-i18n-placeholder="Search pages, bills, customers…" value="Cash"/>
      <main id="z-language-page"><input type="radio" name="language" value="en" checked/>
        <input type="radio" name="language" value="ta"/><span data-language-preview="Sales">Sales</span></main>`);
    await page.addScriptTag({content:await read(app + 'screen/zenithstatic/js/regional-language-data.js')});
    await page.addScriptTag({content:await read(app + 'screen/zenithstatic/js/regional-language.js')});
    for (const option of catalog.languages) {
        await page.evaluate(code => {
            document.getElementById('z-language-config').dataset.language = code;
            window.ZenithLanguage.refresh();
        }, option.code);
        const expected = option.code === 'en' ? 'Dashboard' : catalog.messages.Dashboard[catalog.columns.indexOf(option.code)];
        await page.waitForFunction(text => document.querySelector('[data-z-i18n="Dashboard"]').textContent === text, expected);
        assert.equal(await page.locator('html').getAttribute('lang'), option.code);
        assert.equal(await page.locator('#customer').innerText(), 'Cash');
        assert.equal(await page.locator('#product').inputValue(), 'குண்டு உளுந்து');
        assert.equal(await page.locator('#amount').innerText(), '₹1,234.50');
        assert.equal(await page.locator('[data-z-i18n-placeholder]').inputValue(), 'Cash');
        assert.equal(await page.locator('[data-z-i18n="Unknown label"]').innerText(), 'Unknown label');
    }
    await page.evaluate(() => {
        document.getElementById('z-language-config').dataset.language = 'ta';
        const fragment=document.createElement('section'); fragment.innerHTML='<b data-z-i18n="Save">Save</b><b>Save</b>';
        document.body.appendChild(fragment);
    });
    await page.waitForFunction(() => document.querySelector('section b').textContent === 'சேமி');
    assert.equal(await page.locator('section b').last().innerText(), 'Save');
    await page.locator('input[name="language"][value="ta"]').check();
    assert.equal(await page.locator('[data-language-preview]').innerText(), 'விற்பனை');
    // An in-progress action changed its own marked label: translation must not reset it.
    await page.evaluate(() => { document.querySelector('section b').textContent='Processing…'; window.ZenithLanguage.refresh(); });
    await page.waitForTimeout(100);
    assert.equal(await page.locator('section b').first().innerText(), 'Processing…');
    assert.equal(await page.locator('[data-z-language-link]').count(), 1);
    assert.deepEqual(errors, []);
    console.log('Regional language client regression passed: six languages, fallback, data preservation, preview and SPA fragments.');
} finally { await browser.close(); }
