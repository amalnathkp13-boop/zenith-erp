// Read-only check that the HR dashboard shows department names and objectives as typed.
// Seed docs/infra/ci/seed/hr-dashboard-local.sql in a disposable local stack, then run this script.
// Never use production.
import assert from 'node:assert/strict';

const base = process.env.HR_AUDIT_URL || 'http://127.0.0.1:8080';
assert(['localhost', '127.0.0.1'].includes(new URL(base).hostname), 'Local audit environment required');
const Authorization = 'Basic ' + Buffer.from(`${process.env.SMOKE_USER || 'john.doe'}:${process.env.SMOKE_PASS || 'moqui'}`).toString('base64');
const plain = html => html.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&amp;', '&');

for (const path of ['/apps/zenith/Hr/HrDashboard', '/qapps/zenith/Hr/HrDashboard.qvt']) {
  const response = await fetch(base + path, { headers: { Authorization }, redirect: 'manual' });
  assert.equal(response.status, 200, path);
  const html = await response.text();
  const chart = html.match(/<img [^>"]*"[^>]*onload="[^"]*hrDeptChart[^"]*"/)[0];
  // Chart labels: < and > become spaces and names stop at 24 characters; everything else is kept.
  assert.deepEqual(JSON.parse(plain(chart.match(/categories: (\[.*\]) },/)[1])),
    ['R&D "Q" \'x\'  i  \\', '{{ Night }} shift', 'A department name that i'], path);
  assert.match(chart, /^<img v-pre /, path);
  const title = html.match(/<span([^>]*)>(\{\{ Night \}\} shift[^<]*)<\/span>/);
  assert(title, `${path}: objective is listed`);
  assert.equal(plain(title[2]), '{{ Night }} shift "goal" <i> \\', path);
  if (path.startsWith('/qapps')) assert.match(title[1], / v-pre /, path);
}
console.log('PASS: HR dashboard department names and objectives show as typed on both surfaces.');
