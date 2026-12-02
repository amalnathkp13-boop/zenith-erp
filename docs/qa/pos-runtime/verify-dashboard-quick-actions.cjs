// Run only with the disposable POS fixture; saves and restores its dashboard preference.
const fs = require('node:fs');
const path = require('node:path');
module.exports = async ({a, base, q, check, out}) => {
    if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(base)) throw Error('Loopback runtime required');
    const fields = ['salesKpi', 'opsKpi', 'hourly', 'payments', 'products'];
    const actions = [
        ['Billing Terminal', 'grid_view', '/apps/zenith/pos/Terminal'],
        ['Daily Summary', 'event', '/apps/zenith/pos/DailySummary'],
        ['Transactions', 'receipt_long', '/apps/zenith/pos/PosTransactions'],
        ['Reports', 'bar_chart', '/apps/zenith/pos/Reports'],
    ];
    const preferences = () => q("SELECT preference_key, preference_value FROM user_preference WHERE user_id='POS_QA_MANAGER' AND preference_key IN ('POS_DASH_HIDDEN','POS_DASH_ORDER') ORDER BY preference_key");
    const original = preferences();
    const hidden = original.find(row => row.preference_key === 'POS_DASH_HIDDEN')?.preference_value;
    const order = original.find(row => row.preference_key === 'POS_DASH_ORDER')?.preference_value;
    if (hidden?.split(',').some(key => key && !fields.includes(key))) throw Error('Use the unmodified disposable dashboard fixture');
    const businessRows = () => q('SELECT (SELECT count(*) FROM pos_transaction) AS bills, (SELECT count(*) FROM pos_transaction_item) AS items, (SELECT count(*) FROM pos_payment) AS payments, (SELECT count(*) FROM pos_expense) AS expenses');
    const beforeRows = businessRows();
    const page = await a.c.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    let token;
    async function geometry(shell, mask, width) {
        await page.setViewportSize({width, height: 1000});
        if (width <= 600) await page.waitForFunction(() => document.querySelector('.pos-dash-v2').getBoundingClientRect().left < innerWidth / 3);
        const result = await page.locator('.pos-dash-lower').evaluate(row => {
            const rect = element => {
                const box = element.getBoundingClientRect();
                return {left: box.left, right: box.right, top: box.top, bottom: box.bottom, width: box.width, height: box.height};
            };
            const card = row.querySelector('.pos-dash-actions');
            return {
                row: rect(row), card: rect(card), tracks: getComputedStyle(row).gridTemplateColumns.split(' ').length,
                pageWidth: document.documentElement.scrollWidth, viewport: innerWidth,
                links: [...card.querySelectorAll('a')].map(link => {
                    const label = link.querySelector('.pos-dash-action-label');
                    return {name: label?.innerText, label: label ? rect(label) : null, link: rect(link),
                        icon: link.querySelector('.material-icons')?.textContent, href: link.getAttribute('href')};
                }),
            };
        });
        const fits = result.links.length === actions.length && result.links.every((link, index) =>
            link.name === actions[index][0] && link.icon === actions[index][1] && link.href === actions[index][2] &&
            link.label?.width > 0 && link.label.left >= link.link.left && link.label.right <= link.link.right + 1 &&
            link.link.width >= 34 && link.link.height >= 34 && link.link.right <= result.card.right + 1 &&
            link.link.bottom <= result.card.bottom + 1);
        check(`${shell} Quick Actions retain labels, icons and targets: mask ${mask}, ${width}px`, fits &&
            result.pageWidth <= width + 1 && Math.abs(result.card.right - result.row.right) <= 1 &&
            (width <= 1250 || result.tracks === ((mask & 8) ? 2 : 3)), result);
    }
    try {
        for (const shell of ['apps', 'qapps']) {
            const url = `${base}/${shell}/zenith/pos/Dashboard`;
            for (let mask = 0; mask < 32; mask++) {
                await page.setViewportSize({width: 1600, height: 1000});
                await page.goto(url + '?showSettings=1');
                await page.locator('#pos-dash-settings').waitFor();
                token = await page.locator('#pos-dash-settings [name=moquiSessionToken]').inputValue();
                for (let index = 0; index < fields.length; index++) {
                    await page.locator(`[name=w_${fields[index]}]`).setChecked(!(mask & (1 << index)));
                }
                const saved = page.waitForResponse(response => /\/Dashboard\/saveDashLayout(?:\?|$)/.test(response.url()) && response.request().method() === 'POST');
                await page.locator('#pos-dash-settings').getByRole('button', {name: 'Save', exact: true}).click();
                check(`${shell} Customize saves mask ${mask}`, (await saved).status() < 400);
                await page.locator('#pos-dash-settings').waitFor({state: 'detached'});
                await page.locator('.pos-dash-actions').waitFor();
                const stored = preferences().find(row => row.preference_key === 'POS_DASH_HIDDEN')?.preference_value;
                check(`${shell} Customize persists mask ${mask}`, stored === fields.filter((key, index) => mask & (1 << index)).join(','));
                await geometry(shell, mask, 1600);
                if ([0, 8, 31].includes(mask)) {
                    await page.locator('.pos-dash-v2').screenshot({path: path.join(out, `${shell}-quick-actions-${mask}-desktop.png`)});
                    for (const width of [320, 390, 768, 1024]) await geometry(shell, mask, width);
                    await page.setViewportSize({width: 390, height: 1000});
                    await page.locator('.pos-dash-v2').screenshot({path: path.join(out, `${shell}-quick-actions-${mask}-mobile.png`)});
                }
            }
            await page.goto(url + '?showSettings=1');
            await page.locator('#pos-dash-settings').waitFor();
            check(shell + ' all-disabled preference survives revisit', await page.locator('#pos-dash-settings input[type=checkbox]:checked').count() === 0);
            await page.reload();
            await page.locator('#pos-dash-settings').waitFor();
            check(shell + ' all-disabled preference survives refresh', await page.locator('#pos-dash-settings input[type=checkbox]:checked').count() === 0);
            const links = page.locator('.pos-dash-actions a');
            await links.first().focus();
            for (let index = 0; index < actions.length; index++) {
                check(shell + ' keyboard focus reaches ' + actions[index][0], await links.nth(index).evaluate(link => link === document.activeElement));
                const response = await a.c.request.get(base + actions[index][2]);
                check(shell + ' existing destination responds: ' + actions[index][0], response.status() === 200);
                if (index < actions.length - 1) await page.keyboard.press('Tab');
            }
            for (const field of fields) await page.locator(`[name=w_${field}]`).check();
            await page.locator('#pos-dash-settings').getByRole('button', {name: 'Save', exact: true}).click();
            await page.locator('#pos-dash-settings').waitFor({state: 'detached'});
            await page.goto(url + '?showSettings=1');
            await page.locator('#pos-dash-settings').waitFor();
            check(shell + ' widgets re-enable and persist', await page.locator('#pos-dash-settings input[type=checkbox]:checked').count() === fields.length);
        }
    } finally {
        if (token) {
            const post = (transition, form) => a.c.request.post(base + '/apps/zenith/pos/Dashboard/' + transition, {form: {moquiSessionToken: token, ...form}});
            if (hidden == null) {
                await post('resetDashLayout', {});
                if (order != null) await post('saveDashOrder', {order});
            } else {
                await post('saveDashLayout', Object.fromEntries(fields.filter(key => !hidden.split(',').includes(key)).map(key => ['w_' + key, 'Y'])));
            }
        }
        await page.close();
        check('Quick Actions checks restore dashboard preferences exactly', JSON.stringify(preferences()) === JSON.stringify(original));
        check('Quick Actions checks leave business records unchanged', JSON.stringify(businessRows()) === JSON.stringify(beforeRows));
        check('Quick Actions checks introduce no browser exceptions', errors.length === 0, {errors});
    }
};
