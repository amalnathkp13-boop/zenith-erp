import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
const require=createRequire(process.env.GSTIN_QA_MODULES ? path.join(process.env.GSTIN_QA_MODULES,'package.json') : import.meta.url);
const puppeteer=require('puppeteer');
const asset='component/zenith-erp-app/screen/zenithstatic/js/gstin-autofill.js';
assert.ok(fs.existsSync(asset),'GSTIN client implementation missing');
let delay=0,calls=0,response;
const record=()=>({code:'FOUND',gstin:'33AAACC1206D1ZN',legalName:'QA Legal Company',tradeName:'QA Shop',panNumber:'AAACC1206D',gstStatus:'Active',active:true,address:'QA registered address',source:'gstinapi.in',checkedAt:'2026-12-07T00:00:00Z'});
response=record();
const server=http.createServer(async(req,res)=>{
 if(req.url.endsWith('/lookupGstin')) {
  calls++;let payload='';for await(const part of req)payload+=part;
  const params=new URLSearchParams(payload);assert.equal(params.get('moquiSessionToken'),'qa-csrf');
  const snapshot=structuredClone(response);await new Promise(resolve=>setTimeout(resolve,delay));
  res.setHeader('Content-Type','application/json');res.end(JSON.stringify({lookup:snapshot}));return;
 }
 res.setHeader('Content-Type','text/html');
 const quasar=req.url.startsWith('/qapps');
 res.end(`<meta name="viewport" content="width=device-width,initial-scale=1">${quasar ? '<script>window.moqui={webrootVue:{moquiSessionToken:"qa-csrf"}}</script>' : ''}<form ${quasar ? '' : 'action="'+req.url+'/createOrganization"'} id="NewOrgForm">${quasar ? '' : '<input type="hidden" name="moquiSessionToken" value="qa-csrf">'}<label>Business Name<input name="organizationName"></label><label>GSTIN<input name="gstin"></label><label>PAN<input name="panNumber"></label><button type="submit">Save customer</button></form>${quasar ? '<script>document.querySelector("[name=gstin]").addEventListener("input",event=>event.stopPropagation())</script>' : ''}`);
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const browser=await puppeteer.launch({headless:true,args:['--no-sandbox'],executablePath:process.env.GSTIN_QA_CHROME});
const page=await browser.newPage();page.setDefaultTimeout(5000);page.on('pageerror',error=>console.error('PAGE ERROR',error.message));const base='http://127.0.0.1:'+server.address().port;
let cases=0;
const check=async(name,run)=>{await run();cases++;console.log('PASS '+name);};
const open=async(shell='apps')=>{await page.goto(base+`/${shell}/zenith/Contacts/Customers`);await page.addScriptTag({path:asset});await page.focus('[name=gstin]');};
const enter=async(number='33AAACC1206D1ZN')=>page.$eval('[name=gstin]',(field,value)=>{field.value=value;field.dispatchEvent(new Event('input',{bubbles:true}));},number);
const field=async(name)=>page.$eval(`[name=${name}]`,input=>input.value);
const finished=()=>page.waitForFunction(()=>document.querySelector('[data-gstin-result]')?.textContent.includes('QA Legal Company'));
try {
 for(const shell of ['apps','qapps'])await check(`${shell}: complete GSTIN fills empty name and PAN; review remains visible`,async()=>{
  await open(shell);await enter();await finished();assert.equal(await field('organizationName'),'QA Legal Company');assert.equal(await field('panNumber'),'AAACC1206D');
  assert.ok(await page.$eval('[data-gstin-result]',el=>el.textContent.includes('QA registered address')));
 });
 await check('partial and invalid-format numbers do not call provider',async()=>{
  await open();const before=calls;await enter('33AAAA');await new Promise(r=>setTimeout(r,500));assert.equal(calls,before);
  await enter('33!!!!!!!!!!!!!');await new Promise(r=>setTimeout(r,500));assert.equal(calls,before);
 });
 await check('manual name and PAN preserved; explicit Apply replaces name',async()=>{
  await open();await page.type('[name=organizationName]','My custom name');await page.type('[name=panNumber]','MANUAL');await enter();await finished();
  assert.equal(await field('organizationName'),'My custom name');assert.equal(await field('panNumber'),'MANUAL');
  await page.click('[data-gstin-apply=legal]');assert.equal(await field('organizationName'),'QA Legal Company');assert.equal(await field('panNumber'),'MANUAL');
 });
 await check('late response cannot overwrite edits made during lookup',async()=>{
  await open();delay=500;await enter();await new Promise(r=>setTimeout(r,400));await page.type('[name=organizationName]','Typed while waiting');await finished();
  assert.equal(await field('organizationName'),'Typed while waiting');delay=0;
 });
 await check('changing GSTIN while in flight discards old result and generated values',async()=>{
  await open();delay=500;await enter();await new Promise(r=>setTimeout(r,400));await enter('33');await new Promise(r=>setTimeout(r,700));
  assert.equal(await field('organizationName'),'');assert.equal(await field('panNumber'),'');assert.equal(await page.$('[data-gstin-apply]'),null);delay=0;
 });
 await check('changing GSTIN clears only untouched autofill; manual edits survive',async()=>{
  await open();await enter();await finished();await page.$eval('[name=organizationName]',e=>{e.value='Owner edit';e.dispatchEvent(new Event('input',{bubbles:true}));});await enter('34');
  assert.equal(await field('organizationName'),'Owner edit');assert.equal(await field('panNumber'),'');
 });
 await check('inactive response does not apply values',async()=>{
  await open();response={...record(),active:false,gstStatus:'Cancelled'};await enter();await finished();assert.equal(await field('organizationName'),'');assert.equal(await page.$('[data-gstin-apply]'),null);response=record();
 });
 await check('not configured and network errors leave manual save available',async()=>{
  await open();response={code:'NOT_CONFIGURED',message:'Enter the details manually.'};await enter();await page.waitForFunction(()=>document.body.textContent.includes('Enter the details manually.'));
  assert.equal(await page.$eval('button[type=submit]',b=>b.disabled),false);await page.type('[name=organizationName]','Manual Company');assert.equal(await field('organizationName'),'Manual Company');response=record();
 });
 await check('upstream text is rendered as text; long company name is not truncated into save field',async()=>{
  await open();response={...record(),legalName:'<img src=x onerror="window.qaXss=true">',address:'<script>window.qaXss=true</script>'};await enter();await page.waitForFunction(()=>document.querySelector('[data-gstin-result]')?.textContent.includes('<img'));
  assert.equal(await page.evaluate(()=>window.qaXss),undefined);assert.equal(await page.$('[data-gstin-result] img'),null);
  response={...record(),legalName:'L'.repeat(121)};await open();await enter();await page.waitForFunction(()=>document.querySelector('[data-gstin-result]')?.textContent.includes('LLL'));
  assert.equal(await field('organizationName'),'');assert.equal(await page.$('[data-gstin-apply=legal]'),null);response=record();
 });
 await check('repeated script bootstrap adds only one enhancement and one request',async()=>{
  await open();await page.addScriptTag({path:asset});const before=calls;await enter();await finished();assert.equal(calls,before+1);assert.equal((await page.$$('[data-gstin-panel]')).length,1);
 });
 console.log(`GSTIN client regression passed ${cases} cases`);
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
