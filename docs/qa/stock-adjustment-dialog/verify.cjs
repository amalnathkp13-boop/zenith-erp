// Read-only local browser check. Set STOCK_ADJ_QA_USER, STOCK_ADJ_QA_PASSWORD
// and optionally STOCK_ADJ_QA_ORG. Playwright must be installed.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const base = process.env.STOCK_ADJ_QA_BASE || 'http://127.0.0.1:18085';
assert(/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(base), 'Disposable loopback runtime required');
assert(process.env.STOCK_ADJ_QA_USER && process.env.STOCK_ADJ_QA_PASSWORD, 'Local QA credentials required');
const out = process.env.STOCK_ADJ_QA_OUT || path.join(require('node:os').tmpdir(), 'stock-adjustment-dialog-qa');
fs.mkdirSync(out, { recursive: true });

(async () => {
    const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || undefined });
    try {
        const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
        page.setDefaultTimeout(30000);
        const writes = [];
        page.on('request', request => {
            if (request.method() === 'POST' && /\/(createAdjustment|applyAdjustment|approveAdjustment)(\?|$)/.test(request.url())) writes.push(request.url());
        });
        await page.goto(base + '/Login');
        if (process.env.STOCK_ADJ_QA_ORG) await page.locator('#login_form [name=organizationId]').fill(process.env.STOCK_ADJ_QA_ORG);
        await page.locator('#login_form [name=username]').fill(process.env.STOCK_ADJ_QA_USER);
        await page.locator('#login_form [name=password]').fill(process.env.STOCK_ADJ_QA_PASSWORD);
        await page.locator('#login_form button[type=submit]').click();
        await page.waitForURL(url => !url.pathname.includes('Login'), { waitUntil: 'domcontentloaded' });
        for (const shell of ['apps', 'qapps']) {
            await page.goto(base + '/' + shell + '/zenith/Inventory/StockAdjustments', { waitUntil: 'domcontentloaded' });
            await page.locator('.sa-card.sa-enhanced').waitFor();
            const before = await page.locator('#AdjListForm_table').innerText();
            const trigger = page.locator('.sa-new');
            const dialog = page.locator('#NewAdjDialog');
            for (const viewport of [{ width: 1440, height: 950 }, { width: 960, height: 720 }, { width: 594, height: 700 }, { width: 390, height: 700 }]) {
                await page.setViewportSize(viewport);
                for (const close of ['button', 'escape', 'backdrop']) {
                    console.log('CHECK', shell, viewport.width, close);
                    await trigger.click();
                    await dialog.waitFor({ state: 'visible' });
                    await dialog.locator('.q-dialog__inner--animating').waitFor({ state: 'detached' });
                    if (shell === 'apps') {
                        await dialog.locator('.select2-selection').first().click();
                        await page.locator('.select2-results__option[aria-selected]').first().click();
                        await dialog.locator('.select2-selection').nth(1).click();
                        await page.locator('.select2-results__option').filter({ hasText: /^Expiry$/ }).click();
                    } else {
                        const warehouseName = (await dialog.locator('.q-select:has([name=newFacilityId]) .q-field__native>span').textContent()).trim();
                        await dialog.getByRole('combobox', { name: 'Warehouse', exact: true }).click();
                        await page.getByRole('option', { name: warehouseName, exact: true }).click();
                        await dialog.getByRole('combobox', { name: 'Reason', exact: true }).click();
                        await page.getByRole('option', { name: 'Expiry', exact: true }).click();
                    }
                    assert((await dialog.locator('[name=newFacilityId]').inputValue()).length > 0, 'Warehouse selection retains its value');
                    assert.equal(await dialog.locator('[name=newAdjustmentType]').inputValue(), 'Expiry', 'Reason selection retains its value');
                    const date = dialog.locator('input[name=newAdjustmentDate]');
                    await date.fill('');
                    if (shell === 'apps') {
                        await dialog.locator('.input-group-addon').click();
                        await page.locator('.bootstrap-datetimepicker-widget:visible td.day').filter({ hasText: /^15$/ }).first().click();
                    } else {
                        await dialog.locator('.q-field__prepend .q-icon').click();
                        await page.locator('.q-date__calendar-item--in button').filter({ hasText: /^15$/ }).click();
                        await page.locator('.q-date').waitFor({ state: 'hidden' });
                    }
                    assert((await date.inputValue()).length > 0, 'Date picker selects a date');
                    await dialog.locator('textarea[name=newRemarks]').fill('');
                    const geometry = await dialog.evaluate(root => {
                        const r = root.querySelector('.modal-content,.q-card').getBoundingClientRect();
                        const fields = ['newFacilityId', 'newAdjustmentType', 'newAdjustmentDate', 'newRemarks'].map(name => {
                            const input = root.querySelector('[name=' + name + ']');
                            const control = input.closest('.q-field')?.querySelector('.q-field__control') || input.closest('.input-group') || (input.tagName === 'SELECT' ? input.nextElementSibling : input);
                            const box = control.getBoundingClientRect();
                            const label = input.closest('.q-field')?.querySelector('.q-field__label') || input.closest('.form-group').querySelector('label');
                            const calendar = name === 'newAdjustmentDate' ? root.querySelector('.input-group-addon,.q-field__prepend')?.getBoundingClientRect() : null;
                            return { left: box.left, right: box.right, width: box.width, height: box.height, labelRight: label.getBoundingClientRect().right, calendarLeft: calendar?.left };
                        });
                        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height, fields, submitLeft: root.querySelector('button[type=submit]').getBoundingClientRect().left };
                    });
                    assert(geometry.left >= 0 && geometry.right <= viewport.width + 1, 'Dialog fits horizontally');
                    assert(geometry.top >= 0 && geometry.bottom <= viewport.height + 1, 'Dialog fits vertically');
                    if (viewport.width === 1440 && close === 'button') await page.screenshot({ path: path.join(out, shell + '-compact.png') });
                    if (viewport.width > 480) {
                        assert(geometry.width <= 762 && geometry.height < 430 && geometry.top <= 16, 'Compact top-aligned dialog matches the first reference: ' + JSON.stringify(geometry));
                        geometry.fields.forEach(field => {
                            assert(Math.abs(field.left - geometry.fields[0].left) < 2, 'Controls align');
                            assert(field.labelRight < field.left, 'Labels stay to the left');
                        });
                        assert(Math.abs(geometry.fields[0].width - 196) < 2 && Math.abs(geometry.fields[1].width - 247) < 2, 'Warehouse is narrower than Reason, matching the reference');
                        assert(Math.abs(geometry.fields[2].width - 176) < 2, 'Date control matches the reference width');
                        assert(geometry.fields[2].calendarLeft > geometry.fields[2].left + geometry.fields[2].width / 2, 'Calendar button stays on the right');
                        assert(Math.abs(geometry.submitLeft - geometry.fields[0].left) < 3, 'Create aligns with the controls');
                        assert(geometry.fields.slice(0, 3).every(field => field.height <= 40), 'Single-line controls retain compact heights');
                        assert(geometry.fields[3].height >= 50, 'Remarks retain space for two lines');
                        assert(geometry.fields[3].width > 300 && geometry.fields[3].width <= 442, 'Remarks retain the wider compact field');
                    }
                    if (close === 'button') await dialog.locator('.modal-header button,.q-card__actions button').first().click();
                    else if (close === 'escape') await page.keyboard.press('Escape');
                    else await page.mouse.click(2, 2);
                    await dialog.waitFor({ state: 'hidden' });
                    await page.locator('.modal-backdrop,.q-dialog__backdrop').waitFor({ state: 'hidden' });
                    assert(await trigger.evaluate(el => el === document.activeElement || el.contains(document.activeElement)), 'Focus returns to New Adjustment');
                }
                console.log('PASS', shell, viewport.width, 'compact layout, picker, dropdown and repeated close methods');
            }
            assert.equal(await page.locator('#AdjListForm_table').innerText(), before, 'Dialog selections do not change list filters or records');
        }
        assert.deepEqual(writes, [], 'No stock writes during UI checks');
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
