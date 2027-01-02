// Puppeteer's own waitForNetworkIdle() counts a request as open until the browser reports its end. A page that is
// being replaced can still ask for one more file (on /apps often the logo image). Chrome sometimes never reports the
// end of that request, and then every later waitForNetworkIdle() on the tab times out although the page is complete.
// So count only the requests of the page now shown, and name the ones still open when a wait does time out.
export async function waitOnlyForCurrentPage(page) {
  const cdp = await page.createCDPSession();
  const open = new Map(); // requestId -> {url, loaderId}; a loaderId identifies one loaded document
  const left = new Set(); // loaderIds of documents the tab has navigated away from
  let shown; // loaderId of the document the tab shows now
  let changed = 0;
  const ended = ({ requestId }) => { if (open.delete(requestId)) changed = Date.now(); };
  cdp.on('Network.requestWillBeSent', ({ requestId, loaderId, request }) => {
    if (left.has(loaderId)) return;
    open.set(requestId, { loaderId, url: request.url.split('?')[0] });
    changed = Date.now();
  });
  for (const event of ['responseReceived', 'loadingFinished', 'loadingFailed']) cdp.on('Network.' + event, ended);
  cdp.on('Page.frameNavigated', ({ frame }) => {
    if (frame.parentId) return;
    left.add(shown);
    shown = frame.loaderId;
    left.delete(shown); // Back can show an earlier document again
    for (const [requestId, request] of open) if (request.loaderId !== frame.loaderId) {
      left.add(request.loaderId);
      ended({ requestId });
    }
  });
  await Promise.all([cdp.send('Network.enable'), cdp.send('Page.enable')]);
  page.waitForNetworkIdle = async ({ idleTime = 500, timeout = page.getDefaultTimeout() } = {}) => {
    const start = Date.now();
    while (open.size || Date.now() - Math.max(start, changed) < idleTime) {
      if (Date.now() - start > timeout) {
        const urls = [...open.values()].map(request => request.url);
        throw new Error(`Network not idle after ${timeout} ms. Still open: ${urls.join(', ') || 'none, but new requests kept starting'}`);
      }
      await new Promise(resolve => setTimeout(resolve, 25));
    }
  };
}

// Disposable CI only: authenticate once, then let every browser request use the same cookie.
// Moqui creates a new session for every Basic login; persistent headers race with Quasar requests.
export async function establishSession(page, base, username, password, path = '/apps/zenith') {
  const endpoint = new URL(base);
  if (endpoint.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(endpoint.hostname) || endpoint.port !== '8080') {
    throw new Error('CI browser sessions require the disposable loopback port 8080');
  }
  if (!/^\/(?:q?apps)\/zenith(?:\/[A-Za-z0-9]+)*$/.test(path)) throw new Error('CI session path must stay in Zenith');
  const response = await fetch(base + path, {
    headers: { Authorization: 'Basic ' + Buffer.from(`${username}:${password}`).toString('base64') },
    redirect: 'manual',
  });
  const cookie = response.headers.getSetCookie().find(value => value.startsWith('JSESSIONID='));
  await response.text();
  if (response.status !== 200 || !cookie) throw new Error('One-shot CI login failed to establish an authenticated session');
  const value = cookie.split(';')[0].slice('JSESSIONID='.length);
  if (!value) throw new Error('One-shot CI login returned an empty session cookie');
  await page.setCookie({ name: 'JSESSIONID', value, url: base, path: '/', httpOnly: true });
  await waitOnlyForCurrentPage(page);
  console.log('One-shot authenticated browser session established');
}
