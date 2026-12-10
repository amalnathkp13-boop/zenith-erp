// Browser-only checks: no ERP, customer messages or database writes.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright');
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.POS_QA_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 try {
  const page=await browser.newPage({acceptDownloads:true});
  for(const grid of [false,true]) {
   const table=grid
    ? '<div class="q-table"><div class="thead"><div class="tr"><div class="th">Customer</div><div class="th">Total</div></div></div><div class="tbody"><div class="tr"><div class="td">=1+1 "quoted"\nதமிழ்</div><div class="td">200.00</div></div></div></div>'
    : '<table><thead><tr><th>Customer</th><th>Total</th></tr></thead><tbody><tr><td>=1+1 "quoted"\nதமிழ்</td><td>200.00</td></tr></tbody></table>';
   await page.setContent('<section class="pos-session-transactions"><button class="pos-session-export">Export CSV</button>'+table+'</section><button class="pos-session-print">Print summary</button>');
   await page.addScriptTag({path:path.resolve(__dirname,'../../../component/zenith-erp-app/screen/zenithstatic/js/zenith-report-tools.js')});
   await page.addScriptTag({path:path.resolve(__dirname,'../../../component/zenith-erp-app/screen/zenithstatic/js/pos-session-pages.js')});
   const pending=page.waitForEvent('download');await page.locator('.pos-session-export').click();
   const csv=fs.readFileSync(await (await pending).path(),'utf8');
   assert(csv.includes('"Customer","Total"'));
   assert(csv.includes('"\'=1+1 ""quoted""'));
   assert(csv.includes('தமிழ்'));assert(csv.includes('"200.00"'));
   await page.evaluate(()=>{window.sessionPrints=0;window.print=()=>window.sessionPrints++;});
   await page.locator('.pos-session-print').click();assert.equal(await page.evaluate(()=>window.sessionPrints),1);
  }
  console.log('PASS session CSV on both table renderers: formula protection, quotes, Unicode, amounts and print action');
 } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
