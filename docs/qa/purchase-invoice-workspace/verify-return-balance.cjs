const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const base = 'http://127.0.0.1:18085';
const invoiceId = 'PP_QA_RET_BAL';
const authorization = username => ({
    Authorization: 'Basic ' + Buffer.from(username + ':moqui').toString('base64'),
});

(async () => {
    const browser = await chromium.launch({ channel: 'msedge' });
    try {
        const admin = await browser.newContext();
        const page = await admin.newPage();
        await admin.request.get(base + '/apps/zenith/Purchase/CreatePurchaseInvoice', { headers: authorization('john.doe') });
        await page.goto(base + '/apps/zenith/Purchase/CreatePurchaseInvoice');
        const token = await page.locator('.piw').getAttribute('data-token');
        const seed = await admin.request.post(base + '/apps/zenith/pricing/VendorBillQaAcceptance/initialize', {
            form: { moquiSessionToken: token },
        });
        assert.equal(seed.status(), 200, 'Disposable fixture initialized exactly once');
        assert.equal((await seed.json()).initialized, true);
        await admin.close();

        const context = await browser.newContext({ serviceWorkers: 'block' });
        const p = await context.newPage();
        await context.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
        await context.request.get(base + '/apps/zenith/Purchase/FindPurchaseInvoice', {
            headers: authorization('purchase.pricing.qa'),
        });
        for (const shell of ['apps', 'qapps']) {
            await p.goto(`${base}/${shell}/zenith/Purchase/EditPurchaseInvoice?invoiceId=${invoiceId}`);
            await p.waitForFunction(() => document.querySelector('[data-total-hint]')?.textContent === 'Saved invoice totals');
            const total = field => p.locator(`.piw-summary [data-total="${field}"]`).innerText();
            assert.match(await total('balance'), /844\.50/, shell + ' balance includes only the posted return');
            assert.match(await total('total'), /1,180\.50/, shell + ' original invoice total is preserved');
            assert.match(await total('returnCredit'), /236\.00/, shell + ' summary shows the posted return');
            await p.getByRole('button', { name: 'Record payment promise', exact: true }).click();
            const promise = p.locator('[data-modal="amount"]');
            assert.equal(await promise.inputValue(), '819.5', shell + ' suggested promise accounts for the credit and existing promise');
            assert.equal(await promise.getAttribute('max'), '819.5', shell + ' amount limit matches server payable');
            await p.getByRole('button', { name: 'Close', exact: true }).click();
            await p.locator('[data-action=print]').click();
            const printValue = label => p.locator('.piw-print-totals > div').filter({hasText: label}).locator('strong').innerText();
            assert.match(await printValue('Posted returns'), /[-\u2212].*236\.00/, shell + ' print shows the applied credit');
            assert.match(await printValue('Balance due'), /844\.50/, shell + ' print shows reconciled balance');
            console.log('PASS', shell, 'posted return summary, payment promise limit and print preview');
        }
        await context.close();
    } finally {
        await browser.close();
    }
})().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
