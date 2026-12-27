// Read-only checks against the LOCAL_ERP_ORG synthetic inventory fixture.
// Seed docs/infra/ci/seed/inventory-dashboard-local.sql in the local demo DB,
// restart Moqui to refresh caches, then run this script. Never use production.
// Browser interactions (both /apps and /qapps) are verified separately.
import assert from 'node:assert/strict';

const base = process.env.INVENTORY_AUDIT_URL || 'http://localhost:8080';
assert(['localhost', '127.0.0.1'].includes(new URL(base).hostname), 'Local audit environment required');
const auth = 'Basic ' + Buffer.from(`${process.env.SMOKE_USER || 'john.doe'}:${process.env.SMOKE_PASS || 'moqui'}`).toString('base64');
const root = base + '/apps/zenith/Inventory/';
async function page(path) {
  const response = await fetch(root + path, { headers: { Authorization: auth }, redirect: 'manual' });
  assert.equal(response.status, 200, path);
  const html = await response.text();
  assert(!/Error rendering|ScreenRenderException|freemarker\.core|Exception running/.test(html), path);
  return html;
}
const facility = 'dashFacilityId=AUDIT_INV_A';
const card = (html, name) => html.match(new RegExp(name + '</span>\\s*<strong>([^<]*)</strong>'))?.[1];
const selected = html => [...html.match(/<nav class="ivd-periods"[\s\S]*?<\/nav>/)[0]
  .matchAll(/aria-current="true">(?:<i[^>]*><\/i>)?([^<]*)</g)].map(tab => tab[1]);
function shows(html, label, stockIn, stockOut) {
  assert.deepEqual(selected(html), [label]);
  assert.deepEqual([card(html, 'Stock In'), card(html, 'Stock Out')], [stockIn, stockOut], label);
}
const dashboard = await page('InventoryDashboard?' + facility + '&dashDate=2026-10-01&dashDateTo=2026-10-06');
const defaultRoute = await page('?' + facility);
assert.match(defaultRoute, /href="[^"]*\/Inventory\/FindProduct"[\s\S]{0,500}Add product/, 'Default Inventory route keeps valid sibling links');
assert.match(dashboard, /StockLevels\?facilityId=AUDIT_INV_A/);
assert.match(dashboard, /href="[^"]*FindProduct"[\s\S]{0,500}Add product/);
assert(!dashboard.includes('No stock movements in this period.'), 'Real movements survive 60 newer zero-quantity records');
shows(dashboard, '1 Oct to 6 Oct 2026', '5', '0');
shows(await page('InventoryDashboard?' + facility + '&dateMode=all'), 'All Time', '80', '0');
for (const dates of [
  'dashDate=2026-10-01&dashDateTo=2026-10-06',
  'dashDate=2026-10-06&dashDateTo=2026-10-01',
]) shows(await page('InventoryDashboard?' + facility + '&' + dates), '1 Oct to 6 Oct 2026', '5', '0');
// Each preset link selects its own tab, even when two presets cover the same days (a Sunday, the 1st).
const tabs = [...defaultRoute.matchAll(/<a href="(\?dateMode=[^"]+)"[^>]*>([^<]+)<\/a>/g)];
assert.deepEqual(tabs.slice(0, 5).map(tab => tab[2]), ['Today', 'This Week', 'This Month', 'This Year', 'All Time']);
assert.deepEqual(selected(defaultRoute), ['Today'], 'Opens on Today');
for (const [, url, name] of tabs.slice(0, 5)) assert.deepEqual(selected(await page('InventoryDashboard' + url.replaceAll('&amp;', '&'))), [name]);
const mistyped = await page('InventoryDashboard?dashDate=invalid');
assert(mistyped.includes('Enter valid dates in YYYY-MM-DD format.'), 'A mistyped date is explained');
assert.deepEqual(selected(mistyped), ['Today'], 'A mistyped date falls back to today');
const monthEnd = await page('InventoryDashboard?' + facility + '&dashDate=2025-01-31&dashDateTo=2025-05-31');
shows(monthEnd, '31 Jan to 31 May 2025', '55', '0');
assert(monthEnd.includes('Feb 25'), 'Month-end range includes February');

