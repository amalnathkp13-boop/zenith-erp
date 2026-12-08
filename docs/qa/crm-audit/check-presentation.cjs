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
 // Quasar leaves a portalled menu above the next control during its closing animation.
 // Exercise actual browser hit-testing: open options stay clickable; dismissed options do not swallow the next click.
 await page.setContent('<div class="q-dialog"><div class="zcrm-entry-form"><button id="confirm" style="position:fixed;left:40px;top:40px;width:200px;height:44px">Confirm conversion</button></div></div><div class="q-menu" style="position:fixed;left:40px;top:40px;width:200px;height:44px;z-index:6000;background:white">Yes</div>');
 await page.addStyleTag({content:fs.readFileSync('component/zenith-erp-app/screen/zenithstatic/css/crm-forms.css','utf8')});
 await page.evaluate(()=>{window.confirmClicks=0;window.optionClicks=0;document.querySelector('#confirm').onclick=()=>window.confirmClicks++;document.querySelector('.q-menu').onclick=()=>window.optionClicks++;});
 await page.mouse.click(100,60);
 assert.equal(await page.evaluate(()=>window.optionClicks),1,'An open option must receive clicks');
 assert.equal(await page.evaluate(()=>window.confirmClicks),0,'The active menu keeps normal selection behavior');
 await page.$eval('.q-menu',el=>el.classList.add('q-transition--fade-leave-active'));
 await page.mouse.click(100,60);
 assert.equal(await page.evaluate(()=>window.confirmClicks),1,'A fading menu must not swallow the immediately following Confirm click');
 console.log('PASS CRM dropdown close animation preserves the next action click');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1});
