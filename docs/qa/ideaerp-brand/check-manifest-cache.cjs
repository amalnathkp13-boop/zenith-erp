// A pinned manifest must refresh online and remain available offline.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const listeners = {};
const entries = new Map();
let online = true;
function response(value) {
  return { value, status: 200, type: 'basic', clone() { return response(value); } };
}
const key = request => typeof request === 'string' ? request : request.url;
vm.runInNewContext(fs.readFileSync(path.resolve(__dirname, '../../../component/zenith-erp-pos/screen/zenith/pos/Pos/sw.js'), 'utf8'), {
  self: { addEventListener(type, listener) { listeners[type] = listener; } },
  URL,
  fetch: async () => { if (!online) throw new Error('offline'); return response('current'); },
  caches: {
    match: async request => entries.get(key(request)),
    open: async () => ({ put: async (request, value) => entries.set(key(request), value) })
  }
});
async function load(url) {
  let result;
  listeners.fetch({ request: { method: 'GET', url, mode: 'cors' }, respondWith(value) { result = value; } });
  return result;
}
(async () => {
  for (const route of ['/apps/zenith/pos/manifest.json', '/zenithstatic/manifest.json', '/zenithstatic/pos-manifest.json']) {
    for (const suffix of ['', '?v=2']) {
      const url = 'https://example.test' + route + suffix;
      entries.set(url, response('legacy'));
      online = true;
      assert.equal((await load(url)).value, 'current', url);
      online = false;
      assert.equal((await load(url)).value, 'current', url + ' offline');
    }
  }
  const image = 'https://example.test/zenithstatic/img/ideaerp-icon-192-v2.png';
  entries.set(image, response('cached image'));
  online = true;
  assert.equal((await load(image)).value, 'cached image');
  for (const route of ['/apps/zenith/pos/Terminal/productPhoto', '/apps/zenith/pos/Kitchen/KotBilling/productPhoto']) {
    const photo = 'https://example.test' + route + '?sessionId=S1&productId=P1';
    assert.equal(await load(photo), undefined, 'The worker leaves product photos to the browser');
    assert.equal(entries.has(photo), false, 'Product photos are not stored on the till');
  }
  console.log('PASS six manifest URLs refresh online and survive offline; image cache remains usable');
})().catch(error => { console.error(error); process.exitCode = 1; });
