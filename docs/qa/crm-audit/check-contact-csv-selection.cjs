const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const puppeteer = require('puppeteer');

(async () => {
  const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    await page.setContent(`<main id="crm-contacts-workspace"><section id="CrmContactImport">
      <input type="file" data-zcw-csv><span data-zcw-csv-feedback></span>
      <form id="preview" novalidate><textarea name="csvContent"></textarea><textarea name="csvMapping"></textarea></form>
      <div id="CrmContactCsvResults"><p>Previous preview</p><form id="commit"><button>Confirm import</button></form></div>
      </section></main>`);
    await page.addScriptTag({path: resolve('component/zenith-erp-app/screen/zenithstatic/js/crm-contacts.js')});
    await page.evaluate(() => {
      window.previews = [];
      document.querySelector('#preview').addEventListener('submit', event => {
        event.preventDefault();
        window.previews.push(event.target.elements.csvContent.value);
      });
      window.choose = file => {
        const transfer = new DataTransfer();
        transfer.items.add(file);
        const picker = document.querySelector('[data-zcw-csv]');
        picker.files = transfer.files;
        picker.dispatchEvent(new Event('change', {bubbles: true}));
      };
      window.choose(new File(['name\nFirst'], 'first.csv'));
    });
    await page.waitForFunction(() => document.querySelector('[name=csvContent]').value === 'name\nFirst');
    await page.evaluate(() => {
      window.choose(new File(['x'.repeat(100001)], 'oversize.csv'));
      document.querySelector('#preview').requestSubmit();
    });
    assert.deepEqual(await page.evaluate(() => window.previews), [], 'Rejected file must never submit the previous file');
    assert.equal(await page.$eval('#commit', el => el.getClientRects().length), 0, 'Old confirmation must be unavailable after a new selection');
    const mappingInvalidates = await page.evaluate(() => {
      const results = document.querySelector('#CrmContactCsvResults');
      results.hidden = false;
      const mapping = document.querySelector('[name=csvMapping]');
      mapping.value = '{}';
      mapping.dispatchEvent(new Event('input', {bubbles:true}));
      let committed = false;
      const commit = document.querySelector('#commit');
      commit.addEventListener('submit', e => { e.preventDefault(); committed = true; });
      commit.requestSubmit();
      return results.hidden && !committed;
    });
    assert(mappingInvalidates, 'Changing the mapping must also require a new preview');
    const outcome = await page.evaluate(async () => {
      const area = document.querySelector('[name=csvContent]');
      const preview = document.querySelector('#preview');
      const pending = {};
      File.prototype.text = function () { return new Promise((resolve, reject) => { pending[this.name] = {resolve, reject}; }); };
      window.choose(new File(['A'], 'a.csv'));
      preview.requestSubmit();
      window.choose(new File(['B'], 'b.csv'));
      pending['b.csv'].resolve('B'); await Promise.resolve();
      pending['a.csv'].resolve('A'); await Promise.resolve();
      preview.requestSubmit();
      window.choose(new File(['bad'], 'bad.csv'));
      pending['bad.csv'].reject(new Error('Unavailable')); await Promise.resolve();
      preview.requestSubmit();
      window.choose(new File(['C'], 'c.csv'));
      area.value = 'pasted CSV'; area.dispatchEvent(new Event('input', {bubbles:true}));
      pending['c.csv'].resolve('C'); await Promise.resolve();
      preview.requestSubmit();
      return window.previews;
    });
    assert.deepEqual(outcome, ['B', 'pasted CSV'], 'Only the latest successful selection or manual edit may be previewed');
    console.log('PASS contact CSV replacement, size limit, stale confirmation, pending/failed reads and manual paste');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
