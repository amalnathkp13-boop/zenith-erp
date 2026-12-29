// Disposable staging only: verify POS customization, account links and Remember Me.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import puppeteer from 'puppeteer';
import { establishSession } from './session.mjs';
import { verifyDashboardLayout } from './dashboard-layout-preferences.mjs';
import { verifyGlobalSearchDropdown } from './global-search-dropdown.mjs';
import { verifyHrDateRange } from './hr-date-range.mjs';

const base = (process.argv[2] || 'http://localhost:8080').replace(/\/+$/, '');
const url = new URL(base);
assert.equal(url.protocol, 'http:');
assert(['localhost', '127.0.0.1'].includes(url.hostname) && url.port === '8080');

const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1366, height: 900 });
  await establishSession(page, base, 'john.doe', 'moqui');
  for (const surface of ['apps', 'qapps']) {
    await verifyDashboardLayout(page, base, surface, surface === 'apps' ? join(process.env.RUNNER_TEMP || process.cwd(), 'pos-dashboard-customize-ci.png') : null);
    await verifyGlobalSearchDropdown(page, base, surface);
    await verifyHrDateRange(page, base, surface);
  }

  // The fixture user has no MY_ACCOUNT_USERS membership. Header destinations
  // must open the own-user workspace, without granting access to SimpleScreens.
  await page.close();
  const staffContext = await browser.createBrowserContext();
  const staff = await staffContext.newPage();
  await staff.setViewport({ width: 1366, height: 900 });
  await establishSession(staff, base, 'citest.a', 'moqui');
  const staffDashboard = `${base}/qapps/zenith/pos/Dashboard`;
  await staff.goto(staffDashboard, { waitUntil: 'networkidle2' });
  await staff.waitForSelector('#zq-toolbtns');
  // Language and account are the only header actions; everything else opens from the account menu.
  const accountMenu = async avatar => {
    await staff.click(avatar);
    await staff.waitForSelector('#z-profile-menu');
    return staff.$$eval('#z-profile-menu a[href]', nodes => nodes.map(a => ({ label: a.textContent, href: a.getAttribute('href') })));
  };
  const languageFits = async surface => {
    await staff.waitForSelector('.z-language-link', { visible: true });
    assert(await staff.$eval('.z-language-link', link => {
      const text = document.createRange();
      text.selectNodeContents(link);
      return text.getBoundingClientRect().right <= link.getBoundingClientRect().right + 1;
    }), `${surface} language name spills out of its button`);
  };
  await languageFits('/qapps');
  const links = await accountMenu('#zq-toolbtns .zqtb-avatar');
  for (const label of ['Change password', 'Notifications', 'My Account']) {
    const link = links.find(item => item.label === label);
    assert(link, `Missing account action: ${label}`);
    if (label !== 'Change password') assert(new URL(link.href, base).href.startsWith(`${base}/apps/zenith/MyWorkspace?section=`));
    const response = await staff.goto(new URL(link.href, base).href, { waitUntil: 'networkidle2' });
    assert.equal(response?.status(), 200, `${label}: HTTP ${response?.status()}`);
    assert(!staff.url().includes('/Login'), `${label}: redirected to login`);
    const body = await staff.$eval('body', node => node.innerText);
    assert(!/not authorized|permission denied|screen render exception/i.test(body), `${label}: authorization/render error`);
    assert(!body.includes("We couldn't load this account activity"), `${label}: account data did not load`);
    await staff.goto(staffDashboard, { waitUntil: 'networkidle2' });
    await staff.waitForSelector('#zq-toolbtns');
  }
  await staff.goto(`${base}/apps/zenith/pos/Dashboard`, { waitUntil: 'networkidle2' });
  await staff.waitForSelector('#z-app-toolbtns');
  await languageFits('/apps');
  const appsAccountLinks = (await accountMenu('#z-avatar')).map(link => link.href);
  for (const target of ['MyWorkspace?section=notifications', 'MyWorkspace?section=account', '/apps/zenith/MyPassword', '/Login/logout'])
    assert(appsAccountLinks.some(href => href.includes(target)), `/apps account menu missing ${target}`);
  assert(!(await staff.$('#z-app-toolbtns #history-menu-link')), '/apps header still shows recent pages');
  await staff.goto(staffDashboard, { waitUntil: 'networkidle2' });
  await staff.waitForSelector('#zq-toolbtns');
  await staff.screenshot({ path: join(process.env.RUNNER_TEMP || process.cwd(), 'account-toolbar-ci.png') });
  const header = await staff.$eval('#zq-toolbtns', node => {
    const rect = node.getBoundingClientRect();
    const describe = element => {
      const bounds = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return { tag: element.tagName, id: element.id, className: element.className,
        display: style.display, visibility: style.visibility, width: bounds.width, height: bounds.height };
    };
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, viewport: innerWidth,
      controls: [...node.children].map(item => item.getAttribute('aria-label')),
      bodyClass: document.body.className,
      ancestors: [node, node.parentElement, node.parentElement?.parentElement, node.closest('.q-header')].filter(Boolean).map(describe),
      toolbars: [...document.querySelectorAll('.q-header .q-toolbar')].map(describe) };
  });
  assert(header.width > 0 && header.x >= 0 && header.x + header.width <= header.viewport,
    `Account controls are outside the viewport: ${JSON.stringify(header)}`);
  assert.equal(header.controls.length, 2, `Expected only the language and account buttons: ${JSON.stringify(header.controls)}`);
  assert.match(header.controls[0], /Language$/);
  assert.match(header.controls[1], /My account$/);

  // Staff can save their own language. It changes marked labels only: the account locale, and with it
  // server dates, exports and the English text other scripts look for, stays as it was.
  for (const surface of ['apps', 'qapps']) {
    const save = async code => {
      await staff.goto(`${base}/${surface}/zenith/MyLanguage`, { waitUntil: 'networkidle2' });
      await staff.click(`#z-language-page input[value="${code}"]`);
      await Promise.all([staff.waitForNavigation({ waitUntil: 'networkidle2' }), staff.click('.z-language-save')]);
      await staff.goto(`${base}/${surface}/zenith/pos/Dashboard`, { waitUntil: 'networkidle2' });
      await staff.waitForFunction(value => document.documentElement.lang === value, {}, code);
    };
    await save('ta');
    assert((await staff.content()).includes('மொழி'), `/${surface}: Tamil labels missing`);
    if (surface === 'apps') {
      const server = await staff.evaluate(async paths => Promise.all(paths.map(async path => {
        const response = await fetch(path);
        return { path, status: response.status, redirected: response.redirected, html: await response.text() };
      })), ['/apps/zenith/Contacts/FindContact?quickSearch=CITestOnlyInTenantA', '/apps/zenith/tax/TaxDashboard']);
      for (const result of server) {
        assert(result.status === 200 && !result.redirected, `${result.path}: could not be opened`);
        // The browser translates marked labels, so the server's own HTML must hold no Tamil text.
        // Chart data is JSON, which writes it as escapes such as \u0b9f.
        assert(!/[\u0B80-\u0BFF]|\\u0b[89a-f][0-9a-f]/i.test(result.html), `${result.path}: server text changed language`);
      }
      assert(server[0].html.includes('Find Options'), 'List filter label is no longer in English');
      assert(/\d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)/.test(server[1].html), 'Tax dashboard has no English date to check');
    }
    await save('en');
  }
  console.log('PASS shared account destinations, language and account buttons, and saved language for staff');

  // A signed-in user's Contacts tab choices must persist and appear in both shells.
  await staff.goto(`${base}/apps/zenith/Contacts/ContactsDashboard`, { waitUntil: 'networkidle2' });
  await staff.waitForSelector('#z-subnav .zsn-trigger:not([disabled])');
  await staff.click('#z-subnav .zsn-trigger');
  await staff.click('.zsn-row[data-id="/Contacts/Vendors"] .zsn-toggle');
  await staff.click('.zsn-row[data-id="/Contacts/Customers"] [data-direction="-1"]');
  await staff.click('.zsn-row[data-id="/Contacts/Customers"] [data-direction="-1"]');
  await staff.click('.zsn-save');
  await staff.waitForFunction(() => !document.querySelector('.zsn-drawer'));
  await staff.reload({ waitUntil: 'networkidle2' });
  await staff.waitForSelector('#z-subnav .zsn-trigger:not([disabled])');
  const appsTabs = await staff.$$eval('#z-subnav .zsub-grp.show .zsub-tab', nodes => nodes.filter(node => !node.hidden).map(node => node.dataset.match));
  assert.equal(appsTabs[0], '/Contacts/Customers', 'Saved Contacts tab order was lost on reload');
  assert(!appsTabs.includes('/Contacts/Vendors'), 'Hidden Contacts tab returned on reload');
  await staff.goto(`${base}/qapps/zenith/Contacts/ContactsDashboard`, { waitUntil: 'networkidle2' });
  await staff.waitForSelector('#zq-subnav .zsn-trigger:not([disabled])');
  const qappsTabs = await staff.$$eval('#zq-subnav .zqsub-tab', nodes => nodes.filter(node => !node.hidden).map(node => node.dataset.match));
  assert.equal(qappsTabs[0], '/Contacts/Customers', 'Saved Contacts order did not reach /qapps');
  assert(!qappsTabs.includes('/Contacts/Vendors'), 'Hidden Contacts tab did not reach /qapps');
  await staff.click('#zq-subnav .zsn-trigger');
  await staff.click('.zsn-reset');
  await staff.click('.zsn-save');
  await staff.waitForFunction(() => !document.querySelector('.zsn-drawer'));
  assert(await staff.$eval('#zq-subnav .zqsub-tab[data-match="/Contacts/Vendors"]', node => !node.hidden), 'Reset did not restore the default tab');
  console.log('PASS Contacts tab reorder/hide persistence across both shells and reset');

  // The ERP home dashboard uses the same shell and account toolbar as every module.
  await staff.goto(`${base}/qapps/zenith/Dashboard`, { waitUntil: 'networkidle2' });
  await staff.waitForSelector('#zq-toolbtns');
  const homeLinks = await staff.$$eval('#zq-toolbtns a', nodes => nodes.map(node => ({
    label: node.getAttribute('aria-label'), href: node.getAttribute('href'), width: node.getBoundingClientRect().width,
  })));
  assert(homeLinks.some(item => item.label?.includes('My account') && item.width > 0), 'Home account action is unavailable');
  assert(await staff.$eval('#zq-sidebar', node => node.getBoundingClientRect().width > 0), 'Home dashboard shared sidebar is unavailable');
  assert(await staff.$eval('#zq-subnav', node => node.getBoundingClientRect().height > 0), 'Home dashboard shared module navigation is unavailable');
  assert(!(await staff.$('#homeUtilities')), 'Home dashboard still renders duplicate account utilities');
  console.log('PASS shared home dashboard shell and account utilities');

  for (const width of [390, 768]) {
    await staff.setViewport({ width, height: 750, hasTouch: true, isMobile: width === 390 });
    for (const surface of ['qapps', 'apps']) {
      const quasar = surface === 'qapps';
      const menu = quasar ? '.q-header .q-toolbar > button:first-child' : '#z-side-burger';
      const sidebar = quasar ? '#zq-sidebar' : '#z-sidebar';
      const owner = quasar ? '#zq-ownerview' : '#z-ownerview';
      const search = (quasar ? '#zq-search' : '#z-search') + ' .z-find'; // phones and tablets show the search icon
      const toolbar = quasar ? '#zq-toolbtns' : '#z-app-toolbtns';
      const customize = (quasar ? '#zq-subnav' : '#z-subnav') + ' .zsn-trigger';
      await staff.goto(`${base}/${surface}/zenith/Inventory/FindProduct`, { waitUntil: 'domcontentloaded' });
      await staff.waitForSelector(toolbar);
      await staff.tap(menu);
      await staff.waitForFunction(id => document.querySelector(id)?.getBoundingClientRect().left === 0, {}, sidebar);
      await staff.tap(sidebar + ' [data-match="/pos"]');
      await staff.waitForSelector('.pos-dash-v2');
      await staff.waitForSelector(customize, { visible: true });
      const state = await staff.evaluate((menu, owner, search, toolbar, customize) => {
        const bounds = selector => document.querySelector(selector).getBoundingClientRect();
        const canTap = selector => {
          const node = document.querySelector(selector), rect = bounds(selector);
          return rect.width > 0 && rect.height > 0 && rect.right <= innerWidth &&
            node.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
        };
        return {
          noDrawerLock: !document.body.classList.contains('q-body--prevent-scroll'),
          fitsViewport: document.documentElement.scrollWidth <= innerWidth,
          menuDoesNotOverlap: bounds(menu).right <= bounds(owner).left,
          searchReachable: canTap(search),
          accountReachable: canTap(toolbar + ' > a:last-child'),
          customizeReachable: canTap(customize),
        };
      }, menu, owner, search, toolbar, customize);
      assert(Object.values(state).every(Boolean), `/${surface} at ${width}px: ${JSON.stringify(state)}`);
    }
  }
  console.log('PASS mobile menu and toolbar in both shells at 390px and 768px');

  const postLogin = async remember => {
    const body = new URLSearchParams({ organizationId: 'CITEST_A', username: 'citest.a', password: 'moqui', rememberMeSubmitted: 'Y' });
    if (remember) body.set('rememberMe', 'true');
    const response = await fetch(`${base}/Login/login`, { method: 'POST', body, redirect: 'manual' });
    assert(response.status >= 300 && response.status < 400, `Login returned ${response.status}`);
    return response.headers.getSetCookie().filter(value => value.startsWith('moquiLoginKey='));
  };
  const rememberCookie = (await postLogin(true)).find(value => /Max-Age=2592000/i.test(value));
  assert(rememberCookie?.includes('HttpOnly') && /Max-Age=2592000/i.test(rememberCookie), 'Remember Me did not issue a persistent HttpOnly key');
  const key = rememberCookie.split(';')[0];
  const resumed = await fetch(`${base}/Login`, { headers: { Cookie: key }, redirect: 'manual' });
  assert(resumed.status >= 300 && resumed.status < 400, 'Remembered key did not resume login');
  assert(resumed.headers.get('location')?.includes('/qapps/zenith/Dashboard'));
  const isClearedKey = value => value.startsWith('moquiLoginKey=;') &&
    (/Max-Age=0/i.test(value) || /Expires=Thu, 01 Jan 1970/i.test(value));
  const forgotten = await postLogin(false);
  assert(forgotten.some(isClearedKey),
    `Unchecked Remember Me did not clear the old browser key: ${JSON.stringify(forgotten.map(value => value.replace(/moquiLoginKey=[^;]*/, 'moquiLoginKey=<redacted>')))}`);
  const invalid = await fetch(`${base}/Login`, { headers: { Cookie: 'moquiLoginKey=invalid' }, redirect: 'manual' });
  assert.equal(invalid.status, 200, 'Invalid key did not return to login');
  assert(invalid.headers.getSetCookie().some(isClearedKey));
  console.log('PASS Remember Me issue/resume/clear/invalid-key cases');
} finally {
  await browser.close();
}
