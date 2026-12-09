// Disposable native-runtime regression for the warehouse/dispatch reports.
// Install InventoryReportsQa.xml only in a test runtime; never on production.
const {chromium, request} = require('playwright');
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const base = process.env.POS_QA_BASE || 'http://127.0.0.1:18089';
assert.match(base, /^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/);
const root = process.env.POS_QA_NATIVE_ROOT;
const java = process.env.POS_QA_JAVA;
assert(root && java, 'Set POS_QA_NATIVE_ROOT and POS_QA_JAVA');
const out = process.env.POS_QA_OUT || path.join(root, 'inventory-report-audit');
fs.mkdirSync(out, {recursive: true});
const classes = path.join(out, 'db-probe');
fs.mkdirSync(classes, {recursive: true});
cp.execFileSync(path.join(path.dirname(java), 'javac.exe'), ['-d', classes,
    path.join(__dirname, '../pos-runtime/PosDbProbe.java')], {windowsHide: true});
const quote = value => "'" + String(value).replaceAll("'", "''") + "'";
function query(sql) {
    assert.match(sql, /^SELECT /i);
    return JSON.parse(cp.execFileSync(java, ['-cp',
        path.join(root, 'WEB-INF/lib/h2-2.4.240.jar') + path.delimiter + classes,
        'PosDbProbe'], {input: sql, encoding: 'utf8', windowsHide: true,
        env: {...process.env, POS_QA_DB_URL: process.env.POS_QA_DB_URL || 'jdbc:h2:tcp://127.0.0.1:19108/mem:pos-qa;IFEXISTS=TRUE'}}));
}
const state = id => query(`SELECT status_id FROM stock_transfer WHERE stock_transfer_id=${quote(id)}`)[0].status_id;
const balance = (product, facility = 'POS_QA_A_FAC', column = 'quantity_on_hand_total') =>
    Number(query(`SELECT coalesce(sum(${column}),0) AS n FROM asset WHERE product_id=${quote(product)} AND facility_id=${quote(facility)}`)[0].n);
const checks = [];
function check(name, passed, evidence = {}) {
    checks.push({name, passed, evidence});
    console.log((passed ? 'PASS ' : 'FAIL ') + name + ' ' + JSON.stringify(evidence));
    assert(passed, name);
}
async function login(user = 'pos.qa') {
    const context = await request.newContext();
    const response = await context.get(base + '/apps/zenith/Inventory/StockTransfers', {
        headers: {Authorization: 'Basic ' + Buffer.from(user + ':moqui').toString('base64')}
    });
    const token = (await response.text()).match(/name="moquiSessionToken" value="([^"]+)"/)?.[1];
    assert(token, 'Synthetic writer session token');
    return {context, token, post: (page, transition, params = {}, surface = 'apps') =>
        context.post(`${base}/${surface}/zenith/Inventory/${page}/${transition}`, {
            form: {moquiSessionToken: token, ...params}, maxRedirects: 0
        })};
}
function contrast(foreground, background) {
    const luminance = value => value.match(/[\d.]+/g).slice(0, 3).map(Number)
        .map(x => {x /= 255; return x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4;})
        .reduce((sum, x, i) => sum + x * [.2126, .7152, .0722][i], 0);
    const a = luminance(foreground), b = luminance(background);
    return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
}