const movementPath = 'DashboardDetails?' + facility + '&listType=movements';
const first = await page(movementPath);
assert(first.includes('57 records') && first.includes('Page 1 of 2'));
const second = await page(movementPath + '&pageIndex=1');
assert(second.includes('Page 2 of 2') && second.includes('01 Jan 2025'), 'Older records accessible on next page');
assert((await page(movementPath + '&pageIndex=999999999')).includes('Page 2 of 2'));
assert((await page(movementPath + '&pageIndex=-1')).includes('Page 1 of 2'));

const lowStock = await page('DashboardDetails?' + facility + '&listType=lowstock');
assert(lowStock.includes('Audit Tracked Item') && !lowStock.includes('Audit Untracked Item'));
for (const path of [
  'DashboardDetails?dashFacilityId=AUDIT_INV_B&listType=lowstock',
  'DashboardDetails?dashFacilityId=AUDIT_INV_B&listType=movements',
  'DashboardDetails?listType=lowstock',
]) assert((await page(path)).includes('No matching records.'), path);
const products = await page('DashboardDetails?' + facility + '&listType=products');
assert(products.includes('Organization catalog · 3 records') && products.includes('Audit Untracked Item'));
assert(products.includes('class="inv-detail-content" v-pre'), 'Lists show names exactly as typed on /qapps too');

const dateContext = '&dashDate=2026-10-01&dashDateTo=2026-10-06';
assert((await page('InventoryDashboard?' + facility + dateContext + '&showSettings=1')).includes('showSettings=0'), 'Close exits settings');
const details = await page(movementPath + dateContext);
assert(details.includes('InventoryDashboard?dashFacilityId=AUDIT_INV_A&amp;dashDate=2026-10-01&amp;dashDateTo=2026-10-06'), 'Return link keeps filter context');
// INV-DAS-009: the selected empty period must reach cards, recent rows and drill-down count.
const emptyDates='&dateMode=custom&dashDate=2099-01-01&dashDateTo=2099-01-07';
const emptyPeriod=await page('InventoryDashboard?'+facility+emptyDates);
assert.match(emptyPeriod,/Stock In<\/span>\s*<strong>0<\/strong>/);
assert.match(emptyPeriod,/Stock Out<\/span>\s*<strong>0<\/strong>/);
assert(emptyPeriod.includes('No stock movements in this period.'));
assert(emptyPeriod.includes('dashDate=2099-01-01') && emptyPeriod.includes('dashDateTo=2099-01-07'));
const emptyDetails=await page(movementPath+emptyDates);
assert(emptyDetails.includes('0 records') && emptyDetails.includes('No matching records.'));
const reversedEmpty=await page(movementPath+'&dashDate=2099-01-07&dashDateTo=2099-01-01');
assert(reversedEmpty.includes('0 records') && reversedEmpty.includes('dashDate=2099-01-01'));
// Names with quotes, backslashes or angle brackets still show in the category and forecast charts.
const chartNames = [...(await page('InventoryDashboard')).matchAll(/var labels = (\[.*?\]);/g)]
  .map(match => JSON.parse(match[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&')));
assert.deepEqual(chartNames, [['Audit \\ "Q"  i '], ['Audit \\ "Q"  i ']], 'Names in the category and forecast charts');
assert(!(await page('InventoryDashboard?dateNotice=Some+note')).includes('Some note'), 'Only a mistyped date shows a notice');
// Every "Needs attention" box opens a list with exactly as many records as the box says.
async function boxes(scope) {
  const counts = {};
  for (const [, href, count, label] of (await page('InventoryDashboard?' + scope))
    .matchAll(/<a class="ivd-todo[^"]*" href="([^"]*)">[\s\S]*?<strong>([^<]*)<\/strong><span>([^<]*)<\/span>/g)) {
    const list = await page(href.replaceAll('&amp;', '&').split('/Inventory/')[1]);
    assert(list.includes(`· ${count} records`), `${label} opens its ${count} records (${scope || 'all warehouses'})`);
    counts[label] = count;
  }
  return counts;
}
for (const [scope, out, low, expiring] of [['', '0', '0', '1'], [facility, '1', '1', '0'], ['dashFacilityId=AUDIT_INV_B', '0', '0', '1']])
  assert.deepEqual(await boxes(scope), { 'Out of stock': out, 'Low Stock Items': low, 'Expired or expiring soon': expiring, 'No selling price': '1', 'Missing details': '3' }, scope);
console.log('PASS: inventory ranges, recent movements, full-list pagination, warehouse scope, tracked alerts, completeness, chart names, box counts, date validation, and settings context.');
