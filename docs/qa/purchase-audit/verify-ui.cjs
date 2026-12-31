// Browser checks for the Purchase audit. Disposable localhost shop only; see README.md.
const {chromium} = require('playwright');
const {randomUUID} = require('node:crypto');
const base = process.env.PURCHASE_QA_URL || 'http://127.0.0.1:18193';
if (!['localhost', '127.0.0.1'].includes(new URL(base).hostname)) throw new Error('Use a disposable localhost runtime.');
const shell = '/' + (process.env.PURCHASE_QA_SHELL || 'apps') + '/zenith/';
const failures = [];
let passed = 0;
const same = (actual, expected) => {
    if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error('got ' + JSON.stringify(actual) + ', expected ' + JSON.stringify(expected));
};

(async () => {
    const browser = await chromium.launch({executablePath: process.env.PURCHASE_QA_CHROME || undefined});
    const context = await browser.newContext({viewport: {width: 1366, height: 900}});
    const signIn = {Authorization: 'Basic ' + Buffer.from('purchase.pricing.qa:moqui').toString('base64')};
    await context.request.get(base + shell + 'Purchase/FindPurchaseOrder', {headers: signIn});
    const page = await context.newPage();
    page.on('dialog', dialog => dialog.accept());
    const open = path => page.goto(base + path, {waitUntil: 'load'});
    const test = async (name, body) => {
        try { await body(); passed++; } catch (error) { failures.push(name + ' :: ' + error.message.split('\n')[0]); }
    };
    const token = () => page.locator('[data-token]').or(page.locator('input[name=moquiSessionToken]')).first()
        .evaluate(element => element.dataset.token || element.value);
    const createOrder = async (orderName = '', productId = '') => {
        await open(shell + 'Purchase/CreatePurchaseOrder');
        const line = (description, unitAmount) => ({productId, description, quantity: '1', unitAmount});
        const response = await context.request.post(base + shell + 'Purchase/CreatePurchaseOrder/saveDraft', {form: {
            moquiSessionToken: await token(),
            payloadJson: JSON.stringify({requestId: randomUUID(), vendorPartyId: 'PP_QA_VENDOR_A', orderName, orderDate: '2026-12-12',
                lines: [line('Synthetic line one', '10'), line('Synthetic line two', '20')]})
        }});
        const text = await response.text(), saved = text.startsWith('{') ? JSON.parse(text) : {};
        if (!saved.orderId) throw new Error('setup: ' + response.status() + ' ' + text.slice(0, 200));
        return saved.orderId;
    };
    const orderPath = orderId => shell + 'Purchase/EditPurchaseOrder?orderId=' + orderId;
    const quantities = () => page.locator('[data-po-lines] [data-po-qty]').evaluateAll(all => all.map(input => Number(input.value)));

    await test('13 the bill screen offers every approved GST rate', async () => {
        await open(shell + 'Purchase/CreatePurchaseInvoice');
        await page.locator('.piw[data-initialized=true]').waitFor();
        await page.locator('[data-field=productSearch]').fill('PP_QA_PRODUCT_A');
        await page.locator('[data-product="0"]').click();
        await page.locator('select[data-line-field=taxPercentage]').waitFor();
        const rates = await page.locator('select[data-line-field=taxPercentage] option').allTextContents();
        same(['0', '3', '5', '18'].filter(rate => !rates.includes(rate)), []);
        // A saved line keeps showing its own rate after that rate is retired.
        await page.route('**/*workspace*', async route => {
            const response = await route.fetch(), text = await response.text();
            await route.fulfill({response, body: text.replace(/("gstRates"\s*:\s*\[)[^\]]*\]/, '$10,5]')});
        });
        await page.reload();
        await page.locator('.piw[data-initialized=true]').waitFor();
        await page.locator('[data-field=productSearch]').fill('PP_QA_PRODUCT_A');
        await page.locator('[data-product="0"]').click();
        const rate = page.locator('select[data-line-field=taxPercentage]');
        await rate.waitFor();
        const shown = await rate.inputValue(), options = await rate.locator('option').allTextContents();
        await page.unrouteAll({behavior: 'ignoreErrors'});
        same([shown, options], ['18', ['0', '5', '18']]);
    });
    await test('13 the original bill form and an unlinked return offer the same rates', async () => {
        await open(shell + 'Purchase/CreatePurchaseInvoice');
        const post = (path, form) => token().then(moquiSessionToken => context.request.post(base + shell + 'Purchase/' + path, {form: {moquiSessionToken, ...form}}));
        const bill = await (await post('FindPurchaseInvoice/updateWorkspace', {workspaceAction: 'save', payloadJson: JSON.stringify({
            header: {vendorPartyId: 'PP_QA_VENDOR_A', vendorInvoiceNumber: 'PA-' + Date.now(), invoiceDate: '2026-12-12', currencyUomId: 'INR', supplyNature: 'REGULAR', itcEligible: 'Y'},
            lines: [{productId: 'PP_QA_PRODUCT_A', description: 'Synthetic item', quantity: 1, amount: 100, taxPercentage: 18, discountPercent: 0}]})})).text();
        const invoiceId = bill.match(/"invoiceId"\s*:\s*"([^"]+)"/)?.[1];
        if (!invoiceId) throw new Error('setup: ' + bill.slice(0, 200));
        const note = new URL((await post('PurchaseReturns/createDebitNote', {vendorPartyId: 'PP_QA_VENDOR_A', organizationPartyId: 'PP_QA_A', invoiceDate: '2026-12-12'})).url());
        if (!note.searchParams.get('invoiceId')) throw new Error('setup: ' + note);
        for (const path of ['EditPurchaseInvoice?legacy=Y&invoiceId=' + invoiceId, 'PurchaseReturnDetail?invoiceId=' + note.searchParams.get('invoiceId')]) {
            const text = await (await context.request.get(base + '/apps/zenith/Purchase/' + path)).text();
            same([path.split('?')[0], />\s*3%\s*</.test(text), />\s*0% \(Exempt\)\s*</.test(text)], [path.split('?')[0], true, true]);
        }
    });
    await test('14 the order print works when the title has special characters', async () => {
        const orderId = await createOrder('Nuts & bolts');
        // Read the print document itself, so the check does not need the PDF engine.
        const response = await context.request.get(base + '/apps/zenith/Purchase/OrderPrint?renderMode=xsl-fo&orderId=' + orderId);
        const result = await page.evaluate(text => {
            const print = new DOMParser().parseFromString(text.trim(), 'application/xml');
            return [print.documentElement.nodeName, print.querySelectorAll('parsererror').length, print.documentElement.textContent.includes('Nuts & bolts')];
        }, await response.text());
        same(result, ['fo:root', 0, true]);
    });
    await test('15 saving one order line keeps the changes typed in the others', async () => {
        await open(orderPath(await createOrder()));
        await page.locator('[data-po-qty]').nth(0).fill('5');
        await page.locator('[data-po-qty]').nth(1).fill('7');
        await Promise.all([page.waitForNavigation(), page.locator('[data-save-line]').nth(0).click()]);
        await page.locator('[data-po-qty]').nth(1).waitFor();
        same(await quantities(), [5, 7]);
    });
    await test('15 removing a line does not drop unsaved changes', async () => {
        await open(orderPath(await createOrder()));
        await page.locator('[data-po-qty]').nth(1).fill('7');
        await page.locator('[data-remove-po-line]').nth(0).click();
        await page.waitForTimeout(1500);
        same([await quantities(), await page.locator('[data-po-unsaved]').isVisible()], [[1, 7], true]);
    });
    await test('16 Enter in a delivery draft saves the draft and nothing else', async () => {
        await open(orderPath(await createOrder('', 'PP_QA_PRODUCT_A')));
        const response = await context.request.post(base + shell + 'Purchase/EditPurchaseOrder/prepareDelivery', {form: {
            moquiSessionToken: await token(), orderId: new URL(page.url()).searchParams.get('orderId'), receiptDate: '2026-12-12'}});
        const path = new URL(response.url());
        if (!path.searchParams.get('grnId')) throw new Error('setup: ' + path.pathname + path.search);
        await open(path.pathname + path.search);
        let action;
        page.on('request', request => { if (request.url().includes('/saveDraft')) action = new URLSearchParams(request.postData()).get('draftAction'); });
        await page.locator('input[name=vendorInvoiceNumber]').fill('PA-ENTER');
        await Promise.all([page.waitForNavigation(), page.locator('input[name=vendorInvoiceNumber]').press('Enter')]);
        same([action, await page.locator('input[name=vendorInvoiceNumber]').inputValue()], ['save', 'PA-ENTER']);
    });
    for (const screen of ['ContactProfile', 'EditContact']) await test('17 New PO on ' + screen + ' opens the order form for that supplier', async () => {
        await open(shell + 'Contacts/' + screen + '?partyId=PP_QA_VENDOR_A');
        await Promise.all([page.waitForNavigation(), page.getByRole('link', {name: 'New PO'}).first().click()]);
        same([new URL(page.url()).pathname, new URL(page.url()).searchParams.get('vendorPartyId')],
            [shell + 'Purchase/CreatePurchaseOrder', 'PP_QA_VENDOR_A']);
    });

    await browser.close();
    console.log('PURCHASE_AUDIT_UI passed=' + passed + ' failed=' + failures.length + failures.map(failure => '\n  FAIL ' + failure).join(''));
    process.exitCode = failures.length ? 1 : 0;
})().catch(error => { console.error(error); process.exit(1); });
