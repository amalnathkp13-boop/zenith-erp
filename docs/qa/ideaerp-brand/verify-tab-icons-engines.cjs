const { chromium, firefox, webkit } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const base = (process.argv[2] || 'http://localhost:18086').replace(/\/$/, '');
const endpoint = new URL(base);
if (process.env.IDEAERP_QA_DISPOSABLE !== '1' || endpoint.protocol !== 'http:' ||
    !['localhost', '127.0.0.1'].includes(endpoint.hostname) || !['8080', '18086'].includes(endpoint.port)) {
  throw new Error('Use only a disposable loopback runtime on port 8080 or 18086');
}
const output = process.env.IDEAERP_QA_OUTPUT || '/tmp/ideaerp-tab-icons-qa';
fs.mkdirSync(output, { recursive: true });
(async () => {
  const engines = {
    chrome: [chromium, { channel: 'chrome' }],
    firefox: [firefox, {}],
    webkit: [webkit, {}],
    edge: [chromium, { channel: 'msedge' }]
  };
  const allChecks = [];
  for (const name of (process.env.IDEAERP_QA_ENGINES || 'chrome,firefox,webkit').split(',')) {
    assert(engines[name], 'Unknown browser engine');
    const [engine, options] = engines[name];
    const browser = await engine.launch({ headless: true, timeout: 30000, ...options });
    try {
      const context = await browser.newContext({ serviceWorkers: 'block' });
      const page = await context.newPage();
      const checks = [];
      async function check(route) {
        console.log('CHECK', name, route);
        await page.goto(base + route, { waitUntil: 'networkidle', timeout: 60000 });
        const head = await page.evaluate(() => ({
          icons: [...document.head.querySelectorAll('link[rel="icon"]')].map(element => element.getAttribute('href')),
          mask: document.head.querySelector('link[rel="mask-icon"]')?.getAttribute('href')
        }));
        assert.deepEqual(head.icons, ['/favicon.ico?v=3', '/zenithstatic/img/ideaerp-favicon-32-v3.png']);
        assert.equal(head.mask, '/zenithstatic/img/ideaerp-pinned-tab-v3.svg');
        const width = await page.evaluate(() => new Promise((resolve, reject) => {
          const image = new Image();
          const timer = setTimeout(() => reject(new Error('ICO decode timed out')), 10000);
          image.onload = () => { clearTimeout(timer); resolve(image.naturalWidth); };
          image.onerror = () => { clearTimeout(timer); reject(new Error('ICO decode failed')); };
          image.src = '/favicon.ico?v=3';
        }));
        assert([16, 32, 48].includes(width));
        checks.push({ engine: name, route, icoDecoded: true, width, icons: head.icons });
        console.log('PASS', name, route, 'ICO decoded', width);
      }
      for (const route of ['/Login', '/signup', '/get-started']) await check(route);
      await page.goto(base + '/Login', { waitUntil: 'networkidle' });
      await page.locator('#login_form_organizationId').fill(process.env.SMOKE_ORG || 'CITEST_A');
      await page.locator('#login_form_username').fill(process.env.SMOKE_USER || 'john.doe');
      await page.locator('#auth_password').fill(process.env.SMOKE_PASS || 'moqui');
      await Promise.all([
        page.waitForURL(/\/(qapps|apps)\//),
        page.locator('#login_form button[type=submit]').click()
      ]);
      for (const route of ['/apps/zenith/Dashboard', '/qapps/zenith/Dashboard']) await check(route);
      allChecks.push(...checks);
      fs.writeFileSync(path.join(output, name + '-checks.json'), JSON.stringify(checks, null, 2));
    } finally { await browser.close(); }
  }
  fs.writeFileSync(path.join(output, 'engines-checks.json'), JSON.stringify(allChecks, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
