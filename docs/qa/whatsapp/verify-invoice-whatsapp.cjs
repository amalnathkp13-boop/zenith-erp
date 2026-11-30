// Asserts the invoice WhatsApp button opens a wa.me URL with the normalized number + encoded text.
// Requires a live staging stack (CI staging-acceptance); not runnable standalone.
const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');
(async () => {
  const base = process.env.WA_QA_BASE || 'http://127.0.0.1:8080';
  const browser = await puppeteer.launch({ headless: true,
    executablePath: process.env.WA_QA_CHROME || undefined, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    // ... auth as the disposable QA org, open an EditInvoice for a seeded invoice with a customer phone ...
    const url = process.env.WA_QA_INVOICE_URL || (base + '/apps/zenith/sales/EditInvoice?invoiceId=' + (process.env.WA_QA_INVOICE_ID || ''));
    await page.goto(url, { waitUntil: 'networkidle2' });
    await page.evaluate(() => { window.__opened = null; window.open = (u) => { window.__opened = u; return {}; }; });
    await page.click('.z-wa-btn[data-wa-kind="invoice"]');
    const opened = await page.evaluate(() => window.__opened);
    assert.ok(/^https:\/\/wa\.me\/91\d{10}\?text=/.test(opened), 'opens wa.me with 91-prefixed number: ' + opened);
    assert.ok(decodeURIComponent(opened).includes('Invoice'), 'message mentions Invoice');
    console.log('verify-invoice-whatsapp: PASS');
  } finally { await browser.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
