// Disposable fixture only. Verify document loading and Quasar navigation without inline bootstrap handlers.
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const base = process.env.DAILY_QA_BASE || 'http://127.0.0.1:18185';
const day = process.env.DAILY_QA_DATE || '2026-12-10';
assert(process.env.DAILY_QA_DISPOSABLE === 'true' && /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(base), 'Disposable loopback required');

(async () => {
  const browser = await chromium.launch({headless:true, ...(process.env.DAILY_QA_CHROME ? {executablePath:process.env.DAILY_QA_CHROME} : {})});
  try {
    const context = await browser.newContext({serviceWorkers:'block',viewport:{width:1366,height:768}});
    await context.route('**/qz-tray@*/qz-tray.js', route => route.fulfill({contentType:'text/javascript',body:''}));
    const login = await context.request.get(base + '/apps/zenith/pos/Dashboard', {headers:{Authorization:'Basic ' + Buffer.from('pos.qa:moqui').toString('base64')}});
    assert.equal(login.status(), 200);
    const report = await (await context.request.get(base + '/apps/zenith/pos/DailySummary/reportData?filterDate=' + day)).json();
    assert.equal(report.success, true);
    const page = await context.newPage(), errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/pos/DailySummary?*', async route => {
      const response = await route.fetch();
      // Renderers can remove event attributes; the registered external script must still bind.
      await route.fulfill({response,body:(await response.text()).replace(/\sonload="[^"]*"/g, '')});
    });
    async function verify(shell) {
      await page.locator('#posDailySummary[data-bound="true"]').waitFor();
      if (await page.locator('#date').inputValue() !== day) await page.locator('#date').fill(day);
      await page.locator('#segments [data-filter=Sale]').click();
      const rows = page.locator('#rows button[data-record]');
      await rows.first().waitFor();
      assert(await rows.count() > 0, 'Seeded sales must be interactive on ' + shell);
      await rows.first().click();
      const href = await page.locator('#modal a').filter({hasText:'Open bill'}).getAttribute('href');
      const target = new URL(href, base);
      assert.equal(target.pathname, '/' + shell + '/zenith/pos/EditTransaction');
      assert(target.searchParams.get('transactionId'));
      await page.locator('#close2').click();
      assert.deepEqual(errors, []);
    }
    for (const shell of ['apps','qapps']) {
      await page.goto(base + '/' + shell + '/zenith/pos/DailySummary?filterDate=' + day, {waitUntil:'networkidle'});
      await verify(shell);
      console.log('PASS ' + shell + ' external initialization and saved-bill drill-down without inline handlers');
    }
    await page.goto(base + '/qapps/zenith/pos/Dashboard', {waitUntil:'networkidle'});
    const origin = await page.evaluate(() => performance.timeOrigin);
    await page.locator('#zq-subnav a[data-match="/pos/DailySummary"]').click();
    await verify('qapps');
    assert.equal(await page.evaluate(() => performance.timeOrigin), origin, 'Quasar navigation must not reload the document');
    console.log('PASS Quasar report insertion initializes once without a document reload');
  } finally { await browser.close(); }
})().catch(error => {console.error(error);process.exitCode = 1;});
