const assert=require('node:assert/strict');
const fs=require('node:fs');
const puppeteer=require('puppeteer');
(async()=>{const browser=await puppeteer.launch({headless:true,args:['--no-sandbox']});try{
 const page=await browser.newPage();
 await page.setContent('<div id="crm-contacts-workspace"><span class="zcw-kind zcw-prospect">Prospect</span></div>');
 await page.addStyleTag({content:fs.readFileSync('component/zenith-erp-app/screen/zenithstatic/css/crm-contacts.css','utf8')});
 const color=await page.$eval('.zcw-prospect',el=>getComputedStyle(el).backgroundColor);
 assert.equal(color,'rgb(255, 243, 220)','Prospect label must retain its warm semantic background');
 console.log('PASS CRM prospect badge has a valid, visible background');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1});
