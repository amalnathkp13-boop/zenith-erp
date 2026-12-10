// Read-only page coverage; no connection, campaign or message is enabled/sent.
import puppeteer from 'puppeteer';
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {establishSession} from '../../infra/ci/session.mjs';
assert.equal(process.env.CRM_AUDIT_DISPOSABLE,'1');
const out=process.env.CRM_AUDIT_OUT||'/tmp/crm-audit-pages';mkdirSync(out,{recursive:true});
const screens=['Dashboard','Leads','Pipeline','FollowUps','Activities','Contacts','SourcesCampaigns','Segments','Reports','Workflows','ImportLeads','CrmSettings','Pipelines','Targets','WhatsApp','WhatsAppSettings','WhatsAppContacts','WhatsAppBroadcasts','WhatsAppAutomations','WhatsAppInsights','WhatsAppWorkflows','WhatsAppKnowledge','WaApiKeys'];
const browser=await puppeteer.launch({headless:true,args:['--no-sandbox']});const results=[],pending=new Map();let current,page;
try{
 page=await browser.newPage();
 page.on('request',request=>pending.set(request,Date.now()));
 for(const event of ['requestfinished','requestfailed'])page.on(event,request=>pending.delete(request));
 await establishSession(page,'http://127.0.0.1:8080','john.doe','moqui');
 for(const surface of ['apps','qapps'])for(const width of [1440,390])for(const screen of screens){
  current={surface,width,screen};
  await page.setViewport({width,height:1000});
  const r=await page.goto(`http://127.0.0.1:8080/${surface}/zenith/Crm/${screen}`,{waitUntil:'networkidle2',timeout:60000});
  await page.waitForSelector('.zcrm-page',{timeout:60000});
  await page.waitForFunction(()=>document.querySelector('.zcrm-page')?.innerText.trim().length>0,{timeout:60000});
  await page.waitForNetworkIdle({idleTime:500,timeout:30000});
  const state=await page.$eval('.zcrm-page',root=>({text:root.innerText,width:root.clientWidth,scroll:root.scrollWidth,right:root.getBoundingClientRect().right,viewport:innerWidth}));
  const ok=r.status()===200&&state.text.trim().length>0&&!/Error rendering|Template Error|FTL stack trace|ScreenRenderException/.test(state.text)&&state.scroll<=state.width+2&&state.right<=state.viewport+2;
  results.push({surface,width,screen,ok,status:r.status(),contentWidth:state.width,scrollWidth:state.scroll});
  if(!ok){await page.screenshot({path:`${out}/${surface}-${screen}-${width}-failure.png`});console.error('FAIL',results.at(-1));}
 }
 writeFileSync(out+'/pages.json',JSON.stringify(results,null,2));
 assert.equal(results.filter(r=>!r.ok).length,0,'CRM pages must render without errors or page-level horizontal overflow');
 console.log('PASS',results.length,'CRM page, shell and viewport combinations');
}catch(error){
 console.error('CRM page audit stopped',current,'unfinished requests:',[...pending].map(([request,start])=>({url:request.url(),type:request.resourceType(),elapsedMs:Date.now()-start})));
 writeFileSync(out+'/pages.json',JSON.stringify({completed:results,failed:current,error:error.message},null,2));
 if(page)await page.screenshot({path:out+'/page-audit-stopped.png'}).catch(()=>{});
 throw error;
}finally{await browser.close();}
