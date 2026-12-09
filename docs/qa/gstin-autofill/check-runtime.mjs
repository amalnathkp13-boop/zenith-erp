// Disposable staging only. Verify real Moqui form/model/CSRF behavior without paid API calls or writes.
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { establishSession } from '../../infra/ci/session.mjs';
const require=createRequire(process.env.GSTIN_QA_MODULES ? path.join(process.env.GSTIN_QA_MODULES,'package.json') : import.meta.url);
const puppeteer=require('puppeteer');
assert.equal(process.env.GSTIN_QA_DISPOSABLE,'1');
const base='http://127.0.0.1:8080';
const browser=await puppeteer.launch({headless:true,args:['--no-sandbox'],executablePath:process.env.GSTIN_QA_CHROME});
const page=await browser.newPage();page.setDefaultTimeout(20000);
const record={code:'FOUND',gstin:'33AAACC1206D1ZN',legalName:'QA Runtime Company',tradeName:'QA Runtime Shop',
  panNumber:'AAACC1206D',gstStatus:'Active',active:true,address:'QA registered address',source:'qa-loopback',checkedAt:'2026-12-07T00:00:00Z'};
let intercept=false,requests=0,cases=0;
try {
 await establishSession(page,base,process.env.GSTIN_QA_USER || 'john.doe',process.env.GSTIN_QA_PASSWORD || 'moqui','/apps/zenith/Contacts/Customers');
 await page.setRequestInterception(true);
 page.on('request',async request=>{
  const url=new URL(request.url());
  if(url.origin===base && /\/Contacts\/(Customers|Vendors|FindContact|ContactsDashboard)\/(startGstinLookup|lookupGstin)$/.test(url.pathname) && request.method()==='POST' && intercept){
   const body=new URLSearchParams(request.postData());
   assert.ok(body.get('moquiSessionToken'),'native renderer must supply its actual session token');
   assert.equal(body.get('gstin'),record.gstin);
   assert.equal(body.has('organizationPartyId'),false);
   requests++;
   const result=url.pathname.endsWith('/startGstinLookup')?{code:'CAPTCHA',gstin:record.gstin,challengeId:'qa-runtime-challenge',message:'QA CAPTCHA',image:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jY1sAAAAASUVORK5CYII='}:record;
   if(url.pathname.endsWith('/lookupGstin'))assert.equal(body.get('captcha'),'ABC123');
   await request.respond({status:200,contentType:'application/json',body:JSON.stringify({lookup:result})});
  } else await request.continue();
 });
 for(const shell of ['apps','qapps'])for(const view of ['Customers','Vendors','FindContact','ContactsDashboard']){
  await page.goto(`${base}/${shell}/zenith/Contacts/${view}`,{waitUntil:'networkidle0'});
  await page.waitForFunction(()=>window.__zenithGstinAutofill);
  if(view==='ContactsDashboard'){
   assert.equal(await page.$('#NewOrgDashForm'),null,'Removed dashboard directory-action widget stays removed');
   assert.equal(await page.$$eval('button',els=>els.some(el=>/Add Company$/.test(el.textContent.trim())&&el.getBoundingClientRect().width>0)),false);
   console.log(`PASS real ${shell}/ContactsDashboard: retired company shortcut remains removed`);continue;
  }
  const directory=view!=='ContactsDashboard';
  if(directory)await page.click('#zcd-newContact');
  await page.waitForFunction(()=>[...document.querySelectorAll('button')].some(el=>/Add Company$/.test(el.textContent.trim())&&el.getBoundingClientRect().width>0));
  await page.evaluate(()=>[...document.querySelectorAll('button')].find(el=>/Add Company$/.test(el.textContent.trim())&&el.getBoundingClientRect().width>0).click());
  const selector=directory?'#zcd-createForm':'#NewOrgDashForm';
  await page.waitForSelector(selector+' [name=gstin]',{visible:true});
  // Quasar focuses the first field in the dialog's animated onShow callback.
  await new Promise(resolve=>setTimeout(resolve,700));
  // Prove the real endpoint accepts this renderer's token and fails open to manual entry when unset.
  intercept=false;
  const actual=await page.evaluate(async()=>{
   const token=document.querySelector('form [name=moquiSessionToken]')?.value || window.moqui?.webrootVue?.moquiSessionToken;
   const r=await fetch(location.pathname+'/startGstinLookup',{method:'POST',credentials:'same-origin',
    headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({gstin:'invalid',moquiSessionToken:token})});
   return {status:r.status,data:await r.json()};
  });
  assert.equal(actual.status,200);
  assert.equal(actual.data.lookup.code,'INVALID');
  intercept=true;
  await page.type(selector+' [name=gstin]',record.gstin,{delay:10});
  await page.waitForSelector(selector+' [data-gstin-captcha]');
  await page.type(selector+' [data-gstin-captcha]','ABC123');await page.click(selector+' [data-gstin-verify]');
  await page.waitForFunction(s=>document.querySelector(s+' [data-gstin-result]')?.textContent.includes('QA Runtime Company'),{},selector);
  const values=await page.$eval(selector,form=>{
   let vm=form.__vue__;while(vm&&vm.$options.name!=='mForm')vm=vm.$parent;
   return {name:form.querySelector('[name=organizationName]').value,pan:form.querySelector('[name=panNumber],[name=pan]').value,
    payload:form.id==='zcd-createForm'?Object.fromEntries(new FormData(form)):null,
    model:vm?{name:vm.fields.organizationName,pan:vm.fields.panNumber,gstin:vm.fields.gstin}:null};
  });
  assert.equal(values.name,record.legalName);assert.equal(values.pan,record.panNumber);
  if(directory){
   assert.equal(values.payload.organizationName,record.legalName);assert.equal(values.payload.pan,record.panNumber);
   assert.equal(values.payload.gstin,record.gstin);assert.equal(values.payload.profileType,'Organization');
   assert.ok(values.payload.moquiSessionToken,'native directory form carries its real session token');
  }else if(shell==='qapps')assert.deepEqual(values.model,{name:record.legalName,pan:record.panNumber,gstin:record.gstin});
  cases++;console.log(`PASS real ${shell}/${view}: authorized endpoint/manual fallback, human CAPTCHA, autofill and native model`);
 }
 assert.equal(requests,12);
 console.log(`Free GST CAPTCHA real-renderer regression passed ${cases} entry forms; no contacts saved`);
} finally {await browser.close();}
