// Disposable CI only: verify real service writes, DB state and cross-tenant denial.
import assert from 'node:assert/strict';
import { randomBytes, createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import puppeteer from 'puppeteer';
import { establishSession } from './session.mjs';
const base=process.argv[2] || 'http://127.0.0.1:8080';
// Tax-enabled acceptance uses a generated Compose file; resolve the same active stack as the workflow.
const compose=['compose','-f',process.env.COMPOSE || 'docs/infra/ci/docker-compose.staging.yml'];
const db=execFileSync('docker',[...compose,'ps','-q','db'],{encoding:'utf8'}).trim();
assert(db,'Disposable database must exist');
const sql=q=>execFileSync('docker',['exec',db,'psql','-U','moqui','-d','moqui','-At','-c',q],{encoding:'utf8'}).trim();
assert.equal(sql("select count(*) from service_job where job_name in ('zenith_WaBroadcastDispatch','zenith_WaAutomationDispatch','zenith_WaWorkflowDispatch') and paused='N'"),'3');
assert.equal(sql("select count(*) from wa_contact where wa_contact_id in ('CITEST_WA_A','CITEST_WA_B')"),'2');
const apiToken='zenwa_'+randomBytes(32).toString('base64url');
const digest=createHash('sha256').update(apiToken).digest('hex');
sql(`insert into wa_api_key (wa_api_key_id,organization_party_id,label,token_digest,scopes,mcp_writes,expires_at,rate_count) values ('CITEST_WA_KEY','CITEST_ORG_A','CI only','${digest}','contacts:read,conversations:read,messages:read','N',now()+interval '1 hour',0)`);
const browser=await puppeteer.launch({headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
try {
 const page=await browser.newPage();
 await establishSession(page,base,process.env.SMOKE_USER || 'john.doe',process.env.SMOKE_PASS || 'moqui');
 await page.goto(base+'/apps/zenith/Crm/WhatsAppContacts?waContactId=CITEST_WA_A',{waitUntil:'networkidle2'});
 const form=await page.waitForSelector('form[action*="saveProfile"]');
 await form.$eval('[name="tags"]',el=>{el.value='ci-verified, retail';});
 await form.$eval('[name="customFieldsJson"]',el=>{el.value='{"region":"CI-only"}';});
 await Promise.all([page.waitForNavigation({waitUntil:'networkidle2'}),form.$eval('[type="submit"]',el=>el.click())]);
 assert.equal(sql("select tags_json from wa_contact where wa_contact_id='CITEST_WA_A'"),'["ci-verified","retail"]');
 assert.equal(sql("select custom_fields_json from wa_contact where wa_contact_id='CITEST_WA_A'"),'{"region":"CI-only"}');
 assert.equal(sql("select marketing_opt_in from wa_contact where wa_contact_id='CITEST_WA_A'"),'N');
 const forged=await page.evaluate(async () => {
  const form=document.querySelector('form[action*="saveProfile"]');
  const data=new FormData(form); data.set('waContactId','CITEST_WA_B'); data.set('phoneNumber','919000000002'); data.set('tags','forbidden');
  const response=await fetch(form.action,{method:'POST',body:data,credentials:'same-origin'}); return response.status;
 });
 assert([200,400,403].includes(forged));
 assert.equal(sql("select tags_json from wa_contact where wa_contact_id='CITEST_WA_B'"),'[]');
 const edit=await page.waitForSelector('form[action*="saveProfile"]');
 await edit.$eval('[name="phoneNumber"]',el=>{el.value='919000000009';});
 await Promise.all([page.waitForNavigation({waitUntil:'networkidle2'}),edit.$eval('[type="submit"]',el=>el.click())]);
 assert.equal(sql("select phone_number from wa_contact where wa_contact_id='CITEST_WA_A'"),'919000000001');
 for (const surface of ['apps','qapps']) {
  await page.goto(base+`/${surface}/zenith/Crm/WhatsApp`,{waitUntil:'networkidle2'});
  await page.waitForSelector('.zcrm-page');
  await page.waitForFunction(() => document.body.innerText.includes('CITestWhatsAppAlpha'));
  const body=await page.$eval('body',el=>el.innerText);
  assert(body.includes('CITestWhatsAppAlpha'));
  assert(!body.includes('CITestWhatsAppBravo'));
  await page.goto(base+`/${surface}/zenith/Crm/WhatsAppConversation?conversationId=CITEST_WA_THREAD_B`,{waitUntil:'networkidle2'});
  const denied=await page.$eval('body',el=>el.innerText);
  assert(!denied.includes('CITestWhatsAppBravo'));
 }
 // Saving the conversation forms without a change must keep the saved status and consent.
 sql("update wa_conversation set status_id='Pending' where conversation_id='CITEST_WA_THREAD_A'");
 sql("update wa_contact set marketing_opt_in='Y', consent_source='CI form' where wa_contact_id='CITEST_WA_A'");
 for (const transition of ['updateConversation','saveConsent']) {
  await page.goto(base+'/apps/zenith/Crm/WhatsAppConversation?conversationId=CITEST_WA_THREAD_A',{waitUntil:'networkidle2'});
  const saved=await page.waitForSelector(`form[action*="${transition}"]`);
  await Promise.all([page.waitForNavigation({waitUntil:'networkidle2'}),saved.$eval('[type="submit"]',el=>el.click())]);
 }
 assert.equal(sql("select status_id from wa_conversation where conversation_id='CITEST_WA_THREAD_A'"),'Pending');
 assert.equal(sql("select marketing_opt_in||':'||consent_source from wa_contact where wa_contact_id='CITEST_WA_A'"),'Y:CI form');
 sql("update wa_contact set marketing_opt_in='N', consent_source=null, consent_at=null where wa_contact_id='CITEST_WA_A'");
 sql("update wa_conversation set status_id='Open' where conversation_id='CITEST_WA_THREAD_A'");
 assert.equal(sql("select tags_json from wa_contact where wa_contact_id='CITEST_WA_B'"),'[]');
 const invalidWebhook=await fetch(base+'/WhatsAppWebhook',{method:'POST',headers:{'Content-Type':'application/json','X-Hub-Signature-256':'sha256=invalid'},body:JSON.stringify({object:'whatsapp_business_account'})}); assert.equal(invalidWebhook.status,403);
 const unsignedWaha=await fetch(base+'/WahaWebhook',{method:'POST',headers:{'Content-Type':'application/json','X-Webhook-Hmac':'0'.repeat(128)},body:JSON.stringify({event:'message'})}); assert.equal(unsignedWaha.status,403);
 const noKey=await fetch(base+'/WaApi/me'); assert.equal(noKey.status,401);
 const headers={Authorization:'Bearer '+apiToken};
 const api=await fetch(base+'/WaApi/contacts',{headers}); assert.equal(api.status,200);
 const listing=await api.json(); assert(listing.data.some(r=>r.waContactId==='CITEST_WA_A')); assert(!listing.data.some(r=>r.waContactId==='CITEST_WA_B'));
 const foreign=await fetch(base+'/WaApi/contacts?id=CITEST_WA_B',{headers}); assert.equal(foreign.status,404);
 const mcp=await fetch(base+'/WaMcp',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/list'})}); assert.equal(mcp.status,200);
 const tools=(await mcp.json()).result.tools; assert(tools.some(t=>t.name==='list_contacts')); assert(!tools.some(t=>t.name==='send_message'));
 sql("update wa_api_key set revoked_at=now() where wa_api_key_id='CITEST_WA_KEY'");
 const revoked=await fetch(base+'/WaApi/me',{headers}); assert.equal(revoked.status,401);
 console.log('REST/MCP: real HTTP routing, authorization, scoped reads and revocation PASS');
 console.log('WhatsApp: persisted tags/custom fields, consent unchanged, both surfaces tenant isolation PASS');
} finally {
 await browser.close();
 sql("delete from wa_api_key where wa_api_key_id='CITEST_WA_KEY' and organization_party_id='CITEST_ORG_A'");
 // Exact fixture IDs only; the full ephemeral stack is removed by workflow teardown.
 sql("update wa_contact set tags_json='[]', custom_fields_json='{}' where wa_contact_id='CITEST_WA_A' and organization_party_id='CITEST_ORG_A'");
}
