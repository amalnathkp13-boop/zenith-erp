/* Disposable loopback runtime only. Presentation checks never provision a tenant or send mail. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const puppeteer = require('puppeteer');
let base = (process.argv[2] || 'http://localhost:8080').replace(/\/$/, '');
const endpoint = new URL(base);
if (process.env.IDEAERP_QA_DISPOSABLE !== '1' || endpoint.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(endpoint.hostname) || !['8080', '18086'].includes(endpoint.port)) {
  throw new Error('Run only with IDEAERP_QA_DISPOSABLE=1 against the disposable loopback runtime on port 8080 or 18086');
}
const output = process.env.IDEAERP_QA_OUTPUT || '/tmp/ideaerp-brand-qa';
fs.mkdirSync(output, { recursive: true });
const checks = [];
function pass(message) { checks.push(message); console.log('PASS ' + message); }
async function checkSiteIcons(page, pos = false) {
  const head = await page.evaluate(() => ({
    manifests: [...document.head.querySelectorAll('link[rel="manifest"]')].map(e => e.getAttribute('href')),
    bodyManifests: document.body.querySelectorAll('link[rel="manifest"]').length,
    favicons: [...document.head.querySelectorAll('link[rel~="icon"]')].map(e => e.getAttribute('href')),
    touch: [...document.head.querySelectorAll('link[rel="apple-touch-icon"]')].map(e => ({ href: e.getAttribute('href'), sizes: e.getAttribute('sizes') })),
    pinned: [...document.head.querySelectorAll('link[rel="mask-icon"]')].map(e => ({ href: e.getAttribute('href'), color: e.getAttribute('color') })),
    name: document.querySelector('meta[name="apple-mobile-web-app-title"]')?.content
  }));
  const manifestPath = pos ? '/zenithstatic/pos-manifest.json?v=2' : '/zenithstatic/manifest.json?v=2';
  assert.deepEqual(head.manifests, [manifestPath]);
  assert.equal(head.bodyManifests, 0);
  assert.deepEqual(head.favicons, ['/favicon.ico?v=3', '/zenithstatic/img/ideaerp-favicon-32-v3.png']);
  assert.deepEqual(head.pinned, [{ href: '/zenithstatic/img/ideaerp-pinned-tab-v3.svg', color: '#ff850a' }]);
  assert.deepEqual(head.touch, [{ href: '/zenithstatic/img/ideaerp-icon-180-v2.png', sizes: '180x180' }]);
  assert.equal(head.name, 'ideaERP');
  const fallback = await page.evaluate(async () => {
    const response = await fetch('/favicon.ico?v=3', { credentials: 'omit' });
    if (!response.ok || !/^image\/(x-icon|vnd.microsoft.icon)/.test(response.headers.get('content-type'))) throw new Error('Root favicon response is not an ICO');
    const bytes = new DataView(await response.arrayBuffer());
    return { type: bytes.getUint16(2, true), count: bytes.getUint16(4, true),
      sizes: [0, 1, 2].map(index => bytes.getUint8(6 + 16 * index)) };
  });
  assert.deepEqual(fallback, { type: 1, count: 3, sizes: [16, 32, 48] });
  assert(await page.evaluate(async () => {
    const response = await fetch('/zenithstatic/img/ideaerp-pinned-tab-v3.svg', { credentials: 'omit' });
    return response.ok && response.headers.get('content-type')?.includes('image/svg+xml');
  }));
  assert(await page.evaluate(async () => {
    const response = await fetch('/zenithstatic/img/ideaerp-favicon-32-v3.png', { credentials: 'omit' });
    const bitmap = await createImageBitmap(await response.blob());
    return response.ok && bitmap.width === 32 && bitmap.height === 32;
  }));
  const manifest = await page.evaluate(async url => {
    const response = await fetch(url, { credentials: 'omit' });
    if (!response.ok) throw new Error(`Manifest HTTP ${response.status}`);
    return response.json();
  }, manifestPath);
  assert.equal(manifest.start_url, pos ? '/apps/zenith/pos/Terminal' : '/');
  assert.equal(manifest.id, pos ? '/apps/zenith/pos/Terminal' : '/');
  assert.equal(manifest.scope, pos ? '/apps/zenith/pos/' : '/');
  assert.equal(manifest.display, 'standalone');
  for (const size of [192, 512]) {
    assert(manifest.icons.some(icon => icon.sizes === `${size}x${size}` && icon.type === 'image/png' &&
      icon.src === `/zenithstatic/img/ideaerp-icon-${size}-v2.png` && icon.purpose.split(' ').includes('maskable')));
  }
  for (const size of [32, 180, 192, 512]) {
    const dimensions = await page.evaluate(async n => {
      const response = await fetch(`/zenithstatic/img/ideaerp-icon-${n}-v2.png`, { credentials: 'omit' });
      if (!response.ok || !response.headers.get('content-type')?.includes('image/png')) throw new Error('Icon response is not PNG');
      const bitmap = await createImageBitmap(await response.blob());
      return [bitmap.width, bitmap.height];
    }, size);
    assert.deepEqual(dimensions, [size, size]);
  }
}
async function controlsFit(page) {
  return page.$$eval('input:not([type=hidden]),select,button[type=submit]', elements => elements.filter(e => e.getClientRects().length).every(e => {
    const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth;
  }));
}
(async () => {
  const browser = await puppeteer.launch({ headless: true, ...(process.env.PUPPETEER_EXECUTABLE_PATH ? { executablePath: process.env.PUPPETEER_EXECUTABLE_PATH } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(30000);
  try {
    // Moqui can advertise localhost even when the harness entered via 127.0.0.1.
    // Follow that configured loopback origin so form-action 'self' and font CORS remain enforced.
    await page.goto(base + '/Login', { waitUntil: 'networkidle2', timeout: 60000 });
    const formOrigin = await page.$eval('#login_form', form => new URL(form.action).origin);
    const configured = new URL(formOrigin);
    assert(configured.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(configured.hostname) && configured.port === endpoint.port, 'configured form origin must remain on disposable loopback');
    base = formOrigin;
    for (const scheme of ['light', 'dark']) {
      await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: scheme }]);
      for (const [route, name, formId] of [['/Login', 'login', 'login_form'], ['/signup', 'signup', 'SignupForm'], ['/get-started', 'onboarding', 'OnboardForm']]) {
        await page.setViewport({ width: 1440, height: 1000 });
        const response = await page.goto(base + route, { waitUntil: 'networkidle2', timeout: 60000 });
        assert.equal(response.status(), 200, route);
        await page.waitForSelector('#' + formId, { visible: true });
        await checkSiteIcons(page);
        await page.waitForFunction(() => [...document.querySelectorAll('img[alt="ideaERP"]')].some(i => i.complete && i.naturalWidth > 0));
        assert.equal(await page.$eval('body', e => getComputedStyle(e).colorScheme), 'light');
        assert(!/Error rendering|TemplateException|HTTP Status 500/.test(await page.$eval('body', e => e.innerText)));
        if (name === 'login') {
          assert.equal(await page.$eval('.login-card', e => getComputedStyle(e).backgroundColor), 'rgb(255, 255, 255)');
          for (const id of ['login_form_organizationId', 'login_form_username', 'auth_password']) assert.equal(await page.$eval('#' + id, e => e.labels.length), 1);
          await page.click('a[href="#reset"]'); await page.waitForSelector('#reset_form_username', { visible: true });
          await page.click('a[href="#change"]'); await page.waitForSelector('#auth_oldPassword', { visible: true });
          await page.click('a[href="#login"]');
          await page.type('#auth_password', 'visibility-probe');
          assert.equal(await page.$eval('#auth_password + .pw-toggle-btn', e => e.tabIndex), 0);
          await page.click('#auth_password + .pw-toggle-btn'); assert.equal(await page.$eval('#auth_password', e => e.type), 'text');
          await page.click('#auth_password + .pw-toggle-btn'); assert.equal(await page.$eval('#auth_password', e => e.type), 'password');
          await page.$eval('#auth_password', e => { e.value = ''; });
          assert.equal(await page.$eval('#login_form button[type=submit]', e => getComputedStyle(e).backgroundColor), 'rgb(0, 107, 247)');
          assert.equal(await page.$eval('#login_form', e => e.checkValidity()), false);
        } else {
          assert.equal(await page.$$eval('#' + formId + ' fieldset[disabled]', es => es.length), 0);
          for (const key of ['tenantName', 'subdomain', 'adminFirstName', 'adminLastName', 'adminEmail', 'adminPassword', 'countryGeoId', 'industryEnumId', 'planId']) {
            assert.equal(await page.$$eval('#' + formId + ' [name="' + key + '"]', es => es.length), 1, key);
          }
          for (const key of ['countryGeoId', 'industryEnumId', 'planId']) assert(await page.$$eval('#' + formId + ' select[name="' + key + '"] option', es => es.length) > 0);
          if (name === 'signup') {
            assert(await page.$eval('.auth-signup-aside', e => ['POS Billing', 'Inventory Management', 'Sales & Invoicing', 'Accounting', 'CRM & Contacts', '14-day free trial'].every(text => [...e.querySelectorAll('*')].some(n => n.textContent.trim() === text && n.getClientRects().length))));
          }
        }
        for (const width of [1440, 390, 320]) {
          await page.setViewport({ width, height: width === 1440 ? 1000 : 844 });
          assert(await controlsFit(page), `${name} controls overflow at ${width}px`);
          assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} page overflows`);
          if (width !== 320) await page.screenshot({ path: path.join(output, `${name}-${scheme}-${width}.png`), fullPage: true });
        }
        pass(`${name}: ${scheme} system preference, desktop/390/320px, labels and controls`);
      }
    }
    await page.setViewport({ width: 1440, height: 1000 });
    await page.goto(base + '/Login', { waitUntil: 'networkidle2' });
    await page.type('#login_form_organizationId', process.env.SMOKE_ORG || 'CITEST_A');
    await page.type('#login_form_username', process.env.SMOKE_USER || 'john.doe');
    await page.type('#auth_password', process.env.SMOKE_PASS || 'moqui');
    await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle2', timeout: 60000 }), page.click('#login_form button[type=submit]')]);
    await page.waitForSelector('#z-sidebar, #zq-sidebar', { visible: true });
    pass('normal organization sign-in still reaches the ERP');
    for (const shell of ['apps', 'qapps']) {
      await page.goto(`${base}/${shell}/zenith/Dashboard`, { waitUntil: 'networkidle2' });
      await checkSiteIcons(page);
      pass(`${shell}: Dashboard uses current tab, root fallback and pinned-tab icons`);
      await page.goto(`${base}/${shell}/zenith/pos`, { waitUntil: 'networkidle2' });
      const id = shell === 'apps' ? 'z-sidebar' : 'zq-sidebar';
      const toggle = shell === 'apps' ? '#z-side-toggle' : '#zq-side-toggle';
      const collapsed = shell === 'apps' ? 'z-side-collapsed' : 'zq-side-collapsed';
      await page.waitForSelector('#' + id, { visible: true });
      await checkSiteIcons(page);
      for (const state of [false, true, false]) {
        if (await page.$eval('body', (e, c) => e.classList.contains(c), collapsed) !== state) await page.click(toggle);
        if (state) { await page.reload({ waitUntil: 'networkidle2' }); await page.waitForSelector('#' + id, { visible: true }); }
        await page.waitForFunction((sideId, wantIcon) => {
          const side = document.getElementById(sideId); if (!side) return false;
          const images = [...side.querySelectorAll('.ideaerp-wordmark,.ideaerp-icon')].filter(e => e.getClientRects().length);
          return images.length === 1 && images[0].complete && images[0].naturalWidth > 0 && images[0].classList.contains(wantIcon ? 'ideaerp-icon' : 'ideaerp-wordmark') && images[0].getBoundingClientRect().right <= side.getBoundingClientRect().right - 5;
        }, {}, id, state);
        assert.equal(await page.$eval('body', (e, c) => e.classList.contains(c), collapsed), state);
      }
      pass(`${shell}: expanded wordmark, collapsed diamond, no overlap and reload persistence`);
    }
    await page.goto(base + '/apps/zenith/pos/Terminal?sessionId=CITEST_A_SESS', { waitUntil: 'networkidle2' });
    await checkSiteIcons(page, true);
    pass('one head manifest per page, current favicon, public iPhone/Android PNG icons and compatible POS launch identity');
    assert.deepEqual(errors, []); pass('no browser JavaScript errors');
    fs.writeFileSync(path.join(output, 'checks.json'), JSON.stringify(checks, null, 2));
  } catch (error) {
    try { await page.screenshot({ path: path.join(output, 'failure.png'), fullPage: true }); } catch (_) {}
    throw error;
  } finally { await context.close(); await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
