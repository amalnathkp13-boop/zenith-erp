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
