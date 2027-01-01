// The generic entity REST must stay closed for every caller (see
// component/zenith-erp-base/screen-extend/webroot/screen/webroot/rest.xml), while the pages and the
// service REST the app shell uses keep working. Disposable loopback stack with seeded demo logins only.
//
// Usage:  node docs/infra/ci/entity-rest-closed.mjs [baseUrl]
import assert from 'node:assert/strict';

const BASE = (process.argv[2] || 'http://localhost:8080').replace(/\/+$/, '');
assert.ok(['localhost', '127.0.0.1'].includes(new URL(BASE).hostname), 'disposable loopback stack only');

const USERS = { 'shop login': 'accounts', 'shop owner': 'zenith.admin', 'platform admin': 'john.doe' };
const PASS = process.env.SMOKE_PASS || 'moqui';
const USER_ORG_INFO = '/rest/s1/mantle/my/userOrgInfo';
const KEY = 'zenith.erp.base.CompanySettings/REST_CHECK_NO_SUCH_ORG/REST_CHECK';
const CALLS = ['e1', 'm1', 'v1'].flatMap(api => [
  ['GET', `/rest/${api}`],
  ['GET', `/rest/${api}/${KEY}`],
  ...['POST', 'PUT', 'PATCH', 'DELETE'].map(method => [method, `/rest/${api}/${KEY}`]),
]);

let failures = 0, checks = 0;
function check(ok, name, detail = '') {
  checks++;
  if (!ok) { failures++; console.log(`FAIL: ${name} ${detail}`); }
}
function call(method, path, headers = {}) {
  const body = ['GET', 'DELETE'].includes(method) ? undefined : JSON.stringify({ settingValue: 'x' });
  return fetch(BASE + path, {
    method, body, redirect: 'manual', signal: AbortSignal.timeout(60000),
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
  });
}
// The exact message proves that the closed transition answered, not a failed login or a missing token.
async function refused(who, method, path, headers) {
  const response = await call(method, path, headers), text = await response.text();
  check(response.status === 403 && text.includes('Entity REST is closed'), `${who} refused: ${method} ${path}`, `got ${response.status}`);
}

// Separate logins share no state, so they run side by side.
await Promise.all(Object.entries(USERS).map(async ([role, username]) => {
  const basic = { Authorization: 'Basic ' + Buffer.from(`${username}:${PASS}`).toString('base64') };
  await Promise.all(['apps', 'qapps'].map(async surface => {
    const who = `${role} (/${surface} session)`;
    const login = await call('GET', `/${surface}/zenith`, basic);
    await login.text();
    const cookie = login.headers.getSetCookie().find(value => value.startsWith('JSESSIONID='))?.split(';')[0];
    const token = login.headers.get('X-CSRF-Token') || login.headers.get('moquiSessionToken');
    assert.ok(login.status === 200 && cookie && token, `${who}: login gives a session and a token, got ${login.status}`);
    const session = { Cookie: cookie, 'X-CSRF-Token': token };

    const info = await call('GET', USER_ORG_INFO, session), infoText = await info.text();
    check(info.status === 200 && infoText.includes('"userOrgList"'), `${who}: service REST works`, `got ${info.status}`);
    if (role !== 'platform admin') {
      const other = await call('GET', '/rest/s1/mantle/parties', session);
      await other.text();
      check(other.status === 403, `${who}: service REST outside /my refused`, `got ${other.status}`);
    }
    for (const [method, path] of CALLS) await refused(who, method, path, session);
    const page = await call('GET', `/${surface}/zenith/Dashboard`, session);
    await page.text();
    check(page.status === 200, `${who}: page works`, `got ${page.status}`);
  }));
  for (const api of ['e1', 'm1', 'v1']) await refused(`${role} (password header)`, 'GET', `/rest/${api}/${KEY}`, basic);
}));

for (const [method, path] of CALLS) {
  if (method === 'GET') { await refused('anonymous', method, path); continue; }
  // Without a session token the framework may refuse a write before the closed transition is reached.
  const response = await call(method, path);
  await response.text();
  check([401, 403].includes(response.status), `anonymous refused: ${method} ${path}`, `got ${response.status}`);
}
const anonymousInfo = await call('GET', USER_ORG_INFO);
await anonymousInfo.text();
check(anonymousInfo.status === 401, 'anonymous refused: service REST', `got ${anonymousInfo.status}`);

console.log(failures ? `${failures} of ${checks} checks failed` : `PASS: ${checks} checks, entity REST closed, pages and service REST work`);
process.exit(failures ? 1 : 0);
