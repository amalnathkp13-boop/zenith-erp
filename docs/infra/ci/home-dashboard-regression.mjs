// Read-only checks. Optional HOME_DASH_FIXTURE=1 expects seed/home-dashboard-local.sql.
// Import that fixture on the local demo DB, run with the flag, then apply its exact-id cleanup SQL.
import assert from 'node:assert/strict';
const base = process.env.HOME_DASH_URL || 'http://localhost:8080';
assert(['localhost', '127.0.0.1'].includes(new URL(base).hostname), 'Run against a local verification environment');
const auth = 'Basic ' + Buffer.from(`${process.env.SMOKE_USER || 'john.doe'}:${process.env.SMOKE_PASS || 'moqui'}`).toString('base64');
const route = '/apps/zenith/Dashboard';
const decode = value => value.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
async function page(query = '', suffix = '', surface = 'apps') {
  if (surface === 'qapps' && !suffix) suffix = '.qvt';
  const response = await fetch(base + `/${surface}/zenith/Dashboard` + suffix + query, { headers: { Authorization: auth }, redirect: 'manual' });
  assert.equal(response.status, 200, query);
  const html = await response.text();
  assert(!/Error rendering|Exception running|ScreenRenderException|could not be loaded/.test(html), query);
  const match = html.match(/id="homeDashboard" data-config="([^"]+)"/);
  assert(match, 'Home dashboard rendered');
  return { html, config: JSON.parse(decode(match[1])) };
}
const anonymous = await fetch(base + route, { redirect: 'manual' });
assert([302, 303].includes(anonymous.status), 'Anonymous users are redirected');
assert.match(anonymous.headers.get('location'), /Login/);
const all = await page();
assert.equal(all.config.sales.unit, 'hour', 'The dashboard opens on today by hour');
assert.equal(all.config.money.labels.length, 7, 'Money in and out keeps seven days');
const spa = await page('?showSettings=1', '.qvt');
assert.equal(spa.config.saveUrl, '/apps/zenith/Dashboard/saveDashOrder', 'SPA render suffix is removed from transition URLs');
for (const query of ['?dashDate=invalid', '?dashDate=2026-02-30', '?dashDate=2026-10-07%22%3E%3Cscript%3E']) {
  assert.match((await page(query)).html, /Choose valid dates/);
}
const reversed = await page('?dashDate=2026-10-07&dashDateTo=2026-10-01');
assert.deepEqual([reversed.config.sales.labels.length, reversed.config.sales.labels[0]], [7, 'Thu 1']);
const endOnly = await page('?dashDateTo=2026-10-07');
assert.equal(endOnly.config.sales.unit, 'hour', 'An end date alone is that one day');
assert(endOnly.html.includes('name="dashDate" value="2026-10-07"'));
const rangeQuery = (from, to) => `?dateMode=custom&dashDate=${from}&dashDateTo=${to}`;
for (const surface of ['apps', 'qapps']) {
  for (const [from, to, beforeName] of [
    ['2026-12-07', '2026-12-07', /^6 Dec/],
    ['2024-03-01', '2024-03-01', /^29 Feb/],
    ['2026-12-01', '2026-12-03', /^3 days before$/],
  ]) {
    const { html, config } = await page(rangeQuery(from, to), '', surface);
    assert(html.includes(`name="dashDate" value="${from}"`) && html.includes(`name="dashDateTo" value="${to}"`), `${surface}: chosen dates stay in the date bar`);
    assert.match(config.sales.beforeName, beforeName, `${surface}: sales are compared with the equal period before`);
  }
}
console.log('PASS: chosen dates and the period before them on /apps and /qapps, including month and leap-day boundaries.');
const long = await page('?dashDate=2025-01-31&dashDateTo=2025-05-31');
assert.deepEqual(long.config.sales.labels, ['Jan 25', 'Feb 25', 'Mar 25', 'Apr 25', 'May 25']);
const century = await page('?dashDate=1900-01-01&dashDateTo=2026-10-07');
assert(century.config.sales.labels.length <= 400, 'Long ranges use bounded annual buckets');
const settings = await page('?dashDate=2026-10-07&showSettings=1');
assert(settings.config.customize);
assert.match(settings.html, /showSettings=0/);
assert.match(settings.html, /action="\/apps\/zenith\/Dashboard\/saveDashLayout"/);
for (const destination of ['/apps/zenith/pos/CreditBills', '/apps/zenith/pos/CashEntry', '/apps/zenith/Purchase/PurchaseInvoices']) {
  assert(all.html.includes(`<a href="${destination}">`), `${destination} is linked from its money card`);
}
for (const destination of ['/apps/zenith/pos/Terminal', '/apps/zenith/Purchase/CreatePurchaseOrder', '/apps/zenith/sales/CreateInvoice', '/apps/zenith/Purchase/CreatePurchaseInvoice', '/apps/zenith/Accounting/AutoBrs', '/apps/zenith/Contacts/FindContact?newContact=1']) {
  const response = await fetch(base + destination, { headers: { Authorization: auth } });
  const html = await response.text();
  assert.equal(response.status, 200, destination);
  assert(!/Error rendering|Exception running|ScreenRenderException/.test(html), destination);
}
if (process.env.HOME_DASH_FIXTURE === '1') {
  const fixtureDate = new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const day = await page('?dashDate=' + fixtureDate);
  const values = [...day.html.matchAll(/<strong>&#8377;([^<]+)/g)].map(match => decode(match[1]));
  // Sales, receivables, cash and payables. Paid, draft, older and other-organization bills stay out of each.
  assert.deepEqual(values, ['301', '110.25', '100', '120']);
  assert.equal(day.config.sales.total, 301);
  assert.equal(day.config.sales.now[0], 100.25);
  assert.equal(day.config.sales.now[23], 200.75);
  assert(!day.html.includes('AUDIT_HOME_OTHER'));
  assert(!day.html.includes('AUDIT_HOME_OLD'));
  assert(day.html.includes('Dashboard test product'));
}
console.log('PASS: authentication, date validation/bounds, monthly buckets, filter context, six action destinations' + (process.env.HOME_DASH_FIXTURE === '1' ? ', financial balances, tenant scope and midnight sales.' : '.'));
