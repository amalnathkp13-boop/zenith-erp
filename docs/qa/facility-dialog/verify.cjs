// Read-only browser regression. Install Playwright, then set FACILITY_QA_USER,
// FACILITY_QA_PASSWORD and optionally FACILITY_QA_ORG for a disposable local runtime.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const base = process.env.FACILITY_QA_BASE || 'http://127.0.0.1:18085';
assert(/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(base), 'Loopback runtime required');
assert(process.env.FACILITY_QA_USER && process.env.FACILITY_QA_PASSWORD, 'Local QA credentials required');
const out = process.env.FACILITY_QA_OUT || path.join(require('node:os').tmpdir(), 'facility-dialog-qa');
fs.mkdirSync(out, { recursive: true });

(async () => {
    const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || undefined });
    try {
        const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
        page.setDefaultTimeout(30000);
        await page.goto(base + '/Login');
        if (process.env.FACILITY_QA_ORG) await page.locator('#login_form [name=organizationId]').fill(process.env.FACILITY_QA_ORG);
        await page.locator('#login_form [name=username]').fill(process.env.FACILITY_QA_USER);
        await page.locator('#login_form [name=password]').fill(process.env.FACILITY_QA_PASSWORD);
        await page.locator('#login_form button[type=submit]').click();
        await page.waitForURL(url => !url.pathname.includes('Login'), { waitUntil: 'domcontentloaded' });
        for (const shell of ['apps', 'qapps']) {
            await page.goto(base + '/' + shell + '/zenith/Inventory/FindFacility', { waitUntil: 'domcontentloaded' });
            await page.locator('#warehouseFacilities.wf-ready').waitFor({ state: 'visible' });
            const trigger = page.locator('.wf-primary');
            const dialog = page.locator('#CreateFacilityDialog');
            const facilityCount = await page.locator('.wf-table tbody tr').count();
            for (const viewport of [{ width: 1440, height: 950 }, { width: 960, height: 720 }, { width: 390, height: 700 }]) {
                await page.setViewportSize(viewport);
                for (const close of ['button', 'escape', 'backdrop']) {
                    console.log('CHECK', shell, viewport.width, close);
                    await trigger.click();
                    await dialog.waitFor({ state: 'visible' });
                    const card = dialog.locator('.modal-content,.q-card').first();
                    await dialog.locator('.select2-selection,.q-select').click();
                    if (shell === 'apps') await page.locator('.select2-results__option').filter({ hasText: /^Office$/ }).click();
                    else await page.getByRole('option', { name: 'Office', exact: true }).click();
                    assert.equal(await dialog.locator('[name=facilityTypeEnumId]').inputValue(), 'FcTpOffice', 'Type dropdown remains usable above the backdrop');
                    await card.locator('#CreateFacilityForm button[type=submit]').scrollIntoViewIfNeeded();
                    const geometry = await dialog.evaluate(root => {
                        const card = root.querySelector('.modal-content,.q-card');
                        const rect = card.getBoundingClientRect();
                        const backdrop = document.querySelector('.modal-backdrop,.q-dialog__backdrop');
                        const uncovered = ['#z-subnav', '#zq-subnav', '#z-sidebar', '#zq-sidebar', '#top', '.q-header', '#ai-copilot-toggle'].filter(selector => {
                            const target = document.querySelector(selector);
                            if (!target) return false;
                            const r = target.getBoundingClientRect();
                            if (!r.width || !r.height || r.right <= 0 || r.left >= innerWidth) return false;
                            const stack = document.elementsFromPoint(Math.min(innerWidth - 2, r.right - 2), Math.max(2, r.top + 2));
                            const targetIndex = stack.findIndex(el => el === target || target.contains(el));
                            return targetIndex >= 0 && (stack.indexOf(backdrop) < 0 || stack.indexOf(backdrop) > targetIndex);
                        });
                        const fields = ['facilityName', 'gstStateCode', 'facilityGstin', 'postalCode'].map(name => {
                            const el = root.querySelector('[name=' + name + ']');
                            const r = el.closest('.q-field')?.getBoundingClientRect() || el.getBoundingClientRect();
                            return { left: r.left, right: r.right, width: r.width };
                        });
                        return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, uncovered, fields };
                    });
                    assert(geometry.left >= 0 && geometry.right <= viewport.width + 1, 'Dialog fits horizontally');
                    assert(geometry.top >= 0 && geometry.bottom <= viewport.height + 1, 'Dialog fits vertically');
                    assert.deepEqual(geometry.uncovered, [], 'Backdrop covers navigation, sidebar and floating controls');
                    for (const field of geometry.fields) {
                        assert(Math.abs(field.left - geometry.fields[0].left) < 2, 'Field left edges align');
                        assert(Math.abs(field.width - geometry.fields[0].width) < 2, 'Field widths match');
                        assert(field.right <= viewport.width && field.width > 100, 'Fields remain usable');
                    }
                    if (viewport.width === 1440 && close === 'button') await page.screenshot({ path: path.join(out, shell + '-new-facility.png') });
                    if (close === 'button') await dialog.locator('.modal-header button,.q-card__actions button').first().click();
                    else if (close === 'escape') await page.keyboard.press('Escape');
                    else await page.mouse.click(2, 2);
                    await dialog.waitFor({ state: 'hidden' });
                    await page.locator('.modal-backdrop,.q-dialog__backdrop').waitFor({ state: 'hidden' });
                    assert(await trigger.evaluate(el => el === document.activeElement || el.contains(document.activeElement)), 'Focus returns to New Facility');
                }
                console.log('PASS', shell, viewport.width, 'aligned fields, covered background, repeated opens and all close methods');
            }
            assert.equal(await page.locator('.wf-table tbody tr').count(), facilityCount, 'Read-only checks preserve facility records');
        }
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
