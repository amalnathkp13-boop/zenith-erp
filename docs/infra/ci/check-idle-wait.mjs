// Self-contained check of waitOnlyForCurrentPage() in session.mjs. Needs only Puppeteer: node docs/infra/ci/check-idle-wait.mjs
import assert from 'node:assert/strict';
import http from 'node:http';
import puppeteer from 'puppeteer';
import { waitOnlyForCurrentPage } from './session.mjs';

// Chrome freezes the page being left (its Back cache), so it never reports the end of that page's open request.
// ERP pages lose a request in another way, too rare to repeat on demand, but the wait sees the same thing: no end.
let background; // the unanswered background request of the page being left
let delay; // ms between the start of the next page and that answer
const delays = [3, 6, 12, 25, 40, 60];
const html = body => `<!doctype html><link rel="icon" href="data:,">${body}`;
const server = http.createServer((request, response) => {
  if (request.url === '/first') return response.setHeader('cache-control', 'no-store').end(html('<a href="/second">Next</a><script>fetch("/background")</script>'));
  if (request.url === '/background') { background = response; return; }
  if (request.url === '/second') {
    response.end(html('<p>Second page</p>'));
    setTimeout(() => background.end('{}'), delay);
    return;
  }
  if (request.url === '/slow') return setTimeout(() => response.end('{}'), 700);
  if (!request.url.startsWith('/never')) response.writeHead(404).end();
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = 'http://127.0.0.1:' + server.address().port;
const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
async function leaveWhileBusy(fixed) {
  const page = await browser.newPage();
  if (fixed) await waitOnlyForCurrentPage(page);
  await page.goto(base + '/first');
  await Promise.all([page.waitForNavigation(), page.click('a')]);
  return page;
}
try {
  let stuck = 0;
  for (delay of delays) {
    const plain = await leaveWhileBusy(false);
    await plain.waitForNetworkIdle({ idleTime: 200, timeout: 1500 }).catch(() => { stuck++; });
    await plain.close();
  }
  console.log(`Puppeteer's own wait hung after ${stuck} of ${delays.length} page changes`);
  assert(stuck > 0, 'The browser lost no request, so this run proves nothing about the shared wait');

  let page;
  for (delay of delays) {
    await page?.close();
    page = await leaveWhileBusy(true);
    await page.waitForNetworkIdle({ idleTime: 200, timeout: 1500 });
  }
  console.log(`PASS: the shared wait hung after 0 of ${delays.length} page changes`);

  const start = Date.now();
  await page.evaluate(() => { fetch('/slow'); });
  await page.waitForNetworkIdle({ idleTime: 200, timeout: 5000 });
  assert(Date.now() - start >= 900, 'The wait must cover the slow request and the quiet time after it');
  console.log('PASS: a request of the current page is still waited for');

  await page.evaluate(() => { fetch('/never?private=value').catch(() => {}); });
  await assert.rejects(page.waitForNetworkIdle({ idleTime: 200, timeout: 1500 }),
    error => error.message.includes(base + '/never') && !error.message.includes('private'));
  console.log('PASS: a timeout names the open request without its query');
} finally {
  await browser.close();
  server.closeAllConnections();
  server.close();
}
