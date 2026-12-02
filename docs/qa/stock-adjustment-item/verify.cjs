// Read-only layout/keyboard check against an existing disposable local draft.
// Set STOCK_ADJ_QA_USER, STOCK_ADJ_QA_PASSWORD, STOCK_ADJ_QA_ORG and STOCK_ADJ_QA_ID.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const base = process.env.STOCK_ADJ_QA_BASE || 'http://127.0.0.1:18085';
assert(/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(base), 'Loopback QA runtime required');
for (const key of ['USER', 'PASSWORD', 'ORG', 'ID']) assert(process.env['STOCK_ADJ_QA_' + key], key + ' required');
const out = process.env.STOCK_ADJ_QA_OUT || path.join(require('node:os').tmpdir(), 'stock-adjustment-item-qa');
fs.mkdirSync(out, { recursive: true });

(async () => {
    const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || undefined });
    try {
        const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
        page.setDefaultTimeout(90000);
        const writes = [];
        // Abort attempted writes as well as failing the check: this test never changes stock.
        await page.route(/\/(addItem|deleteItem|applyAdjustment|approveAdjustment)(\?|$)/, async route => {
            writes.push(route.request().url());
            await route.abort();
        });
        await page.goto(base + '/Login', { waitUntil: 'domcontentloaded' });
        for (const [name, key] of [['organizationId', 'ORG'], ['username', 'USER'], ['password', 'PASSWORD']]) {
            await page.locator('#login_form [name=' + name + ']').fill(process.env['STOCK_ADJ_QA_' + key]);
        }
        await page.locator('#login_form button[type=submit]').click();
        await page.waitForURL(url => !url.pathname.includes('Login'), { waitUntil: 'domcontentloaded' });
        for (const shell of ['apps', 'qapps']) {
            await page.goto(base + '/' + shell + '/zenith/Inventory/EditStockAdjustment?stockAdjustmentId=' + encodeURIComponent(process.env.STOCK_ADJ_QA_ID), { waitUntil: 'domcontentloaded' });
            const form = page.locator('#AddItemForm');
            await form.locator('.zpe-form[data-ready=true]').waitFor();
            const tableBefore = await page.locator('#ItemList_table').innerText();
            const selected = form.locator('.zpe-product').filter({ hasText: 'Disposable POS A P18' });
            await selected.click();
            assert.equal(await selected.getAttribute('aria-pressed'), 'true');
            for (const width of [1440, 960, 594, 390]) {
                await page.setViewportSize({ width, height: 950 });
                for (const name of ['actualQuantity', 'remarks']) {
                    const input = form.locator('[name=' + name + ']');
                    await input.fill(name === 'actualQuantity' ? '2' : 'Layout QA');
                    await input.press('Enter');
                    assert.equal(await input.inputValue(), name === 'actualQuantity' ? '2' : 'Layout QA');
                }
                const serials = form.locator('[name=countedSerialNumbers]');
                await serials.fill('serial-one');
                await serials.press('End');
                await serials.press('Enter');
                await serials.pressSequentially('serial-two');
                assert.equal(await serials.inputValue(), 'serial-one\nserial-two', 'Serial entry keeps new lines');
                const search = form.getByRole('searchbox', { name: 'Find a product' });
                await search.press('Enter');
                assert.deepEqual(writes, [], 'Enter must not attempt a stock write');
                if (shell === 'qapps') {
                    const fields = await form.locator('.zpe-fields .q-field').evaluateAll(nodes => nodes.map(el => {
                        const control = el.querySelector('.q-field__control').getBoundingClientRect();
                        const label = el.querySelector('.q-field__label').getBoundingClientRect();
                        const input = el.querySelector('input,textarea');
                        const style = getComputedStyle(input);
                        return { gap: control.top - label.bottom, border: style.borderWidth, outline: style.outlineWidth,
                            left: control.left, right: control.right, textFits: el.querySelector('.q-field__label').scrollHeight <= label.height + 1 };
                    }));
                    assert(fields.every(f => f.gap >= 3 && f.textFits), 'Wrapped captions stay above controls');
                    assert(fields.every(f => f.left >= 0 && f.right <= width), 'Fields fit the viewport');
                    assert(fields.every(f => f.border === '0px' && f.outline === '0px'), 'Only the Quasar control draws its border');
                    const batch = form.getByRole('combobox', { name: 'Batch / lot (batch products only)', exact: true });
                    await batch.click();
                    const menu = page.getByRole('listbox');
                    await menu.waitFor();
                    assert(await menu.evaluate(el => !['transparent', 'rgba(0, 0, 0, 0)'].includes(getComputedStyle(el).backgroundColor)), 'Batch menu has an opaque surface');
                    if (width === 1440) await page.screenshot({ path: path.join(out, 'qapps-batch-menu.png') });
                    const option = page.getByRole('option').first();
                    if (await option.count()) await option.click(); else await page.keyboard.press('Escape');
                    await menu.waitFor({ state: 'hidden' });
                    await batch.press('Enter');
                    await menu.waitFor();
                    await page.keyboard.press('Escape');
                    await menu.waitFor({ state: 'hidden' });
                    assert.deepEqual(writes, [], 'Batch keyboard selection never submits');
                    const clear = form.locator('.q-select .q-field__focusable-action');
                    if (await clear.count()) await clear.first().click();
                } else {
                    const batch = form.locator('.select2-selection').first();
                    await batch.click();
                    await page.locator('.select2-results').waitFor();
                    await page.keyboard.press('Escape');
                }
                await form.locator('.zpe-entry').screenshot({ path: path.join(out, shell + '-' + width + '.png') });
                assert.equal(await page.locator('#ItemList_table').innerText(), tableBefore);
                console.log('PASS', shell, width, 'labels, fields, batch picker, Enter and multiline serials');
            }
        }
        assert.deepEqual(writes, []);
        // Exercise the real theme preference, then intercept explicit Add before it writes.
        await page.evaluate(() => localStorage.setItem('zqDark', '1'));
        await page.setViewportSize({ width: 1440, height: 950 });
        await page.reload({ waitUntil: 'domcontentloaded' });
        const form = page.locator('#AddItemForm');
        await form.locator('.zpe-form[data-ready=true]').waitFor();
        assert(await page.locator('body').evaluate(el => el.classList.contains('body--dark')));
        await form.locator('[data-product-id=POS_QA_A_P18]').click();
        await form.locator('[name=actualQuantity]').fill('2');
        await form.locator('.zpe-entry').screenshot({ path: path.join(out, 'qapps-dark.png') });
        const request = page.waitForRequest(r => r.method() === 'POST' && /\/addItem(?:\?|$)/.test(r.url()));
        await form.locator('button[type=submit]').press('Enter');
        const submitted = await request;
        const body = submitted.postData();
        assert(body.includes('name="productId"\r\n\r\nPOS_QA_A_P18'), 'Selected product is submitted');
        assert(body.includes('name="actualQuantity"\r\n\r\n2'), 'Actual count is submitted');
        assert.equal(writes.length, 1, 'Explicit keyboard activation of Add sends one request');
        console.log('PASS dark theme and explicit Add payload (aborted before any write)');
        await page.evaluate(() => localStorage.removeItem('zqDark'));
    } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
