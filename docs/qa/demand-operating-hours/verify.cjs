const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const base = process.env.DEMAND_QA_BASE || 'http://127.0.0.1:18085';
assert(/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(base), 'Localhost only');
for (const key of ['USER', 'PASSWORD', 'OUT']) assert(process.env['DEMAND_QA_' + key], key + ' required');
const out = process.env.DEMAND_QA_OUT;
fs.mkdirSync(out, { recursive: true });
const pass = message => console.log('PASS ' + message);
(async () => {
    const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge' });
    let page, token, original;
    async function post(shell, data, csrf = token, method = 'POST') {
        const response = await page.request.fetch(base + '/' + shell + '/zenith/Inventory/DemandForecast/saveReorderHours', {
            method, headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
            ...(method === 'POST' ? { form: { ...data, ...(csrf ? { moquiSessionToken: csrf } : {}) } } : {})
        });
        const text = await response.text();
        let json;
        try { json = JSON.parse(text); }
        catch (error) {
            // The framework token guard may return a non-JSON error before the transition runs.
            assert(csrf !== token || method === 'GET', 'Normal form response must be JSON');
            assert(response.status() >= 400 && /session.?token|csrf|secure form/i.test(text), 'Framework rejected the unsafe request');
            return ['Session token rejected'];
        }
        const errors = [].concat(json.errors || [], json.validationErrors || []).map(e => typeof e === 'string' ? e : e.message).filter(Boolean);
        assert(!errors.some(e => /Exception|Cannot get property|No such property/.test(e)), 'No server exception');
        return errors;
    }
    async function open(shell) {
        await page.goto(base + '/' + shell + '/zenith/Inventory/DemandForecast', { waitUntil: 'domcontentloaded' });
        await page.locator('#demandForecastPage').waitFor();
        const button = page.getByRole('button', { name: /Operating hours/ });
        assert.equal(await button.count(), 1, 'One hours entry point');
        const bounds = await button.boundingBox();
        assert(bounds && bounds.y >= 0 && bounds.y + bounds.height < 950, 'Hours control visible without scrolling');
        await button.click();
        await page.locator('#ReorderHoursForm').waitFor();
        if (shell === 'qapps') await page.locator('#ReorderHoursDialog .q-dialog__inner--animating').waitFor({ state: 'detached' });
        console.log('Opened ' + shell + ' hours dialog');
        const tokenField = page.locator('input[name=moquiSessionToken]').first();
        if (await tokenField.count()) token = await tokenField.getAttribute('value');
    }
    async function values() {
        return Promise.all(['reorderOpenHour', 'reorderCloseHour'].map(name => page.locator('#ReorderHoursForm select[name=' + name + ']').inputValue()));
    }
    async function choose(shell, name, value, label) {
        const form = page.locator('#ReorderHoursForm');
        if (shell === 'apps') await form.locator('select[name=' + name + ']').selectOption(value, { force: true });
        else {
            await form.locator('.q-field').filter({ hasText: label }).click();
            await page.getByRole('option', { name: value === '0' ? '12 AM (midnight)' : '10 PM', exact: true }).click();
        }
    }
    try {
        page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
        page.setDefaultTimeout(90000);
        await page.goto(base + '/Login', { waitUntil: 'domcontentloaded' });
        for (const [name, value] of [['organizationId', 'POS_QA_A'], ['username', process.env.DEMAND_QA_USER], ['password', process.env.DEMAND_QA_PASSWORD]])
            await page.locator('#login_form [name=' + name + ']').fill(value);
        await page.locator('#login_form button[type=submit]').click();
        await page.waitForURL(u => !u.pathname.includes('Login'), { waitUntil: 'domcontentloaded' });
        if (process.argv.includes('--layout-only')) {
            for (const shell of ['apps', 'qapps']) for (const width of [1440, 960, 390]) {
                await page.setViewportSize({ width, height: 950 });
                await open(shell);
                await choose(shell, 'reorderOpenHour', '0', 'Default opening hour');
                const dialog = page.locator(shell === 'apps' ? '#ReorderHoursDialog .modal-content' : '#ReorderHoursDialog .q-card');
                const bounds = await dialog.boundingBox();
                assert(bounds && bounds.x >= 0 && bounds.x + bounds.width <= width);
                if (shell === 'apps') {
                    const rows = await page.locator('#ReorderHoursForm .form-group:has(select)').evaluateAll(ns => ns.map(n => {
                        const label = n.querySelector('label').getBoundingClientRect();
                        const input = n.querySelector('.select2-container').getBoundingClientRect();
                        return { labelRight: label.right, labelBottom: label.bottom, inputLeft: input.left, inputTop: input.top };
                    }));
                    assert(rows.every(r => width > 600 ? r.labelRight <= r.inputLeft - 5 : r.labelBottom <= r.inputTop + 2), 'Captions and fields align without overlap');
                }
                await page.screenshot({ path: path.join(out, shell + '-final-' + width + '.png') });
            }
            pass('Read-only layout checks passed in both shells at all three widths');
            return;
        }
        for (const shell of ['apps', 'qapps']) {
            await open(shell);
            if (!original) original = await values();
            const href = await page.locator('.df-store-hours-link').getAttribute('href');
            assert.equal(new URL(href, base).pathname, '/' + shell + '/zenith/Stores/FindStore', 'Store settings navigation stays on current shell');
            await choose(shell, 'reorderOpenHour', '0', 'Default opening hour');
            await choose(shell, 'reorderCloseHour', '22', 'Default closing hour');
            const [response] = await Promise.all([
                page.waitForResponse(r => r.url().includes('/saveReorderHours') && r.request().method() === 'POST'),
                page.locator('#ReorderHoursForm').locator('button[type=submit]').click()
            ]);
            await response.finished();
            await open(shell);
            assert.deepEqual(await values(), ['0', '22'], 'Midnight retained after reload');
            await page.screenshot({ path: path.join(out, shell + '-midnight.png') });
            pass(shell + ': visible header control, UI save and midnight reload');
            for (const data of [
                { reorderOpenHour: '24', reorderCloseHour: '22' },
                { reorderOpenHour: '-1', reorderCloseHour: '22' },
                { reorderOpenHour: 'text', reorderCloseHour: '22' },
                { reorderOpenHour: '0', reorderCloseHour: '25' },
                { reorderOpenHour: '0', reorderCloseHour: 'text' },
                { reorderOpenHour: '0', reorderCloseHour: '0' }
            ]) {
                const errors = await post(shell, { ...data, organizationPartyId: 'POS_QA_B' });
                assert(errors.length, 'Invalid posted values rejected');
                await open(shell);
                assert.deepEqual(await values(), ['0', '22'], 'Invalid input leaves previous values intact');
            }
            for (const [csrf, method] of [['', 'POST'], ['wrong-token', 'POST'], [token, 'GET']]) {
                assert((await post(shell, { reorderOpenHour: '6', reorderCloseHour: '18' }, csrf, method)).length);
                await open(shell);
                assert.deepEqual(await values(), ['0', '22']);
            }
            pass(shell + ': invalid hours, missing/wrong token and GET rejected without changing settings');
            await page.goto(new URL(href, base).href, { waitUntil: 'domcontentloaded' });
            await page.getByRole('heading', { name: 'Stores', exact: true }).waitFor();
            pass(shell + ': store settings link opens the scoped Stores page');
            for (const width of [960, 390]) {
                await page.setViewportSize({ width, height: 950 });
                await open(shell);
                const bounds = await page.locator(shell === 'apps' ? '#ReorderHoursDialog .modal-content' : '#ReorderHoursDialog .q-card').boundingBox();
                assert(bounds && bounds.x >= 0 && bounds.x + bounds.width <= width, 'Form fits viewport');
                await page.screenshot({ path: path.join(out, shell + '-' + width + '.png') });
                assert(await page.locator('#ReorderHoursForm').locator('button[type=submit]').isVisible());
            }
            await page.setViewportSize({ width: 1440, height: 950 });
        }
        fs.writeFileSync(path.join(out, 'original-hours.json'), JSON.stringify(original));
    } catch (error) {
        if (page) await page.screenshot({ path: path.join(out, 'failure.png') }).catch(() => {});
        throw error;
    } finally {
        if (original && token) {
            const errors = await post('apps', { reorderOpenHour: original[0], reorderCloseHour: original[1] });
            assert.deepEqual(errors, [], 'Restore original configured window');
            pass('Original opening/closing values restored');
        }
        await browser.close();
    }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
