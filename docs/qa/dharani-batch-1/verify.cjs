// Local-only integration/browser verification; uses disposable DH1 fixtures, never customer stock.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const base = process.env.DHARANI_QA_BASE || 'http://127.0.0.1:18085';
assert(/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(base), 'Loopback runtime required');
for (const key of ['USER', 'PASSWORD', 'ORG', 'OUT']) assert(process.env['DHARANI_QA_' + key], key + ' required');
assert.equal(process.env.DHARANI_QA_ORG, 'POS_QA_A', 'Dedicated synthetic organization required');
const out = process.env.DHARANI_QA_OUT;
fs.mkdirSync(out, { recursive: true });
const manifestPath = path.join(out, 'manifest.json');
const state = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath)) : {};
function save() {
    fs.writeFileSync(manifestPath, JSON.stringify(state, null, 2));
    fs.writeFileSync(path.join(out, 'fixture.properties'), Object.entries(state).filter(([, v]) => typeof v === 'string').map(([k, v]) => k + '=' + v).join('\n'));
}
const pass = text => console.log('PASS ' + text);
(async () => {
    const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge' });
    let page;
    try {
        page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
        page.setDefaultTimeout(90000);
        await page.goto(base + '/Login', { waitUntil: 'domcontentloaded' });
        for (const [name, key] of [['organizationId', 'ORG'], ['username', 'USER'], ['password', 'PASSWORD']])
            await page.locator('#login_form [name=' + name + ']').fill(process.env['DHARANI_QA_' + key]);
        await page.locator('#login_form button[type=submit]').click();
        await page.waitForURL(u => !u.pathname.includes('Login'), { waitUntil: 'domcontentloaded' });
        pass('Signed into local synthetic organization');
        let sessionToken;
        async function open(route) {
            await page.goto(base + route, { waitUntil: 'domcontentloaded' });
            const screen = route.includes('/EditStockTransfer') ? '#stockTransferDetail' :
                route.includes('/FindProduct') ? '#productCatalog' : route.includes('/SerialNumbers') ? '#serialTracking' : null;
            if (screen) await page.locator(screen).waitFor();
            const tokenField = page.locator('input[name=moquiSessionToken]').first();
            if (await tokenField.count()) sessionToken = await tokenField.getAttribute('value');
            assert(!/Template Error|Error rendering screen|Exception running actions/.test(await page.locator('body').innerText()), 'Screen rendered: ' + route);
            console.log('Opened ' + route);
        }
        async function post(route, data) {
            const token = sessionToken || await page.locator('input[name=moquiSessionToken]').first().getAttribute('value');
            assert(token, 'Session token present');
            sessionToken = token;
            const form = new URLSearchParams({ ...data, moquiSessionToken: token });
            for (const [key, value] of Object.entries(data)) if (Array.isArray(value)) {
                form.delete(key); for (const item of value) form.append(key, item);
            }
            const response = await page.request.post(base + route, { data: form.toString(), headers: {
                'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest'
            }, maxRedirects: 0 });
            const type = response.headers()['content-type'] || '';
            const json = type.includes('application/json') ? await response.json() : {};
            const errors = [].concat(json.errors || [], json.validationErrors || []).map(e => typeof e === 'string' ? e : e.message).filter(Boolean);
            assert(!errors.some(e => /Exception|Cannot get property|No such property/.test(e)), 'No server exception');
            return { errors, location: json.screenUrl || response.headers().location, status: response.status() };
        }
        if (process.argv[2] === 'create') {
            assert(!state.product, 'Use a fresh output directory for creation');
            for (const [key, shell, serial, batch] of [['product', 'apps', 'Y', 'N'], ['plain', 'qapps', 'N', 'N'], ['batch', 'qapps', 'N', 'Y']]) {
                await open('/' + shell + '/zenith/Inventory/FindProduct');
                await page.getByRole('button', { name: /New Product/ }).click();
                const form = page.locator('#CreateProductForm');
                await form.locator('summary').filter({ hasText: 'More details' }).click();
                const choice = form.locator('[name=enableSerialTracking]');
                assert.equal(await choice.isChecked(), false, 'Serial tracking defaults to No');
                await choice.setChecked(serial === 'Y');
                await form.locator('[name=enableBatchTracking]').setChecked(batch === 'Y');
                await form.locator('[name=productName]').fill('Dharani QA ' + key);
                await form.locator('[name=pseudoId]').fill('DH1-' + key.toUpperCase());
                await form.locator('[name=uqcEnumId]').selectOption('NOS');
                await form.locator('[name=mrpAmount]').fill('100');
                await form.locator('[data-pe-tax-picker] summary').click();
                await form.locator('[name=gstSlabId][value=GST_18]').check();
                if (key === 'product') {
                    await choice.scrollIntoViewIfNeeded();
                    await page.screenshot({ path: path.join(out, 'serial-tracking-create.png') });
                }
                await form.locator('button[type=submit]').click();
                await Promise.race([
                    page.waitForURL(u => u.pathname.endsWith('/EditProduct') && u.searchParams.has('productId'), { waitUntil: 'domcontentloaded' }),
                    form.locator('[data-pe-status][data-error=true]').waitFor().then(async () => { throw Error(await form.locator('[data-pe-status]').innerText()); })
                ]);
                state[key] = new URL(page.url()).searchParams.get('productId'); save();
                assert.equal(await page.locator('#productEditor [name=enableSerialTracking]').inputValue(), serial, 'Saved serial setting reloaded');
                pass(shell + ' product creation saves serial=' + serial + ', batch=' + batch);
            }
            await open('/apps/zenith/Inventory/FindProduct');
            const bad = await post('/apps/zenith/Inventory/FindProduct/createProduct', { productName: 'Dharani QA invalid serial option', uqcEnumId: 'NOS', enableSerialTracking: 'invalid' });
            assert(bad.errors.some(e => /serial tracking/.test(e)), 'Invalid serial option rejected');
            pass('Invalid serial setting rejected before product creation');
            await open('/apps/zenith/Inventory/SerialNumbers');
            for (const number of ['DH1-QA-S001', 'DH1-QA-S002', 'DH1-QA-S003']) {
                const result = await post('/apps/zenith/Inventory/SerialNumbers/registerSerial', { productId: state.product, facilityId: 'DH1_FROM', newSerialNumber: number });
                assert.deepEqual(result.errors, []); pass('Registered ' + number);
            }
            await open('/apps/zenith/Inventory/SerialNumbers?serialNumber=DH1-QA&serialNumber_op=begins');
            const csv = await page.request.get(base + '/apps/zenith/Inventory/SerialNumbers/exportCsv?serialNumber=DH1-QA&serialNumber_op=begins');
            assert.equal((await csv.text()).split('\n').filter(l => /DH1-QA-S00[123]/.test(l)).length, 3);
            pass('All three registered serial identities are searchable');
            save();
        } else if (process.argv[2] === 'transfer') {
            assert(state.product, 'Run create phase and link local stock first');
            // Registration page supplies the normal session token for HTTP transition checks.
            await open('/apps/zenith/Inventory/SerialNumbers');
            // Read actual serial IDs from the rendered transfer picker after creating the draft.
            async function create(shell, to) {
                const result = await post('/' + shell + '/zenith/Inventory/NewStockTransfer/createTransfer', {
                    fromFacilityId: 'DH1_FROM', toFacilityId: to, ewayBillChoice: 'N', remarks: 'DH1 synthetic report verification'
                });
                assert.deepEqual(result.errors, []); assert(result.location, 'Transfer redirect returned');
                const id = new URL(result.location, base).searchParams.get('stockTransferId'); assert(id);
                return id;
            }
            state.transfer = await create('apps', 'DH1_TO'); save();
            await open('/apps/zenith/Inventory/EditStockTransfer?stockTransferId=' + state.transfer);
            const options = await page.locator('#AddItemForm [name=serialNumbers] option').evaluateAll(nodes => nodes.map(n => ({ id: n.value, text: n.textContent })));
            const serial = n => { const row = options.find(o => o.text.includes(n)); assert(row, 'Serial picker contains ' + n); return row.id; };
            state.sn1 = serial('DH1-QA-S001'); state.sn2 = serial('DH1-QA-S002'); state.sn3 = serial('DH1-QA-S003'); save();
            const tx = '/apps/zenith/Inventory/EditStockTransfer/';
            const add = (ids, shell = 'apps', extra = {}) => post('/' + shell + '/zenith/Inventory/EditStockTransfer/addItem', { stockTransferId: state.transfer, productId: state.product, quantity: '999', unitAmount: '100', serialNumbers: ids, ...extra });
            let result = await add([state.sn1, state.sn2]);
            assert.deepEqual(result.errors, []);
            await open('/apps/zenith/Inventory/EditStockTransfer?stockTransferId=' + state.transfer);
            let table = await page.locator('#ItemList_table').innerText();
            assert(table.includes('DH1-QA-S001') && table.includes('DH1-QA-S002') && !table.includes('999'));
            const before = table;
            pass('Two distinct serial picks derive quantity two instead of supplied 999');
            for (const [name, ids] of [['duplicate selection', [state.sn3, state.sn3]], ['already selected serial', [state.sn1]], ['another product', ['DH1_OTHER_SN']], ['another warehouse', ['DH1_FOREIGN_SN']], ['missing identity', ['DH1_MISSING']]]) {
                for (const shell of ['apps', 'qapps']) {
                    result = await add(ids, shell);
                    assert(result.errors.some(e => /serial/i.test(e)), name + ' rejected');
                    await open('/apps/zenith/Inventory/EditStockTransfer?stockTransferId=' + state.transfer);
                    assert.equal(await page.locator('#ItemList_table').innerText(), before, name + ' leaves draft unchanged');
                }
                pass(name + ' rejected in both shells without altering saved lines');
            }
            result = await add([], 'apps', { quantity: '1.5' });
            assert(result.errors.some(e => /whole numbers/.test(e))); pass('Fractional serialized quantity rejected');
            await page.screenshot({ path: path.join(out, 'serial-transfer-draft.png'), fullPage: true });
            result = await post(tx + 'shipTransfer', { stockTransferId: state.transfer, ewayBillNumber: '123456789012', vehicleNumber: 'QA01AA0001', transporterGstin: '33AAAAA0000A1ZP' });
            assert.deepEqual(result.errors, []);
            await open('/apps/zenith/Inventory/EditStockTransfer?stockTransferId=' + state.transfer);
            await open('/apps/zenith/Inventory/StockTransfers?quickSearch=' + state.transfer);
            const invoice = (await page.locator('body').innerText()).match(/IGST Invoice:\s*([A-Za-z0-9_-]+)/);
            assert(invoice, 'Interstate invoice linked after shipping');
            state.invoice = invoice[1]; save();
            await open('/apps/zenith/Inventory/EditStockTransfer?stockTransferId=' + state.transfer);
            for (const shell of ['apps', 'qapps']) {
                result = await post('/' + shell + '/zenith/Inventory/EditStockTransfer/shipTransfer', { stockTransferId: state.transfer });
                assert(result.errors.some(e => /current status/.test(e)), 'Repeated shipping rejected');
            }
            pass('Shipping retries rejected; linked invoice retained');
            result = await post(tx + 'receiveTransfer', { stockTransferId: state.transfer }); assert.deepEqual(result.errors, []);
            result = await post('/qapps/zenith/Inventory/EditStockTransfer/receiveTransfer', { stockTransferId: state.transfer });
            assert(result.errors.some(e => /current status/.test(e)), 'Repeated receipt rejected');
            pass('Receipt succeeds once; retry rejected');
            await open('/qapps/zenith/Inventory/EditStockTransfer?stockTransferId=' + state.transfer);
            await page.screenshot({ path: path.join(out, 'interstate-transfer-received.png'), fullPage: true });
            state.preview = await create('qapps', 'DH1_SAME'); save();
            result = await post('/qapps/zenith/Inventory/EditStockTransfer/addItem', { stockTransferId: state.preview, productId: state.product, serialNumbers: [state.sn3], unitAmount: '100' });
            assert.deepEqual(result.errors, []); pass('Same-state review draft accepts remaining source identity');
            await open('/qapps/zenith/Inventory/EditStockTransfer?stockTransferId=' + state.preview);
            await page.screenshot({ path: path.join(out, 'serial-transfer-review.png'), fullPage: true });
            for (const width of [960, 390]) {
                await page.setViewportSize({ width, height: 950 });
                await open('/qapps/zenith/Inventory/FindProduct');
                await page.getByRole('button', { name: /New Product/ }).click();
                const form = page.locator('#CreateProductForm');
                await form.locator('summary').filter({ hasText: 'More details' }).click();
                await form.locator('[name=enableSerialTracking]').scrollIntoViewIfNeeded();
                const bounds = await form.locator('[name=enableSerialTracking]').boundingBox();
                assert(bounds && bounds.x >= 0 && bounds.x + bounds.width <= width, 'Serial option fits viewport');
                await page.screenshot({ path: path.join(out, 'serial-create-' + width + '.png') });
            }
            save(); pass('Responsive product form checked at 960px and 390px');
        } else if (process.argv[2] === 'review') {
            for (const shell of ['apps', 'qapps']) {
                for (const width of [1440, 390]) {
                    await page.setViewportSize({ width, height: 950 });
                    await open('/' + shell + '/zenith/Inventory/FindProduct');
                    await page.getByRole('button', { name: /New Product/ }).click();
                    const form = page.locator('#CreateProductForm');
                    await form.locator('summary').filter({ hasText: 'More details' }).click();
                    const choice = form.locator('[name=enableSerialTracking]');
                    await choice.setChecked(true);
                    await choice.scrollIntoViewIfNeeded();
                    const bounds = await choice.boundingBox();
                    assert(bounds.x >= 0 && bounds.x + bounds.width <= width && bounds.y >= 0 && bounds.y + bounds.height <= 950);
                    await page.screenshot({ path: path.join(out, 'review-' + shell + '-' + width + '.png') });
                }
            }
            await page.setViewportSize({ width: 1440, height: 1000 });
            await open('/qapps/zenith/Inventory/EditStockTransfer?stockTransferId=' + state.transfer);
            await page.screenshot({ path: path.join(out, 'interstate-transfer-received.png'), fullPage: true });
            await open('/apps/zenith/Inventory/StockTransfers?quickSearch=' + state.transfer);
            assert((await page.locator('body').innerText()).includes('IGST Invoice: ' + state.invoice));
            await page.screenshot({ path: path.join(out, 'interstate-invoice-link.png'), fullPage: true });
            pass('Read-only final preview: desktop/mobile forms, received serial transfer and linked invoice');
        } else throw Error('Specify create, transfer or review');
    } catch (error) {
        if (page) await page.screenshot({ path: path.join(out, 'failure.png'), fullPage: true }).catch(() => {});
        throw error;
    } finally { await browser.close(); }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
