// Asserts the quotation WhatsApp button opens a wa.me URL with the normalized number + encoded text.
// Requires a live staging stack (CI staging-acceptance); not runnable standalone.
const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');
(async () => {
  const base = process.env.WA_QA_BASE || 'http://127.0.0.1:8080';
  const browser = await puppeteer.launch({ headless: true,
    executablePath: process.env.WA_QA_CHROME || undefined, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    // ... auth as the disposable QA org, open an EditQuotation for a seeded quotation with a customer phone ...
    const url = process.env.WA_QA_QUOTE_URL || (base + '/apps/zenith/sales/EditQuotation?orderId=' + (process.env.WA_QA_QUOTE_ID || ''));
    await page.goto(url, { waitUntil: 'networkidle2' });
    await page.evaluate(() => { window.__opened = null; window.open = (u) => { window.__opened = u; return {}; }; });
    await page.click('.z-wa-btn[data-wa-kind="quote"]');
    const opened = await page.evaluate(() => window.__opened);
    assert.ok(/^https:\/\/wa\.me\/91\d{10}\?text=/.test(opened), 'opens wa.me with 91-prefixed number: ' + opened);
    assert.ok(decodeURIComponent(opened).includes("Quotation"), "message mentions Quotation");
    console.log('verify-quote-whatsapp: PASS');
  } finally { await browser.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
