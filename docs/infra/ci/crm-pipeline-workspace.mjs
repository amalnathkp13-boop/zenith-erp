// Disposable localhost:8080 + tmpfs database ONLY. Self-seeds and cleans exact/captured fixture IDs.
// CRM_LEADS_DISPOSABLE=1 CRM_LEADS_DB_CONTAINER=<db> node docs/infra/ci/crm-pipeline-workspace.mjs
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import puppeteer from 'puppeteer';
import {establishSession} from './session.mjs';

const base=(process.env.CRM_LEADS_URL || process.argv[2] || 'http://localhost:8080').replace(/\/+$/,'');
const url=new URL(base);
assert(url.protocol==='http:' && ['localhost','127.0.0.1'].includes(url.hostname) && url.port==='8080' && url.pathname==='/','Disposable loopback8080 only');
assert.equal(process.env.CRM_LEADS_DISPOSABLE,'1');
const db=process.env.CRM_LEADS_DB_CONTAINER; assert(db,'Explicit disposable database required');
const info=JSON.parse(execFileSync('docker',['inspect',db],{encoding:'utf8'}))[0];
assert(info.Mounts.some(m=>m.Type==='tmpfs'&&m.Destination==='/var/lib/postgresql/data') || Object.hasOwn(info.HostConfig.Tmpfs || {},'/var/lib/postgresql/data'),'Database must use tmpfs');
const sql=text=>execFileSync('docker',['exec','-i',db,'psql','-X','-U','moqui','-d','moqui','-v','ON_ERROR_STOP=1','-At'],{input:text,encoding:'utf8'}).trim();
const q=value=>"'"+String(value).replaceAll("'","''")+"'";
const list=values=>values.length?values.map(q).join(','):"'__NO_CAPTURED_ID__'";
const json=query=>JSON.parse(sql(`SELECT coalesce(json_agg(t),'[]'::json) FROM (${query}) t;`));
assert.equal(sql("SELECT count(*) FROM party WHERE party_id IN ('CITEST_ORG_A','CITEST_ORG_B');"),'2');
assert.equal(sql("SELECT count(*) FROM lead WHERE lead_id IN ('CITEST_PW_QUAL_APPS','CITEST_PW_QUAL_QAPPS');"),'0','Fixture collision');
const day=sql("SELECT (now() AT TIME ZONE coalesce((SELECT time_zone FROM user_account WHERE username='john.doe'),'UTC'))::date::text;");
const nextDay=sql("SELECT ((now() AT TIME ZONE coalesce((SELECT time_zone FROM user_account WHERE username='john.doe'),'UTC'))::date+1)::text;");
const future=sql("SELECT ((now() AT TIME ZONE coalesce((SELECT time_zone FROM user_account WHERE username='john.doe'),'UTC'))::date+7)::text;");
const legacyDay=sql("SELECT ((now() AT TIME ZONE coalesce((SELECT time_zone FROM user_account WHERE username='john.doe'),'UTC'))::date+8)::text;");
const midnightUtc=date=>sql(`SELECT to_char((${q(date)}::timestamp AT TIME ZONE coalesce((SELECT time_zone FROM user_account WHERE username='john.doe'),'UTC')) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS');`);
const evidence=process.env.CRM_PIPELINE_ARTIFACT_DIR || '/tmp/crm-pipeline-workspace-evidence'; mkdirSync(evidence,{recursive:true});
const fixtureLeads=['CITEST_PW_QUAL_APPS','CITEST_PW_QUAL_QAPPS','CITEST_PW_QUAL_FALLBACK','CITEST_PW_QUAL_CUSTOM','CITEST_PW_NEW','CITEST_PW_FOREIGN'];
const fixtureOpps=['CITEST_PW_TODAY','CITEST_PW_FUTURE','CITEST_PW_WON','CITEST_PW_LOST','CITEST_PW_FOREIGN_OPP','CITEST_PW_CUSTOM_OPP','CITEST_PW_FOREIGN_CUSTOM_OPP','CITEST_PW_PERSON_OPP'];
const generatedOpps=new Set(),customers=new Set(),activities=new Set(),checks=[],errors=[];
let browser,page,seeded=false;
const pass=name=>{checks.push(name);console.log('PASS: '+name);};
const phase=name=>console.log('CHECK: '+name);
function capture(){
 for(const row of json(`SELECT sales_opportunity_id FROM sales_opportunity WHERE organization_party_id='CITEST_ORG_A' AND (lead_id IN (${list(fixtureLeads)}) OR opportunity_name IN ('CITEST PW apps handoff','CITEST PW qapps handoff','CITEST PW apps direct extra','CITEST PW qapps direct extra','CITEST PW apps custom extra','CITEST PW qapps custom extra'))`))generatedOpps.add(row.sales_opportunity_id);
 for(const row of json(`SELECT converted_party_id FROM lead WHERE lead_id IN (${list(fixtureLeads)})`))if(row.converted_party_id)customers.add(row.converted_party_id);
 for(const row of json(`SELECT activity_id FROM crm_activity WHERE sales_opportunity_id IN (${list([...fixtureOpps,...generatedOpps])}) OR lead_id IN (${list(fixtureLeads)})`))activities.add(row.activity_id);
}
function cleanup(){
 capture();const opps=list([...fixtureOpps,...generatedOpps]),partyIds=list([...customers]);
 const mechs=json(`SELECT contact_mech_id FROM party_contact_mech WHERE party_id IN (${partyIds})`).map(x=>x.contact_mech_id);
 const notifications=json(`SELECT notification_message_id FROM notification_message WHERE topic='CrmAssignment' AND sub_topic='CITEST_ORG_A' AND message_json::jsonb->>'recordId' IN (${opps},${list(fixtureLeads)},${list([...activities])})`).map(x=>x.notification_message_id);
 sql(`BEGIN;
 DELETE FROM notification_message_user WHERE notification_message_id IN (${list(notifications)});
 DELETE FROM notification_message WHERE notification_message_id IN (${list(notifications)});
 DELETE FROM activity_submission WHERE activity_id IN (${list([...activities])});
 DELETE FROM crm_activity WHERE activity_id IN (${list([...activities])});
 DELETE FROM crm_audit_event WHERE record_id IN (${opps},${list(fixtureLeads)},${partyIds},${list([...activities])});
 DELETE FROM sales_opportunity_competitor WHERE sales_opportunity_id IN (${opps});
 UPDATE lead SET converted_opportunity_id=NULL,converted_party_id=NULL WHERE lead_id IN (${list(fixtureLeads)});
 DELETE FROM sales_opportunity WHERE sales_opportunity_id IN (${list([...generatedOpps])});
 DELETE FROM party_contact_mech WHERE party_id IN (${partyIds});
 DELETE FROM telecom_number WHERE contact_mech_id IN (${list(mechs)});
 DELETE FROM postal_address WHERE contact_mech_id IN (${list(mechs)});
 DELETE FROM contact_mech WHERE contact_mech_id IN (${list(mechs)});
 DELETE FROM party_relationship WHERE from_party_id IN (${partyIds}) OR to_party_id IN (${partyIds});
 DELETE FROM party_identification WHERE party_id IN (${partyIds});
 DELETE FROM party_role WHERE party_id IN (${partyIds});
 DELETE FROM organization WHERE party_id IN (${partyIds}); DELETE FROM person WHERE party_id IN (${partyIds}); DELETE FROM party WHERE party_id IN (${partyIds});
 COMMIT;`);
 sql(readFileSync(new URL('./seed/crm-pipeline-workspace-cleanup.sql',import.meta.url),'utf8'));
 assert.equal(sql(`SELECT count(*) FROM sales_opportunity WHERE sales_opportunity_id IN (${opps});`),'0');
 assert.equal(sql(`SELECT count(*) FROM lead WHERE lead_id IN (${list(fixtureLeads)});`),'0');
 writeFileSync(evidence+'/cleanup.json',JSON.stringify({clean:true,generatedOpps:[...generatedOpps],customers:[...customers],activities:[...activities]},null,2));
}
try{
 phase('installing Pipeline exact-ID fixtures');sql(readFileSync(new URL('./seed/crm-pipeline-workspace.sql',import.meta.url),'utf8'));seeded=true;
 browser=await puppeteer.launch({headless:'new',args:['--no-sandbox','--disable-dev-shm-usage'],...(process.env.PUPPETEER_EXECUTABLE_PATH?{executablePath:process.env.PUPPETEER_EXECUTABLE_PATH}:{})});
 page=await browser.newPage();page.setDefaultTimeout(30000);page.on('pageerror',e=>errors.push(e.message));
 await establishSession(page,base,process.env.SMOKE_USER || 'john.doe',process.env.SMOKE_PASS || 'moqui');
 const route=surface=>`/${surface}/zenith/Crm/Pipeline`;
 const ids=()=>page.$$eval('#crm-pipeline-workspace [data-opportunity-id]',els=>[...new Set(els.map(el=>el.dataset.opportunityId))].sort());
 async function ready(){await page.waitForSelector('#crm-pipeline-workspace [data-pipeline-metric="openValue"]',{visible:true,timeout:60000});assert(!/Error rendering|Exception running|ScreenRenderException|Template Error/.test(await page.$eval('body',el=>el.innerText)));}
 async function go(surface,params={}){const r=await page.goto(base+route(surface)+'?'+new URLSearchParams({period:'all',pageSize:'20',pageIndex:'0',...params}),{waitUntil:'networkidle2',timeout:60000});assert.equal(r.status(),200);await ready();}
 async function click(selector){await page.locator(selector).click();await page.waitForNetworkIdle({idleTime:500,timeout:60000});}
 async function submit(form,expectPipeline=true){await click(`#${form} [name="submitButton"]`);if(expectPipeline)await ready();capture();}
 async function dealDialog(button,form){await click(`.zcrm-page button::-p-text(${JSON.stringify(button)})`);await page.waitForSelector(`#${form} [name="submitButton"]`,{visible:true});}
 async function field(form,name,value){
  const selector=`#${form} [name="${name}"]`,native=await page.$(selector),quasar=native?await native.evaluate(el=>!!el.closest('.q-select')):false;
  const labels={sourceLeadId:'Source lead',opportunityStageId:'Stage',assignedToUserId:'Owner'};
  const choices={CITEST_PW_QUAL_APPS:'Pipeline Apps Qualified · Pipeline Apps Handoff · Qualified',CITEST_PW_QUAL_QAPPS:'Pipeline Quasar Qualified · Pipeline Quasar Handoff · Qualified',SoProposal:'Proposal/Quotation',SoQualification:'Qualification',SoNegotiation:'Negotiation',SoClosedWon:'Closed Won',SoClosedLost:'Closed Lost',EX_JOHN_DOE:'John Doe',Y:'Confirm Won or Lost',N:'Keep open'};
  if(quasar || (!native&&labels[name])){const label=choices[value] || String(value),combo=`#${form} input[role="combobox"][aria-label="${labels[name]}"]`;await page.locator(combo).click();await page.locator(combo).fill(label);await page.waitForFunction(label=>[...document.querySelectorAll('.q-menu [role="option"]')].some(el=>el.getClientRects().length&&(el.innerText.trim()===label || el.innerText.trim().endsWith(' · '+label))),{},label);const renderedLabel=await page.evaluate(label=>[...document.querySelectorAll('.q-menu [role="option"]')].find(el=>el.getClientRects().length&&(el.innerText.trim()===label||el.innerText.trim().endsWith(' · '+label))).innerText.trim(),label);await page.locator('.q-menu [role="option"]::-p-text('+JSON.stringify(renderedLabel)+')').click();}
  else if(await native.evaluate(el=>el.tagName)==='SELECT')assert((await page.select(selector,String(value))).includes(String(value)),'Option '+value);
  else{await page.locator(selector).click();await page.focus(selector);await page.$eval(selector,el=>el.select());await page.keyboard.press('Backspace');const cleared=await page.$eval(selector,el=>el.value);if(name==='estimatedCloseDate')assert([...cleared].every(char=>'_ :-/'.includes(char)),'Empty date mask');else assert.equal(cleared,'',form+'.'+name+' clears');await page.keyboard.type(String(value));assert.equal(await page.$eval(selector,el=>el.value),String(value),form+'.'+name+' intended value before submit');}
 }
 async function dynamic(form,name,label){
  if(await page.$(`#${form} select[name="${name}"]`)){const isQ=await page.$eval(`#${form} select[name="${name}"]`,el=>!!el.closest('.q-select'));if(!isQ){await click(`#select2-${form}_${name}-container`);await page.locator('.select2-container--open input.select2-search__field').fill(label);await page.waitForFunction(label=>[...document.querySelectorAll('.select2-results__option')].some(el=>el.innerText.includes(label)),{},label);await page.locator('.select2-results__option::-p-text('+JSON.stringify(label)+')').click();return;}}
  const aria=name==='accountPartyId'?'Customer / account':'Competitor (optional)',combo=`#${form} input[role="combobox"][aria-label="${aria}"]`;await page.locator(combo).click();await page.locator(combo).fill(label);await page.waitForFunction(label=>[...document.querySelectorAll('.q-menu [role="option"]')].some(el=>el.innerText.includes(label)),{},label);await page.locator('.q-menu [role="option"]::-p-text('+JSON.stringify(label)+')').click();
 }
 async function post(path,values,target=page){return target.evaluate(async(path,values)=>{const token=document.querySelector('input[name="moquiSessionToken"]')?.value || window.moqui?.webrootVue?.moquiSessionToken;if(!token)throw new Error('Real CSRF token required');const r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({...values,moquiSessionToken:token})});return{status:r.status,text:await r.text()};},path,values);}
 for(const surface of ['apps','qapps']){
  phase(surface+' custom pipeline cohort, creation and isolation');
  await go(surface,{pipelineId:'CITEST_PW_PIPE_A',searchText:'Custom pipeline existing deal'});assert.deepEqual(await ids(),['CITEST_PW_CUSTOM_OPP']);
  assert(!(await page.$eval('.zpw-filters',el=>el.innerText)).includes('Pipeline Foreign B'),'Foreign pipeline never appears in selector');
  const customCsv=await page.$$eval('#crm-pipeline-workspace a[href*="exportList"]',links=>links.find(a=>new URL(a.href).searchParams.get('format')==='csv').href);
  assert.equal(new URL(customCsv).searchParams.get('pipelineId'),'CITEST_PW_PIPE_A');
  const customExport=await page.evaluate(async href=>(await fetch(href)).text(),customCsv);
  assert(customExport.includes('Custom pipeline existing deal')&&!customExport.includes('Pipeline Workspace Today')&&!customExport.includes('Foreign custom pipeline deal'));
  await click('#crm-pipeline-workspace a[aria-label="List view"]');await ready();assert.deepEqual(await ids(),['CITEST_PW_CUSTOM_OPP']);
  await go(surface,{pipelineId:'DefaultPipeline',searchText:'Pipeline Workspace'});assert.deepEqual(await ids(),['CITEST_PW_FUTURE','CITEST_PW_TODAY'],'Default pipeline retains legacy NULL pipeline deals');
  await go(surface,{pipelineId:'CITEST_PW_PIPE_A',newOpportunity:'Y'});
  await field('NewOppForm','opportunityName',`CITEST PW ${surface} custom extra`);await dynamic('NewOppForm','accountPartyId','Custom Pipeline Account');await field('NewOppForm','estimatedCloseDate',future);
  // Quasar keeps hidden values in mForm.fieldsInitial, then builds real FormData.
  const customRequest=page.waitForRequest(request=>request.method()==='POST'&&new URL(request.url()).pathname.endsWith('/Crm/Pipeline/createOpportunity'));
  await submit('NewOppForm');const request=await customRequest;
  const submitted=await new Response(request.postData(),{headers:{'content-type':request.headers()['content-type']}}).formData();
  assert.equal(submitted.get('pipelineId'),'CITEST_PW_PIPE_A','Actual create POST retains the selected canonical pipeline ID');
  const customCreated=json(`SELECT * FROM sales_opportunity WHERE organization_party_id='CITEST_ORG_A' AND opportunity_name=${q(`CITEST PW ${surface} custom extra`)}`)[0];assert(customCreated);assert.equal(customCreated.pipeline_id,'CITEST_PW_PIPE_A');assert.equal(customCreated.opportunity_stage_id,'CITEST_PW_STAGE_A');
  const customBefore=sql("SELECT coalesce(json_agg(t),'[]') FROM (SELECT * FROM sales_opportunity WHERE organization_party_id IN ('CITEST_ORG_A','CITEST_ORG_B') ORDER BY sales_opportunity_id)t;");
  for(const values of[{pipelineId:'CITEST_PW_PIPE_B',opportunityStageId:'CITEST_PW_STAGE_B'},{pipelineId:'CITEST_PW_PIPE_A',opportunityStageId:'SoQualification'},{pipelineId:'CITEST_PW_PIPE_A',opportunityStageId:'CITEST_PW_STAGE_B'}])await post('/apps/zenith/Crm/Pipeline/createOpportunity',{creationMode:'direct',opportunityName:'Rejected pipeline creation',...values});
  assert.equal(sql("SELECT coalesce(json_agg(t),'[]') FROM (SELECT * FROM sales_opportunity WHERE organization_party_id IN ('CITEST_ORG_A','CITEST_ORG_B') ORDER BY sales_opportunity_id)t;"),customBefore,'Foreign pipeline and cross-pipeline stages cannot write');
  pass(surface+': custom pipeline board/list/export/create context, legacy default deals and foreign/stage isolation');
  phase(surface+' Pipeline metrics, common filters and period continuity');await page.setViewport({width:1440,height:1000});
  await go(surface,{searchText:'Pipeline Workspace'});
  for(const term of['CITEST_PW_FOREIGN_CUSTOMER','Pipeline Foreign Secret Customer']){const found=await page.evaluate(async path=>(await fetch(path)).json(),route('apps')+'/searchPartyList?term='+encodeURIComponent(term));assert.deepEqual(found,[],'Selected-org picker cannot expose foreign ID/name');}
  const metrics=await page.$$eval('[data-pipeline-metric]',els=>Object.fromEntries(els.map(el=>[el.dataset.pipelineMetric,el.textContent.trim()])));
  assert(metrics.openValue.includes('INR 100.00')&&metrics.openValue.includes('USD 200.00'),'Currencies remain separate');assert(metrics.weightedValue.includes('INR 25.00')&&metrics.weightedValue.includes('USD 100.00'));
  const board=await ids();assert.deepEqual(board,['CITEST_PW_FUTURE','CITEST_PW_TODAY']);assert((await page.$eval('#pipeline-board',el=>el.innerText)).includes('Pipeline fixture next step'));
  await click('#crm-pipeline-workspace a[aria-label="List view"]');await ready();assert.deepEqual(await ids(),board);assert((await page.$eval('#crm-pipeline-workspace',el=>el.innerText)).includes('Pipeline fixture next step'));
  // Column counts and totals cover every page, not only the cards on this one.
  const columns=()=>page.$$eval('#pipeline-board .zpw-column',els=>Object.fromEntries(els.map(el=>[el.dataset.stageId,el.querySelector('header').textContent.replace(/\s+/g,' ').trim()])));
  await go(surface,{searchText:'Pipeline Workspace'});const fullBoard=await columns();
  await go(surface,{searchText:'Pipeline Workspace',pageSize:'1'});assert.equal((await ids()).length,1);assert.deepEqual(await columns(),fullBoard,'Stage counts and totals do not depend on the page');
  assert(fullBoard.SoQualification.includes('INR 100.00')&&fullBoard.SoProposal.includes('USD 200.00'));
  for(const viewMode of['board','list']){await go(surface,{searchText:'Individual Walkin',viewMode});assert.deepEqual(await ids(),['CITEST_PW_PERSON_OPP'],'A deal is found by its individual customer');assert((await page.$eval('[data-opportunity-id="CITEST_PW_PERSON_OPP"]',el=>el.innerText)).includes('Individual Walkin'));}
  await go(surface,{period:'month',searchText:'Pipeline Workspace'});const month=await ids();await click('#crm-pipeline-workspace a[aria-label="List view"]');await ready();assert.deepEqual(await ids(),month,'Changing mode preserves full-month close dates');assert(month.includes('CITEST_PW_FUTURE'));
  const todayExpected=json(`SELECT sales_opportunity_id FROM sales_opportunity WHERE sales_opportunity_id IN ('CITEST_PW_TODAY','CITEST_PW_FUTURE') AND estimated_close_date>=${q(midnightUtc(day))}::timestamp AND estimated_close_date<${q(midnightUtc(nextDay))}::timestamp ORDER BY sales_opportunity_id`).map(row=>row.sales_opportunity_id);assert(todayExpected.includes('CITEST_PW_TODAY'),'Today fixture is on the caller calendar day');await go(surface,{period:'today',cohort:'open',searchText:'Pipeline Workspace'});assert.deepEqual(await ids(),todayExpected,'Today cohort includes today and excludes future closes');
  await go(surface,{searchText:'Pipeline Workspace',ownerId:'EX_JOHN_DOE',opportunityStageId:'SoQualification'});assert.deepEqual(await ids(),['CITEST_PW_TODAY']);
  const csvLink=await page.$$eval('#crm-pipeline-workspace a',els=>els.find(a=>a.textContent.trim()==='Export CSV').href);const csv=await page.evaluate(async url=>(await fetch(url)).text(),csvLink);assert(!/<html|<div|Template Error/i.test(csv),'Export is clean CSV');assert(csv.includes('Pipeline Workspace Today')&&!csv.includes('Month End')&&!csv.includes('Foreign Secret'));
  for(const cohort of ['won','lost']){await go(surface,{searchText:'Pipeline Workspace',cohort});assert.deepEqual(await ids(),[cohort==='won'?'CITEST_PW_WON':'CITEST_PW_LOST']);}
  const customExpected=json(`SELECT sales_opportunity_id FROM sales_opportunity WHERE sales_opportunity_id IN ('CITEST_PW_TODAY','CITEST_PW_FUTURE','CITEST_PW_WON','CITEST_PW_LOST') AND estimated_close_date>=${q(midnightUtc(day))}::timestamp AND estimated_close_date<${q(midnightUtc(nextDay))}::timestamp ORDER BY sales_opportunity_id`).map(row=>row.sales_opportunity_id);assert(['CITEST_PW_TODAY','CITEST_PW_WON','CITEST_PW_LOST'].every(id=>customExpected.includes(id)),'Custom-day fixtures include three real records');await go(surface,{searchText:'Pipeline Workspace',period:'custom',dashboardRange:'Y',startDate:day,endDate:day,cohort:'all'});const custom=await ids();assert.deepEqual(custom,customExpected,'Custom day includes its actual calendar cohort');await click('#crm-pipeline-workspace a[aria-label="List view"]');await ready();assert.deepEqual(await ids(),customExpected,'Custom date cohort is stable across modes');
  pass(surface+': currency-safe metrics, board/list/search/owner/stage/outcome/CSV and month/custom-date parity');
  phase(surface+' qualified lead handoff and persistence');const leadId=surface==='apps'?'CITEST_PW_QUAL_APPS':'CITEST_PW_QUAL_QAPPS';
  await go(surface,{newOpportunity:'Y',creationMode:'lead',searchText:'Pipeline Workspace',ownerId:'EX_JOHN_DOE'});await field('SelectOpportunityLead','sourceLeadId',leadId);await submit('SelectOpportunityLead');
  assert.equal(await page.$eval('.zpw-filters input[name="searchText"]',el=>el.value),'Pipeline Workspace','Loading source retains directory search');assert.equal(await page.$eval('.zpw-filters select[name="ownerId"]',el=>el.value),'EX_JOHN_DOE');
  assert.equal(await page.$eval('#NewOppForm [name="estimatedAmount"]',el=>Number(el.value.replaceAll(',',''))),1000,'Known lead value prefills');
  await field('NewOppForm','opportunityName',`CITEST PW ${surface} handoff`);await field('NewOppForm','estimatedAmount','1500');await field('NewOppForm','probabilityPercent','70');await field('NewOppForm','estimatedCloseDate',future);await field('NewOppForm','opportunityStageId','SoProposal');await field('NewOppForm','nextStep','Pipeline '+surface+' next step');await dynamic('NewOppForm','competitorPartyId','Pipeline Workspace Competitor');await submit('NewOppForm');
  const handoff=json(`SELECT l.status_id,l.converted_party_id,l.converted_opportunity_id,l.description AS lead_description,l.first_touch_source_id,o.* FROM lead l JOIN sales_opportunity o ON o.sales_opportunity_id=l.converted_opportunity_id WHERE l.lead_id=${q(leadId)}`)[0];
  assert(handoff);assert.equal(handoff.opportunity_name,`CITEST PW ${surface} handoff`);assert.equal(Number(handoff.estimated_amount),1500);assert.equal(handoff.estimated_close_date,midnightUtc(future),'Close date stores caller-midnight UTC');assert.equal(handoff.status_id,'LeadConverted');assert.equal(handoff.lead_id,leadId);assert.equal(handoff.account_party_id,handoff.converted_party_id);assert.equal(handoff.opportunity_stage_id,'SoProposal');assert.equal(Number(handoff.estimated_probability),.7);assert.equal(handoff.next_step,'Pipeline '+surface+' next step');assert.equal(handoff.lead_description,'Preserve source enquiry history');assert.equal(handoff.first_touch_source_id,'Phone');
  assert.equal(sql(`SELECT count(*) FROM sales_opportunity_competitor WHERE sales_opportunity_id=${q(handoff.sales_opportunity_id)} AND competitor_party_id='CITEST_PW_COMPETITOR';`),'1');
  const beforeReplay=sql(`SELECT row_to_json(t) FROM (SELECT * FROM sales_opportunity WHERE sales_opportunity_id=${q(handoff.sales_opportunity_id)}) t;`);const count=sql(`SELECT count(*) FROM sales_opportunity WHERE lead_id=${q(leadId)};`);
  await post('/apps/zenith/Crm/Pipeline/createOpportunity',{creationMode:'lead',sourceLeadId:leadId,opportunityName:'Stale replay must not overwrite',estimatedAmount:'9999',probabilityPercent:'99',opportunityStageId:'SoNegotiation',nextStep:'Stale replay'});
  assert.equal(sql(`SELECT count(*) FROM sales_opportunity WHERE lead_id=${q(leadId)};`),count);assert.equal(sql(`SELECT row_to_json(t) FROM (SELECT * FROM sales_opportunity WHERE sales_opportunity_id=${q(handoff.sales_opportunity_id)}) t;`),beforeReplay,'Handoff replay cannot mutate original opportunity');
  await go(surface,{searchText:`CITEST PW ${surface} handoff`});assert.deepEqual(await ids(),[handoff.sales_opportunity_id]);assert((await page.$eval('#crm-pipeline-workspace',el=>el.innerText)).includes('Pipeline '+surface+' next step'));
  await click('#crm-pipeline-workspace a[aria-label="List view"]');await ready();assert.deepEqual(await ids(),[handoff.sales_opportunity_id]);assert((await page.$eval('#crm-pipeline-workspace',el=>el.innerText)).includes('Pipeline '+surface+' next step'));
  pass(surface+': qualified conversion creates customer/opportunity once, preserves lead history, probability/next-step/competitor and visible board/list context');
  phase(surface+' direct additional deal and explicit stage outcomes');await go(surface,{newOpportunity:'Y',creationMode:'direct'});
  await field('NewOppForm','opportunityName',`CITEST PW ${surface} direct extra`);await dynamic('NewOppForm','accountPartyId',surface==='apps'?'Pipeline Apps Handoff':'Pipeline Quasar Handoff');await field('NewOppForm','estimatedAmount','250');await field('NewOppForm','probabilityPercent','40');await field('NewOppForm','estimatedCloseDate',future);await field('NewOppForm','opportunityStageId','SoQualification');await field('NewOppForm','nextStep','Additional customer deal');await submit('NewOppForm');
  const direct=json(`SELECT * FROM sales_opportunity WHERE opportunity_name=${q(`CITEST PW ${surface} direct extra`)} AND organization_party_id='CITEST_ORG_A'`)[0];assert(direct);assert.equal(direct.account_party_id,handoff.converted_party_id);assert.equal(sql(`SELECT converted_opportunity_id FROM lead WHERE lead_id=${q(leadId)};`),handoff.sales_opportunity_id,'Additional deal preserves original handoff pointer');
  for(const [opp,outcome]of[[handoff,'SoClosedWon'],[direct,'SoClosedLost']]){
   await go(surface,{searchText:opp.opportunity_name});await click(`#crm-pipeline-workspace [data-opportunity-id="${opp.sales_opportunity_id}"] a`);await page.waitForSelector('.zcrm-steps');assert.equal(new URL(page.url()).searchParams.get('salesOpportunityId'),opp.sales_opportunity_id,'Actual deal link opens its detail');
   await dealDialog('Edit deal','OpportunityForm');assert.equal(await page.$eval('#OpportunityForm [name="estimatedCloseDate"]',el=>el.value),future,'Saved date renders the intended caller calendar day');
   await field('OpportunityForm','estimatedCloseDate',legacyDay);await submit('OpportunityForm',false);
   assert.equal(sql(`SELECT to_char(estimated_close_date,'YYYY-MM-DD"T"HH24:MI:SS') FROM sales_opportunity WHERE sales_opportunity_id=${q(opp.sales_opportunity_id)};`),midnightUtc(legacyDay),'Existing detail edit stores caller-midnight UTC');
   await page.waitForFunction(day=>document.querySelector('.zcrm-metrics')?.innerText.includes(day),{},sql(`SELECT to_char(date ${q(legacyDay)},'DD Mon YYYY');`)); // shown after saving, without a reload
   await page.reload({waitUntil:'networkidle2'});await dealDialog('Edit deal','OpportunityForm');assert.equal(await page.$eval('#OpportunityForm [name="estimatedCloseDate"]',el=>el.value),legacyDay,'Existing detail edit keeps calendar date');
   await page.reload({waitUntil:'networkidle2'});
   if(outcome==='SoClosedLost'){
    await dealDialog('We lost','DealLostForm');
    await submit('DealLostForm',false);
    await page.waitForFunction(()=>{
     const submit=document.querySelector('#DealLostForm [name="submitButton"]');
     return submit?.getClientRects().length && [...document.querySelectorAll('.zcrm-entry-form .zcrm-error,.q-notification')]
       .some(el=>el.getClientRects().length && el.textContent.includes('A lost reason is required.'));
    });
    assert.equal(sql(`SELECT opportunity_stage_id FROM sales_opportunity WHERE sales_opportunity_id=${q(opp.sales_opportunity_id)}`),
      opp.opportunity_stage_id,'Missing reason keeps the deal open and shows the error in the reopened form');
    await field('DealLostForm','lostReasonText','Customer postponed the additional deal');
    await submit('DealLostForm',false);
   } else {
    const task='Pipeline callback before closing';
    await post(`/${surface}/zenith/Crm/EditOpportunity/scheduleActivity`,{
     salesOpportunityId:opp.sales_opportunity_id,activityType:'Task',subject:task,dueDate:nextDay+' 15:00',priority:'Normal'
    });
    await page.reload({waitUntil:'networkidle2'});
    assert((await page.$eval('.zcrm-todo',el=>el.innerText)).includes(task),'Before closing, the scheduled task is next');
    let asked='';
    page.once('dialog',dialog=>{asked=dialog.message();return dialog.accept();});
    await click('.zcrm-page button::-p-text("We won")');
    assert.match(asked,/closes the deal as won/,'Winning asks first');
    await page.waitForFunction(()=>document.querySelector('.zcrm-todo')?.textContent.includes('You won this deal.'));
    assert((await page.$eval('.zcrm-card:has(.zcrm-todo)',el=>el.innerText)).includes('Open this task'),'The callback remains available after the won handoff');
   }
   const stored=json(`SELECT opportunity_stage_id,won_date,lost_date,lost_reason FROM sales_opportunity WHERE sales_opportunity_id=${q(opp.sales_opportunity_id)}`)[0];assert.equal(stored.opportunity_stage_id,outcome);assert(outcome==='SoClosedWon'?stored.won_date:stored.lost_date&&stored.lost_reason==='Customer postponed the additional deal');
  }
  pass(surface+': direct extra deal reuses customer and explicit Won/Lost outcomes persist through existing detail workflow');
  for(const width of[390,768,1024,1440])for(const viewMode of['board','list']){await page.setViewport({width,height:1000});await go(surface,{viewMode,searchText:'Pipeline Workspace'});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'No page-wide Pipeline overflow '+width+' '+viewMode);
   if(width===390&&viewMode==='list'){await page.waitForFunction(()=>[...document.querySelectorAll('#crm-pipeline-workspace .zpw-table tr[data-opportunity-id]')].every(row=>{const r=row.getBoundingClientRect();return r.right<=innerWidth+2&&[...row.querySelectorAll('td')].every(td=>{const c=td.getBoundingClientRect();return c.left>=r.left-2&&c.right<=r.right+2&&td.scrollWidth<=td.clientWidth+2;});}),{timeout:10000});const cards=await page.$$eval('#crm-pipeline-workspace .zpw-table tr[data-opportunity-id]',rows=>rows.map(row=>({id:row.dataset.opportunityId,card:row.getBoundingClientRect().toJSON(),cells:[...row.querySelectorAll('td')].map(td=>({label:td.dataset.label,rect:td.getBoundingClientRect().toJSON(),scrollWidth:td.scrollWidth,clientWidth:td.clientWidth}))})));assert(cards.length);writeFileSync(`${evidence}/${surface}-list-${width}-cells.json`,JSON.stringify(cards,null,2));}
   if(width===768&&viewMode==='list'){const wrapper='#crm-pipeline-workspace .zpw-table-wrap',state=await page.$eval(wrapper,el=>({scroll:el.scrollWidth,width:el.clientWidth,overflow:getComputedStyle(el).overflowX}));if(state.scroll>state.width+2){assert(['auto','scroll'].includes(state.overflow),'Tablet opportunity columns remain scroll-accessible');assert(await page.$eval(wrapper,el=>{el.scrollLeft=el.scrollWidth;const moved=el.scrollLeft>0;el.scrollLeft=0;return moved;}));}}
   await page.screenshot({path:`${evidence}/${surface}-${viewMode}-${width}.png`,fullPage:true});}
  pass(surface+': responsive board/list at390/768/1024/1440');
 }
 phase('qualified handoff retains custom pipeline');await go('apps',{pipelineId:'CITEST_PW_PIPE_A'});await post('/apps/zenith/Crm/Pipeline/createOpportunity',{creationMode:'lead',sourceLeadId:'CITEST_PW_QUAL_CUSTOM',pipelineId:'CITEST_PW_PIPE_A',opportunityStageId:'CITEST_PW_STAGE_A',opportunityName:'CITEST PW custom handoff',estimatedCloseDate:future});capture();const customHandoff=json("SELECT * FROM sales_opportunity WHERE lead_id='CITEST_PW_QUAL_CUSTOM'");assert.equal(customHandoff.length,1);assert.equal(customHandoff[0].pipeline_id,'CITEST_PW_PIPE_A');assert.equal(customHandoff[0].opportunity_stage_id,'CITEST_PW_STAGE_A');pass('Qualified handoff preserves selected custom pipeline and stage');
 phase('lead-date fallback without a close-date override');await go('apps');const fallbackDay=sql("SELECT estimated_close_date::date::text FROM lead WHERE lead_id='CITEST_PW_QUAL_FALLBACK';");await post('/apps/zenith/Crm/Pipeline/createOpportunity',{creationMode:'lead',sourceLeadId:'CITEST_PW_QUAL_FALLBACK',opportunityName:'CITEST PW fallback handoff'});capture();const fallback=json("SELECT * FROM sales_opportunity WHERE lead_id='CITEST_PW_QUAL_FALLBACK'");assert.equal(fallback.length,1);assert.equal(fallback[0].estimated_close_date,midnightUtc(fallbackDay),'Source SQLDate fallback becomes caller-midnight UTC');await page.goto(base+'/apps/zenith/Crm/EditOpportunity?salesOpportunityId='+fallback[0].sales_opportunity_id,{waitUntil:'networkidle2',timeout:60000});await page.waitForSelector('#OpportunityForm [name="estimatedCloseDate"]');assert.equal(await page.$eval('#OpportunityForm [name="estimatedCloseDate"]',el=>el.value),fallbackDay);pass('Qualified handoff without a date override preserves the source lead calendar date');
 phase('invalid handoff, probability, closed-stage and foreign-tenant writes');await go('apps');const before=sql("SELECT coalesce(json_agg(t),'[]') FROM (SELECT * FROM sales_opportunity WHERE organization_party_id IN ('CITEST_ORG_A','CITEST_ORG_B') ORDER BY sales_opportunity_id)t;");
 for(const values of[{creationMode:'lead',sourceLeadId:'CITEST_PW_NEW'},{creationMode:'lead',sourceLeadId:'CITEST_PW_FOREIGN'},{creationMode:'direct',opportunityName:'Forbidden probability',accountPartyId:'CITEST_PW_CUSTOMER',probabilityPercent:'101',opportunityStageId:'SoQualification'},{creationMode:'direct',opportunityName:'Forbidden closed creation',accountPartyId:'CITEST_PW_CUSTOMER',opportunityStageId:'SoClosedWon'}])await post('/apps/zenith/Crm/Pipeline/createOpportunity',values);
 await post('/apps/zenith/Crm/Pipeline/advanceStage',{salesOpportunityId:'CITEST_PW_FOREIGN_OPP',opportunityStageId:'SoProposal'});assert.equal(sql("SELECT coalesce(json_agg(t),'[]') FROM (SELECT * FROM sales_opportunity WHERE organization_party_id IN ('CITEST_ORG_A','CITEST_ORG_B') ORDER BY sales_opportunity_id)t;"),before);
 pass('Unqualified/foreign handoff, out-of-range probability, direct closed outcome and foreign stage mutation are blocked with unchanged opportunity data');
 phase('Pipeline-only custom role cannot borrow Leads access');const ctx=await browser.createBrowserContext(),only=await ctx.newPage();
 const login=await fetch(base+'/apps/zenith/Crm/Pipeline',{headers:{Authorization:'Basic '+Buffer.from('citest.pw.only:'+(process.env.SMOKE_PASS||'moqui')).toString('base64')},redirect:'manual'});const cookie=login.headers.getSetCookie().find(c=>c.startsWith('JSESSIONID='));await login.text();assert.equal(login.status,200);assert(cookie);await only.setCookie({name:'JSESSIONID',value:cookie.split(';')[0].slice(11),url:base,path:'/'});await only.goto(base+'/apps/zenith/Crm/Pipeline?newOpportunity=Y&creationMode=lead',{waitUntil:'networkidle2',timeout:60000});await only.waitForSelector('#crm-pipeline-workspace [data-pipeline-metric]');assert.equal(await only.$('#SelectOpportunityLead'),null,'Lead selector hidden without Leads read access');
 await post('/apps/zenith/Crm/Pipeline/createOpportunity',{creationMode:'lead',sourceLeadId:'CITEST_PW_QUAL_APPS'},only);assert.equal(sql("SELECT coalesce(json_agg(t),'[]') FROM (SELECT * FROM sales_opportunity WHERE organization_party_id IN ('CITEST_ORG_A','CITEST_ORG_B') ORDER BY sales_opportunity_id)t;"),before);await ctx.close();pass('Pipeline-only custom role cannot read source lead selector or invoke a lead handoff');
 assert.deepEqual(errors,[]);rmSync(evidence+'/failure.png',{force:true});rmSync(evidence+'/failure.html',{force:true});writeFileSync(evidence+'/report.json',JSON.stringify({passed:true,checks,errors},null,2));
}catch(error){if(page&&!page.isClosed()){await page.screenshot({path:evidence+'/failure.png',fullPage:true}).catch(()=>{});writeFileSync(evidence+'/failure.html',await page.content().catch(()=>''));}writeFileSync(evidence+'/report.json',JSON.stringify({passed:false,checks,errors,error:error.stack},null,2));throw error;}
finally{if(browser)await browser.close();if(seeded){phase('cleaning Pipeline exact/captured IDs');cleanup();}}
console.log(`PASS: ${checks.length} Pipeline acceptance groups; evidence ${evidence}`);