(async () => {
    let browser, writer, second, foreign, complete = false;
    try {
        const bootstrap = await request.newContext();
        try {
            await bootstrap.get(base + '/apps/zenith/Inventory/StockTransfers', {
                headers: {Authorization: 'Basic ' + Buffer.from('john.doe:moqui').toString('base64')}
            });
            const initialized = await bootstrap.get(base + '/apps/zenith/pos/PosQaAcceptance/initialize');
            assert([200, 409].includes(initialized.status()), 'Disposable POS fixture initialization');
        } finally { await bootstrap.dispose(); }
        writer = await login(); second = await login(); foreign = await login('pos.b.qa');
        const seeded = await writer.context.post(base + '/apps/zenith/pos/InventoryReportsQa/seed', {
            form: {moquiSessionToken: writer.token}
        });
        check('fresh disposable inventory fixture', seeded.status() === 200);
        async function create(productId, quantity, extra = {}) {
            const remarks = 'INV_REPORT_' + Date.now() + '_' + Math.random();
            await writer.post('NewStockTransfer', 'createTransfer', {fromFacilityId: 'POS_QA_A_FAC',
                toFacilityId: 'INV_REPORT_DEST', ewayBillChoice: 'N', remarks});
            const id = query(`SELECT stock_transfer_id FROM stock_transfer WHERE remarks=${quote(remarks)}`)[0].stock_transfer_id;
            await writer.post('EditStockTransfer', 'addItem', {stockTransferId: id, productId, quantity: String(quantity), ...extra});
            assert.equal(query(`SELECT count(*) AS n FROM stock_transfer_item WHERE stock_transfer_id=${quote(id)}`)[0].n, '1');
            return id;
        }
        const ship = (client, id, surface = 'apps') => client.post('EditStockTransfer', 'shipTransfer', {stockTransferId: id}, surface);
        const receive = (client, id, surface = 'apps') => client.post('EditStockTransfer', 'receiveTransfer', {stockTransferId: id}, surface);
        const plain = await create('INV_REPORT_PLAIN', 10);
        await ship(writer, plain);
        check('blank serial selection allows plain-product dispatch', state(plain) === 'StxInTransit' &&
            balance('INV_REPORT_PLAIN') === 90 && balance('INV_REPORT_PLAIN', 'POS_QA_A_FAC', 'available_to_promise_total') === 70);
        await ship(writer, plain, 'qapps');
        check('dispatch replay is inert', balance('INV_REPORT_PLAIN') === 90);
        for (let i = 0; i < 5; i++) {
            const before = balance('INV_REPORT_PLAIN'), id = await create('INV_REPORT_PLAIN', 1);
            await Promise.all([ship(writer, id), ship(second, id, 'qapps')]);
            const movements = query(`SELECT quantity_on_hand_diff FROM asset_detail WHERE description=${quote('Transfer out ' + id)}`);
            check('concurrent dispatch deducts once ' + (i + 1), balance('INV_REPORT_PLAIN') === before - 1 &&
                movements.length === 1 && Number(movements[0].quantity_on_hand_diff) === -1,
                {before, after: balance('INV_REPORT_PLAIN'), movements: movements.length});
        }
        await Promise.all([receive(writer, plain), receive(second, plain, 'qapps')]);
        check('concurrent receipt credits once', state(plain) === 'StxReceived' && balance('INV_REPORT_PLAIN', 'INV_REPORT_DEST') === 10);
        await receive(writer, plain);
        check('receipt replay is inert', balance('INV_REPORT_PLAIN', 'INV_REPORT_DEST') === 10);
        const serial = await create('INV_REPORT_SERIAL', 2);
        await ship(writer, serial);
        check('blank selection automatically picks valid serials', state(serial) === 'StxInTransit' &&
            balance('INV_REPORT_SERIAL') === 1 && query(`SELECT serial_number_id FROM stock_transfer_item_serial WHERE stock_transfer_id=${quote(serial)}`).length === 2);
        await receive(writer, serial);
        check('received serial identities move with the goods', query("SELECT serial_number_id FROM product_serial_number WHERE product_id='INV_REPORT_SERIAL' AND facility_id='INV_REPORT_DEST'").length === 2);
        const missing = await create('INV_REPORT_MISSING', 1);
        await ship(writer, missing);
        const missingPage = await writer.context.get(`${base}/apps/zenith/Inventory/EditStockTransfer?stockTransferId=${missing}`);
        check('missing serial records block safely with an accurate explanation', state(missing) === 'StxDraft' &&
            balance('INV_REPORT_MISSING') === 10 && (await missingPage.text()).includes('Receive or reconcile the serial records before dispatching.'));
        const receivedBatches = [];
        for (const kind of ['BATCH', 'PINNED']) {
            const productId = 'INV_REPORT_' + kind;
            const label = kind === 'PINNED' ? 'pinned lot with tracking flag off' : 'batch-tracked product';
            const wrongBatch = await create(productId, 1, {batchNumber: 'A', serialNumbers: productId + '_SN1'});
            await ship(writer, wrongBatch);
            check(label + ': explicit serial from another batch is rejected without movement',
                state(wrongBatch) === 'StxDraft' && balance(productId) === 3);
            const batch = await create(productId, 2, {batchNumber: 'A'});
            await ship(writer, batch);
            const picks = query(`SELECT serial_number_id FROM stock_transfer_item_serial WHERE stock_transfer_id=${quote(batch)} ORDER BY serial_number_id`);
            check(label + ': automatic selection picks the allocated lot serials',
                state(batch) === 'StxInTransit' && balance(productId) === 1 &&
                picks.map(pick => pick.serial_number_id).join(',') === productId + '_SN2,' + productId + '_SN3');
            await receive(writer, batch);
            check(label + ': receipt preserves both serials and lot identity', state(batch) === 'StxReceived' &&
                query(`SELECT serial_number_id FROM product_serial_number WHERE product_id=${quote(productId)}
                    AND facility_id='INV_REPORT_DEST' AND batch_number='A'`).length === 2);
            receivedBatches.push(batch);
        }
        const [batch] = receivedBatches;
        const preview = await create('INV_REPORT_PLAIN', 1), before = balance('INV_REPORT_PLAIN');
        await ship(foreign, preview);
        check('foreign organization cannot dispatch', state(preview) === 'StxDraft' && balance('INV_REPORT_PLAIN') === before);
        fs.writeFileSync(path.join(out, 'preview.json'), JSON.stringify({plain, batch, preview, missing}, null, 2));

        browser = await chromium.launch({headless: true,
            ...(process.env.POS_QA_CHROME ? {executablePath: process.env.POS_QA_CHROME} : {})});
        const context = await browser.newContext({viewport: {width: 1366, height: 900}, serviceWorkers: 'block'});
        await context.addCookies((await writer.context.storageState()).cookies);
        const page = await context.newPage();
        for (const surface of ['apps', 'qapps']) {
            await page.goto(`${base}/${surface}/zenith/Inventory/EditStockTransfer?stockTransferId=${preview}`, {waitUntil: 'networkidle'});
            const button = page.locator('.st-dispatch-button');
            await button.waitFor();
            const style = await button.evaluate(e => ({fg: getComputedStyle(e).color, bg: getComputedStyle(e).backgroundColor,
                text: e.textContent.trim(), labels: [...e.querySelectorAll('span')].map(s => getComputedStyle(s).color)}));
            check(surface + ' readable dispatch label', style.text.includes('Ship out') && contrast(style.fg, style.bg) >= 4.5 &&
                style.labels.every(color => contrast(color, style.bg) >= 4.5), style);
            await button.scrollIntoViewIfNeeded();
            await page.screenshot({path: path.join(out, surface + '-dispatch.jpg')});
            await page.goto(`${base}/${surface}/zenith/Inventory/StockLevels`, {waitUntil: 'networkidle'});
            const warehouse = page.locator('.sl-warehouse select');
            await warehouse.waitFor();
            for (const dark of [false, true]) {
                await page.evaluate(d => {document.body.classList.toggle('body--dark', d); document.body.classList.toggle('z-dark', d);}, dark);
                const colors = await warehouse.evaluate(e => ({scheme: getComputedStyle(e).colorScheme,
                    options: [...e.options].map(o => ({fg: getComputedStyle(o).color, bg: getComputedStyle(o).backgroundColor}))}));
                check(surface + ' warehouse contrast ' + (dark ? 'dark' : 'light'), colors.scheme === (dark ? 'dark' : 'light') &&
                    colors.options.every(o => o.bg !== 'rgba(0, 0, 0, 0)' && contrast(o.fg, o.bg) >= 4.5), colors);
                await page.screenshot({path: path.join(out, surface + '-warehouse-' + (dark ? 'dark' : 'light') + '.jpg')});
            }
            await page.evaluate(() => document.body.classList.remove('body--dark', 'z-dark'));
            await warehouse.selectOption('INV_REPORT_DEST');
            await page.waitForURL(/facilityId=INV_REPORT_DEST/);
            await page.waitForLoadState('networkidle');
            check(surface + ' warehouse filters actual destination stock', (await warehouse.inputValue()) === 'INV_REPORT_DEST');
            await page.setViewportSize({width: 390, height: 844});
            check(surface + ' narrow warehouse control remains inside viewport', await warehouse.evaluate(e => e.getBoundingClientRect().right <= innerWidth));
            await page.setViewportSize({width: 1366, height: 900});
        }
        complete = true;
        console.log('TOTAL ' + checks.length + ' checks passed');
    } finally {
        fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify({passed: complete && checks.every(c => c.passed), checks}, null, 2));
        await browser?.close();
        for (const client of [writer, second, foreign]) await client?.context.dispose();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
