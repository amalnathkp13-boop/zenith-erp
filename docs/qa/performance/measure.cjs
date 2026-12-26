const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const base = process.env.PERF_QA_BASE || 'http://localhost:18084';
const endpoint = new URL(base);
if (process.env.PERF_QA_DISPOSABLE !== '1' || endpoint.protocol !== 'http:' ||
    !['localhost', '127.0.0.1'].includes(endpoint.hostname) || !['18084', '8080'].includes(endpoint.port)) {
  throw new Error('Use the disposable performance runtime on loopback port 18084 or 8080');
}
const output = process.env.PERF_QA_OUTPUT || '/tmp/ideaerp-performance';
const label = process.env.PERF_QA_LABEL || 'baseline';
fs.mkdirSync(output, { recursive: true });
function sql(statement) {
  return execFileSync('docker', ['exec', 'ideaerp-performance-qa-db-1', 'psql', '-U', 'moqui', '-d', 'moqui', '-Atc', statement], { encoding: 'utf8' }).trim();
}
function queryCount() {
  return Number(sql("select coalesce(sum(calls),0) from pg_stat_statements where query ilike 'select%' and query not ilike '%pg_stat_statements%' and query not ilike 'select 1%'"));
}
(async () => {
  for (let attempt = 0; attempt < 60; attempt++) {
    try { if ((await fetch(base + '/Login')).ok) break; } catch (_) {}
    if (attempt === 59) throw new Error('Disposable runtime did not become ready');
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const report = { label, pages: [], exports: [] };
  try {
    const auth = await browser.newContext({ serviceWorkers: 'block' });
    const login = await auth.newPage();
    await login.goto(base + '/Login', { waitUntil: 'networkidle', timeout: 60000 });
    await login.locator('#login_form_organizationId').fill('CITEST_A');
    await login.locator('#login_form_username').fill('john.doe');
    await login.locator('#auth_password').fill('moqui');
    await Promise.all([login.waitForURL(/\/apps\/|\/qapps\//, { timeout: 60000 }), login.locator('#login_form button[type=submit]').click()]);
    await login.waitForLoadState('networkidle');
    const helper = await auth.request.get(base + '/apps/zenith/pos/PerformanceQa');
    const token = (await helper.text()).match(/name="moquiSessionToken"[^>]*value="([^"]+)"/)?.[1];
    assert(token, 'CSRF token must be available');
    const storageState = await auth.storageState();
    await login.close();
    for (const route of ['/apps/zenith/Dashboard', '/qapps/zenith/Dashboard']) {
      for (let sample = 0; sample < 3; sample++) {
        const context = await browser.newContext({ storageState, serviceWorkers: 'block', viewport: { width: 1440, height: 1000 } });
        const page = await context.newPage();
        const cdp = await context.newCDPSession(page);
        await cdp.send('Network.enable');
        await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
        await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 40, downloadThroughput: 1250000, uploadThroughput: 1250000 });
        const assets = [];
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        page.on('response', response => {
          if (/\/zenithstatic\/(css|js|assets)\//.test(response.url())) assets.push({ url: new URL(response.url()).pathname, status: response.status() });
        });
        const started = performance.now();
        await page.goto(base + route, { waitUntil: 'networkidle', timeout: 90000 });
        await page.locator('#z-sidebar, #zq-sidebar').waitFor({ state: 'visible' });
        await page.evaluate(() => document.fonts.ready);
        const milliseconds = performance.now() - started;
        const metrics = await page.evaluate(() => ({
          assets: performance.getEntriesByType('resource').filter(r => /\/zenithstatic\/(css|js|assets)\//.test(r.name)).map(r => ({ bytes: r.decodedBodySize, transfer: r.transferSize })),
          overflow: document.documentElement.scrollWidth > innerWidth,
          text: document.body.innerText.includes('Error rendering')
        }));
        assert(!metrics.overflow && !metrics.text);
        assert.deepEqual(errors, []);
        assert(assets.every(asset => asset.status === 200), 'All application assets must load');
        report.pages.push({ route, sample, milliseconds, requests: assets.length, bytes: metrics.assets.reduce((sum, entry) => sum + entry.bytes, 0), errors });
        console.log(label, route, sample, Math.round(milliseconds), assets.length);
        if (sample === 2) await page.screenshot({ path: path.join(output, label + '-' + (route.startsWith('/qapps') ? 'qapps' : 'apps') + '.png'), fullPage: true });
        await context.close();
      }
    }
    for (const [name, route, data] of [
      ['workspace', '/apps/zenith/pos/Terminal/exportPosCatalog', { terminalId: 'CITEST_A_TERM' }],
      ['legacy', '/apps/zenith/pos/PerformanceQa/legacyCatalog', { moquiSessionToken: token }]
    ]) {
      for (let sample = 0; sample < 3; sample++) {
        sql('select pg_stat_statements_reset()');
        const started = performance.now();
        const response = await auth.request.post(base + route, { data, timeout: 120000 });
        const payload = await response.json();
        assert(response.ok(), 'Catalog request must succeed');
        assert(Array.isArray(payload.customers), JSON.stringify(payload).slice(0, 300));
        const customers = payload.customers.slice().sort((a, b) => a.partyId.localeCompare(b.partyId));
        assert.equal(customers.filter(c => /^PERF_QA_\d+$/.test(c.partyId)).length, 100);
        assert(customers.every(c => !/^PERF_QA_10[0-4]$/.test(c.partyId)));
        const result = { name, sample, milliseconds: performance.now() - started, queries: queryCount(), count: customers.length };
        report.exports.push(result);
        fs.writeFileSync(path.join(output, label + '-' + name + '-customers.json'), JSON.stringify(customers, null, 2));
        console.log(label, name, sample, Math.round(result.milliseconds), result.queries);
      }
    }
    await auth.close();
    fs.writeFileSync(path.join(output, label + '.json'), JSON.stringify(report, null, 2));
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
