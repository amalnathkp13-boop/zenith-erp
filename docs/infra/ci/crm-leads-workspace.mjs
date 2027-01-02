// Destructive acceptance ONLY on disposable localhost:8080 + a verified tmpfs PostgreSQL container.
// CRM_LEADS_DB_CONTAINER=<compose-db-id> node docs/infra/ci/crm-leads-workspace.mjs
// Self-seeds exact CITEST_LW IDs, exercises real screen forms, checks stored records, and cleans up.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import puppeteer from 'puppeteer';
import { establishSession } from './session.mjs';

const base = (process.env.CRM_LEADS_URL || process.argv[2] || 'http://localhost:8080').replace(/\/+$/, '');
const endpoint = new URL(base);
assert(endpoint.protocol === 'http:' && ['localhost','127.0.0.1'].includes(endpoint.hostname) && endpoint.port === '8080' && endpoint.pathname === '/', 'Disposable loopback port 8080 required');
assert.equal(process.env.CRM_LEADS_DISPOSABLE, '1', 'Explicit CRM_LEADS_DISPOSABLE=1 required');
const db = process.env.CRM_LEADS_DB_CONTAINER;
assert(db, 'CRM_LEADS_DB_CONTAINER must identify the disposable database');
const inspected = JSON.parse(execFileSync('docker',['inspect',db],{encoding:'utf8'}))[0];
const tmpfs = inspected.Mounts.some(m => m.Type === 'tmpfs' && m.Destination === '/var/lib/postgresql/data') ||
  Object.hasOwn(inspected.HostConfig.Tmpfs || {}, '/var/lib/postgresql/data');
assert(tmpfs, 'Refuse any database without tmpfs storage');
assert(inspected.Config.Env.includes('POSTGRES_DB=moqui') && inspected.Config.Env.includes('POSTGRES_USER=moqui'), 'Synthetic staging DB required');
const sql = text => execFileSync('docker',['exec','-i',db,'psql','-X','-U','moqui','-d','moqui','-v','ON_ERROR_STOP=1','-At'],{input:text,encoding:'utf8'}).trim();
const q = value => "'" + String(value).replaceAll("'", "''") + "'";
const list = values => values.length ? values.map(q).join(',') : "'__NO_CAPTURED_ID__'";
const json = query => JSON.parse(sql(`SELECT coalesce(json_agg(t),'[]'::json) FROM (${query}) t;`));
assert.equal(sql("SELECT count(*) FROM party WHERE party_id IN ('CITEST_ORG_A','CITEST_ORG_B');"),'2','Isolation fixture missing');
assert.equal(sql("SELECT count(*) FROM entity_filter WHERE entity_filter_id='ZTF_CRM_LEAD_TECH' AND entity_name='zenith.erp.crm.LeadTechnicalNeeds';"),'1','Technical-needs entity tenant filter is registered');
assert.equal(sql("SELECT count(*) FROM lead WHERE lead_id IN ('CITEST_LW_NEW','CITEST_LW_FOREIGN');"),'0','Fixture collision: do not overwrite existing records');
const scheduledDue=sql("SELECT to_char((now() AT TIME ZONE coalesce((SELECT time_zone FROM user_account WHERE username='john.doe'),'UTC'))+INTERVAL '7 days','YYYY-MM-DD')||' 10:00';");
const evidence = process.env.CRM_LEADS_ARTIFACT_DIR || process.env.CRM_LEADS_EVIDENCE || process.env.CRM_LEADS_ARTIFACT_DIR || '/tmp/crm-leads-workspace-evidence';
mkdirSync(evidence,{recursive:true});
const checks = [], browserErrors = [];
const fixtureIds = ['CITEST_LW_NEW','CITEST_LW_CONTACTED','CITEST_LW_QUALIFIED','CITEST_LW_LOST','CITEST_LW_CONVERTED','CITEST_LW_FOREIGN'];
const generatedLeads = new Set(), generatedActivities = new Set(), generatedCustomers = new Set(), generatedOpportunities = new Set(), generatedFilters = new Set();
const tokens = ['CITEST_LW_APPS_CREATE','CITEST_LW_QAPPS_CREATE'];
let browser, mainPage, seeded = false;
let fixtureDay;
const pass = name => { checks.push(name); console.log('PASS: '+name); };
const errorSignature = /Error rendering|Exception running|ScreenRenderException|Template Error|500 Internal Server Error/;

function capture() {
  for (const row of json(`SELECT lead_id FROM lead WHERE organization_party_id='CITEST_ORG_A' AND (external_submission_id IN (${list(tokens)}) OR (mobile IN ('919000006111','919000006112') AND first_name IN ('CITEST LW apps created','CITEST LW qapps created')))`)) generatedLeads.add(row.lead_id);
  const ids = [...fixtureIds,...generatedLeads];
  for (const row of json(`SELECT activity_id FROM crm_activity WHERE lead_id IN (${list(ids)}) AND activity_id NOT IN ('CITEST_LW_DUE','CITEST_LW_FUTURE','CITEST_LW_HISTORY','CITEST_LW_FOREIGN_ACT')`)) generatedActivities.add(row.activity_id);
  for (const row of json(`SELECT converted_party_id,converted_opportunity_id FROM lead WHERE lead_id IN (${list(ids)})`)) {
    if (row.converted_party_id) generatedCustomers.add(row.converted_party_id);
    if (row.converted_opportunity_id) generatedOpportunities.add(row.converted_opportunity_id);
  }
  for (const row of json("SELECT filter_id FROM crm_saved_filter WHERE organization_party_id='CITEST_ORG_A' AND filter_name IN ('CITEST LW apps saved','CITEST LW qapps saved')")) generatedFilters.add(row.filter_id);
}
function cleanup() {
  capture();
  const ids = list([...fixtureIds,...generatedLeads]);
  const customers = list([...generatedCustomers]);
  const mechs = json(`SELECT contact_mech_id FROM party_contact_mech WHERE party_id IN (${customers})`).map(x=>x.contact_mech_id);
  const notifications = json(`SELECT notification_message_id FROM notification_message WHERE topic='CrmAssignment' AND sub_topic='CITEST_ORG_A' AND message_json::jsonb->>'recordId' IN (${ids},${list([...generatedActivities])},${list([...generatedOpportunities])})`).map(x=>x.notification_message_id);
  sql(`BEGIN;
    DELETE FROM notification_message_user WHERE notification_message_id IN (${list(notifications)});
    DELETE FROM notification_message WHERE notification_message_id IN (${list(notifications)});
    DELETE FROM crm_activity WHERE activity_id IN (${list([...generatedActivities])});
    DELETE FROM activity_submission WHERE activity_id IN (${list([...generatedActivities])});
    DELETE FROM lead_touch WHERE lead_id IN (${ids});
    DELETE FROM lead_submission WHERE lead_id IN (${ids});
    DELETE FROM lead_technical_needs WHERE lead_id IN (${ids});
    DELETE FROM crm_audit_event WHERE record_id IN (${ids},${customers},${list([...generatedActivities])},${list([...generatedOpportunities])});
    DELETE FROM crm_saved_filter WHERE filter_id IN (${list([...generatedFilters])});
    UPDATE lead SET converted_party_id=NULL,converted_opportunity_id=NULL WHERE lead_id IN (${ids});
    DELETE FROM sales_opportunity WHERE sales_opportunity_id IN (${list([...generatedOpportunities])});
    DELETE FROM lead WHERE lead_id IN (${list([...generatedLeads])});
    DELETE FROM party_contact_mech WHERE party_id IN (${customers});
    DELETE FROM telecom_number WHERE contact_mech_id IN (${list(mechs)});
    DELETE FROM postal_address WHERE contact_mech_id IN (${list(mechs)});
    DELETE FROM contact_mech WHERE contact_mech_id IN (${list(mechs)});
    DELETE FROM party_relationship WHERE from_party_id IN (${customers}) OR to_party_id IN (${customers});
    DELETE FROM party_identification WHERE party_id IN (${customers});
    DELETE FROM party_role WHERE party_id IN (${customers});
    DELETE FROM organization WHERE party_id IN (${customers});
    DELETE FROM person WHERE party_id IN (${customers});
    DELETE FROM party WHERE party_id IN (${customers});
    COMMIT;`);
  sql(readFileSync(new URL('./seed/crm-leads-workspace-cleanup.sql',import.meta.url),'utf8'));
  assert.equal(sql(`SELECT count(*) FROM lead WHERE lead_id IN (${ids});`),'0','Exact fixture lead cleanup');
  assert.equal(sql(`SELECT count(*) FROM party WHERE party_id IN (${customers});`),'0','Captured customer cleanup');
  writeFileSync(evidence+'/cleanup.json',JSON.stringify({fixtureIds,generatedLeads:[...generatedLeads],generatedActivities:[...generatedActivities],generatedCustomers:[...generatedCustomers],generatedOpportunities:[...generatedOpportunities],generatedFilters:[...generatedFilters],clean:true},null,2));
}
function workbookText(buffer) {
  const parts=[];
  for(let i=0;i+46<=buffer.length;i++) {
    if(buffer.readUInt32LE(i)!==0x02014b50) continue;
    const method=buffer.readUInt16LE(i+10), size=buffer.readUInt32LE(i+20), n=buffer.readUInt16LE(i+28), extra=buffer.readUInt16LE(i+30), comment=buffer.readUInt16LE(i+32), offset=buffer.readUInt32LE(i+42);
    const name=buffer.subarray(i+46,i+46+n).toString();
    if(/^xl\/(worksheets\/.*|sharedStrings)\.xml$/.test(name)) {
      const start=offset+30+buffer.readUInt16LE(offset+26)+buffer.readUInt16LE(offset+28), compressed=buffer.subarray(start,start+size);
      parts.push((method===8?inflateRawSync(compressed):compressed).toString());
    }
    i+=45+n+extra+comment;
  }
  assert(parts.length,'Workbook has readable worksheet XML'); return parts.join('\n');
}

try {
  console.log('CHECK: installing exact-ID disposable CRM workspace fixtures');
  sql(readFileSync(new URL('./seed/crm-leads-workspace.sql',import.meta.url),'utf8')); seeded=true;
  // The saved-view test uses the seeded historical lead, independent of the runner clock.
  fixtureDay = sql("SELECT created_date::date::text FROM lead WHERE lead_id='CITEST_LW_CONTACTED';");
  assert.match(fixtureDay,/^\d{4}-\d{2}-\d{2}$/);
  console.log('CHECK: starting browser and authenticating');
  browser=await puppeteer.launch({headless:'new',args:['--no-sandbox','--disable-dev-shm-usage'],...(process.env.PUPPETEER_EXECUTABLE_PATH?{executablePath:process.env.PUPPETEER_EXECUTABLE_PATH}:{})});
  const page=await browser.newPage(); mainPage=page;
  page.setDefaultTimeout(30000);
  page.on('pageerror',error=>{browserErrors.push(error.message);console.error('Browser error at '+page.url()+'\n'+error.stack);});
  await establishSession(page,base,process.env.SMOKE_USER || 'john.doe',process.env.SMOKE_PASS || 'moqui');
  const route=surface=>`/${surface}/zenith/Crm/Leads`;
  async function ready() {
    // The Crm parent appears before the qapps child has mounted. Gate on the actual directory.
    await page.waitForSelector('#crm-leads-workspace [data-metric="total"]',{visible:true,timeout:60000});
    const body=await page.$eval('body',el=>el.innerText);
    const problem=body.match(errorSignature);
    assert(!problem,'Rendered server error: '+(problem?body.slice(Math.max(0,problem.index-80),problem.index+500):''));
  }
  async function go(surface,params={}) {
    const response=await page.goto(base+route(surface)+'?'+new URLSearchParams({period:'all',pageIndex:'0',pageSize:'20',...params}),{waitUntil:'networkidle2',timeout:60000});
    assert.equal(response.status(),200); await ready();
  }
  const ids=()=>page.$$eval('#crm-leads-workspace [data-lead-id]',els=>[...new Set(els.map(el=>el.dataset.leadId))]);
  const shell=()=>page.evaluate(()=>['#z-sidebar','#top .navbar','.q-header','.q-drawer','#z-subnav'].map(selector=>{
    const el=document.querySelector(selector); if(!el) return null;
    const rect=el.getBoundingClientRect(),style=getComputedStyle(el);
    const links=[...el.querySelectorAll('a')].filter(a=>{const r=a.getBoundingClientRect();return a.getClientRects().length && getComputedStyle(a).visibility!=='hidden' && r.width>0 && r.height>0 && r.right>0 && r.left<innerWidth && r.bottom>0 && r.top<innerHeight;});
    return {selector,x:Math.round(rect.x),y:Math.round(rect.y),width:Math.round(rect.width),height:Math.round(rect.height),background:style.backgroundColor,font:style.fontFamily,links:links.map(a=>({text:a.textContent.trim(),path:new URL(a.href || location.href,location.href).pathname}))};
  }).filter(Boolean));
  async function field(form,name,value) {
    const selector=`#${form} [name="${name}"]`;
    const native=await page.$(selector);
    const quasarSelect=native?await native.evaluate(el=>!!el.closest('.q-select')):false;
    const labels={ownerUserId:'Lead owner',leadSourceId:'How did you meet them?',interestCategory:'Interested in',activityType:'Type',priority:'Priority',statusId:'Status',createOpportunity:'Create opportunity'};
    if(quasarSelect || (!native && labels[name])) {
      const choices={CITEST_U_A:'citest.a',EX_JOHN_DOE:'John Doe',CITEST_LW_SOURCE_A:'Workspace direct shop visit',LeadContacted:'Contacted',LeadQualified:'Qualified',Y:'Yes'};
      const label=choices[value] || String(value);
      const combo=`#${form} .q-select input[role="combobox"][aria-label="${labels[name]}"]`;
      await page.locator(combo).click();
      await page.locator(combo).fill(label);
      await page.waitForFunction(label=>[...document.querySelectorAll('.q-menu [role="option"]')].filter(el=>el.getClientRects().length).some(el=>el.innerText.trim()===label),{},label);
      await page.locator('.q-menu [role="option"]::-p-text('+JSON.stringify(label)+')').click();
    } else if(await native.evaluate(el=>el.tagName)==='SELECT') {
      assert((await page.select(selector,String(value))).includes(String(value)),form+'.'+name+' option exists');
    } else {
      // Real editing keeps Quasar's v-model in sync; Locator.fill clears value without an input event.
      await page.locator(selector).click(); await page.focus(selector);
      // Select existing text only; Headless Chrome on macOS does not apply Meta/Control+A shortcuts.
      await page.$eval(selector,el=>el.select());
      await page.keyboard.press('Backspace');
      const cleared=await page.$eval(selector,el=>el.value);
      if(['dueDate','estimatedCloseDate'].includes(name))assert([...cleared].every(char=>'_ :-/'.includes(char)),form+'.'+name+' has only an empty date mask');
      else assert.equal(cleared,'',form+'.'+name+' clears before editing');
      await page.keyboard.type(String(value));
      assert.equal(await page.$eval(selector,el=>el.value),String(value),form+'.'+name+' intended value before submit');
    }
  }
  async function dialog(id) {
    if(await page.$('#'+id+'-button')) return click('#'+id+'-button');
    const labels={NewLeadDialog:'+ New lead',SaveLeadViewDialog:'Save view',WorkspaceScheduleDialog:'Schedule activity',WorkspaceNoteDialog:'Add note',WorkspaceConvertDialog:'Convert to customer / opportunity'};
    const scope=id==='SaveLeadViewDialog'?'#zlw-saved-views ':id==='NewLeadDialog'?'#crm-leads-workspace .zlw-heading-actions ':'#crm-lead-detail ';
    await page.locator(scope+'button::-p-text('+JSON.stringify(labels[id])+')').click(); await page.waitForNetworkIdle({idleTime:500,timeout:60000});
  }
  async function click(selector) {
    await page.locator(selector).click();
    await page.waitForNetworkIdle({idleTime:500,timeout:60000});
  }
  async function submit(form,name='submitButton') {
    await click(`#${form} [name="${name}"]`); await ready(); capture();
  }
  async function post(surface,transition,values) {
    // Security/replay checks use the same real transition and authenticated CSRF token as forms.
    return page.evaluate(async (path,values)=>{
      const token=document.querySelector('input[name="moquiSessionToken"]')?.value || window.moqui?.webrootVue?.moquiSessionToken;
      if(!token) throw new Error('Missing session CSRF token');
      const response=await fetch(path,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({...values,moquiSessionToken:token})});
      return {status:response.status,text:await response.text()};
    },route('apps')+'/'+transition,values);
  }
  for(const surface of ['apps','qapps']) {
    console.log('CHECK: '+surface+' directory load and live summary');
    await page.setViewport({width:1440,height:1000});
    await go(surface);
    const metrics=await page.$$eval('#crm-leads-workspace [data-metric]',els=>Object.fromEntries(els.map(el=>[el.dataset.metric,Number((el.dataset.value || el.querySelector('h4,strong')?.textContent || el.textContent).replace(/[^\d.-]/g,''))])));
    // First shell is pristine; second includes the first shell's created lead and conversion.
    const expected=json("SELECT count(*)::int total,count(*) FILTER (WHERE status_id='LeadQualified')::int qualified,coalesce(sum(estimated_amount) FILTER (WHERE status_id NOT IN ('LeadLost','LeadConverted')),0)::float value FROM lead WHERE organization_party_id='CITEST_ORG_A'")[0];
    assert.equal(metrics.total,expected.total); assert.equal(metrics.qualified,expected.qualified); assert.equal(metrics.openValue,expected.value);
    if(surface==='apps') {
      const attentionIds=json("SELECT lead_id FROM lead WHERE organization_party_id='CITEST_ORG_A' AND status_id NOT IN ('LeadLost','LeadConverted') AND (EXISTS (SELECT 1 FROM crm_activity a WHERE a.lead_id=lead.lead_id AND a.organization_party_id=lead.organization_party_id AND a.status_id='Scheduled' AND a.due_date::date<=CURRENT_DATE) OR NOT EXISTS (SELECT 1 FROM crm_activity a WHERE a.lead_id=lead.lead_id AND a.organization_party_id=lead.organization_party_id AND a.status_id='Scheduled' AND a.due_date IS NOT NULL))").map(row=>row.lead_id);
      assert.equal(metrics.attention,attentionIds.length,'Attention metric matches the full tenant cohort, including other suite fixtures');
      assert.deepEqual(attentionIds.filter(id=>fixtureIds.includes(id)).sort(),['CITEST_LW_CONTACTED','CITEST_LW_NEW'],'Workspace due/no-next-action fixtures remain the exact two attention leads');
    }
    assert(!(await ids()).includes('CITEST_LW_FOREIGN'),'Foreign lead never lists');
    pass(surface+': live metrics and tenant-scoped directory');
    console.log('CHECK: '+surface+' typed searches and combined filter cohorts');
    const searches=[['workspace alpha','CITEST_LW_NEW'],['workspace hardware','CITEST_LW_CONTACTED'],['9000006103','CITEST_LW_QUALIFIED'],['044006101','CITEST_LW_NEW']];
    for(const [searchText,id] of searches) {
      await go(surface);
      await page.locator('#crm-leads-workspace input[name="searchText"]').fill(searchText);
      await click('#crm-leads-workspace .zlw-toolbar-main > button[type="submit"]'); await ready();
      assert.deepEqual(await ids(),[id],searchText);
    }
    await go(surface,{searchText:'Workspace',leadSourceId:'CITEST_LW_SOURCE_A',interestCategory:'Hardware',statusId:'LeadContacted'});
    assert.deepEqual(await ids(),['CITEST_LW_CONTACTED'],'Combined source/interest/status/search');
    assert.equal(await page.$eval('[data-metric="total"]',el=>Number(el.textContent)),1,'Filtered count uses the actual cohort');
    assert.equal(await page.$eval('[data-metric="attention"]',el=>Number(el.textContent)),1,'Filtered attention uses the same cohort');
    for(const [workspaceView,predicate] of [['mine',"assigned_to_user_id='EX_JOHN_DOE'"],['unassigned','assigned_to_user_id IS NULL'],['qualified',"status_id='LeadQualified'"],['attention',"status_id NOT IN ('LeadLost','LeadConverted') AND (EXISTS (SELECT 1 FROM crm_activity a WHERE a.lead_id=lead.lead_id AND a.organization_party_id=lead.organization_party_id AND a.status_id='Scheduled' AND a.due_date::date<=CURRENT_DATE) OR NOT EXISTS (SELECT 1 FROM crm_activity a WHERE a.lead_id=lead.lead_id AND a.organization_party_id=lead.organization_party_id AND a.status_id='Scheduled' AND a.due_date IS NOT NULL))"]]) {
      await go(surface,{workspaceView});
      const expectedIds=json(`SELECT lead_id FROM lead WHERE organization_party_id='CITEST_ORG_A' AND ${predicate}`).map(x=>x.lead_id).sort();
      assert.deepEqual((await ids()).sort(),expectedIds,workspaceView);
    }
    pass(surface+': name/business/mobile/phone searches and combined filters/saved cohorts');
    console.log('CHECK: '+surface+' CSV/XLSX exports and complete pagination cohort');
    await go(surface,{leadSourceId:'CITEST_LW_SOURCE_A',interestCategory:'Hardware',pageSize:'1'});
    const exportLinks=await page.$$eval('#crm-leads-workspace a',els=>els.filter(el=>/Export CSV|XLSX/i.test(el.textContent)).map(el=>({text:el.textContent,url:el.href})));
    assert.equal(exportLinks.length,2,'Both exports exposed');
    for(const link of exportLinks) {
      assert(!/\.qvt|\.vuet/.test(link.url),'Export is a screen transition, not SPA fragment');
      const response=await page.evaluate(async url=>{const r=await fetch(url);return {status:r.status,data:Array.from(new Uint8Array(await r.arrayBuffer()))};},link.url);
      assert.equal(response.status,200);
      const text=/CSV/i.test(link.text)?Buffer.from(response.data).toString():workbookText(Buffer.from(response.data));
      assert(text.includes('Workspace Beta') && !text.includes('Workspace Alpha') && !text.includes('Workspace Foreign Secret'),'Export uses complete filtered organization cohort');
      assert(!errorSignature.test(text));
    }
    pass(surface+': CSV/XLSX filter and tenant parity');
    await go(surface,{leadSourceId:'CITEST_LW_SOURCE_A',pageSize:'1',pageIndex:'1'});
    assert.equal((await ids()).length,1,'Directory respects page size');
    const pageTwo=await ids();
    await click('#crm-leads-workspace .zlw-pagination a[rel="next"]'); await ready();
    assert.notDeepEqual(await ids(),pageTwo,'Next page reaches another record');
    await click('#crm-leads-workspace .zlw-pagination a[rel="prev"]'); await ready();
    assert.deepEqual(await ids(),pageTwo,'Previous page restores the filtered page');
    const allPagesLink=await page.$$eval('#crm-leads-workspace a',els=>els.find(el=>el.textContent.trim()==='Export CSV').href);
    const allPagesCsv=await page.evaluate(async url=>(await fetch(url)).text(),allPagesLink);
    for(const name of ['Workspace Alpha','Workspace Beta','Workspace Gamma','Workspace Delta','Workspace Epsilon']) assert(allPagesCsv.includes(name),'Export includes unrendered pages: '+name);
    pass(surface+': paginated directory exports its complete filtered cohort');
    console.log('CHECK: '+surface+' save/apply persistent view');
    await go(surface,{searchText:'Workspace',interestCategory:'Hardware',period:'custom',dashboardRange:'Y',startDate:fixtureDay,endDate:fixtureDay,city:'workspace chennai',city_op:'equals',city_ic:'Y'});
    assert.deepEqual(await ids(),['CITEST_LW_CONTACTED'],'The custom date and city select the seeded lead before saving');
    await click('#crm-leads-workspace a[href="#zlw-saved-views"]');
    await page.waitForSelector('.zlw-advanced-directory[open]');
    await dialog('SaveLeadViewDialog');
    await field('SaveLeadFilter','filterName',`CITEST LW ${surface} saved`); await submit('SaveLeadFilter');
    assert.deepEqual(await ids(),['CITEST_LW_CONTACTED'],'Saving a view keeps the current cohort');
    assert.equal(await page.$eval('.zlw-filters input[name="startDate"]',el=>el.value),fixtureDay,'Saving a view keeps the custom date');
    const saved=json(`SELECT filter_json FROM crm_saved_filter WHERE organization_party_id='CITEST_ORG_A' AND filter_name=${q(`CITEST LW ${surface} saved`)}`);
    assert.equal(saved.length,1); const savedValues=JSON.parse(saved[0].filter_json);
    assert.equal(savedValues.searchText,'Workspace'); assert.equal(savedValues.interestCategory,'Hardware');
    assert.equal(savedValues.startDate,fixtureDay); assert.equal(savedValues.endDate,fixtureDay); assert.equal(savedValues.dashboardRange,'Y');
    assert.equal(savedValues.city,'workspace chennai'); assert.equal(savedValues.city_op,'equals');
    await go(surface,{searchText:'CITEST no matching search',statusId:'LeadQualified',period:'custom',dashboardRange:'Y',startDate:'1900-01-01',endDate:'1900-01-01'});
    await click(`#crm-leads-workspace .zlw-saved-shortcuts a::-p-text(CITEST LW ${surface} saved)`); await ready();
    assert.deepEqual(await ids(),['CITEST_LW_CONTACTED'],'Saved view replaces unrelated search/status with its saved filters');
    assert.equal(await page.$eval('.zlw-filters input[name="startDate"]',el=>el.value),fixtureDay,'Saved custom date reopens');
    pass(surface+': saved view persists native operators/custom dates and replaces unrelated search/status');
    console.log('CHECK: '+surface+' list/board record tabs');
    for(const viewMode of ['list','board']) {
      await go(surface,{viewMode});
      await click(`#crm-leads-workspace [data-lead-id="CITEST_LW_NEW"] a`);
      await page.waitForSelector('#crm-lead-detail',{visible:true});
      for(const recordTab of ['overview','technical','activity']) {
        await click(`#crm-lead-detail [data-record-tab="${recordTab}"]`);
        await page.waitForSelector(`#crm-lead-detail [data-record-tab="${recordTab}"][aria-current="page"]`);
      }
    }
    pass(surface+': list and board open the same three-tab record');
    console.log('CHECK: '+surface+' owner and technical persistence');
    await go(surface,{selectedLeadId:'CITEST_LW_NEW',recordTab:'overview'});
    const targetOwner=sql("SELECT assigned_to_user_id FROM lead WHERE lead_id='CITEST_LW_NEW';")==='EX_JOHN_DOE'?'CITEST_U_A':'EX_JOHN_DOE';
    await field('WorkspaceAssignOwner','ownerUserId',targetOwner); await submit('WorkspaceAssignOwner');
    assert.equal(sql("SELECT assigned_to_user_id FROM lead WHERE lead_id='CITEST_LW_NEW';"),targetOwner);
    const nativeState={city:'workspace chennai',city_op:'equals',city_ic:'Y',firstName:'Workspace A',firstName_op:'begins',firstName_ic:'Y',pageSize:'10'};
    await go(surface,nativeState);
    assert.deepEqual(await ids(),['CITEST_LW_NEW'],'Native city and operator filters apply');
    await click('#crm-leads-workspace a[aria-label="Board view"]'); await ready();
    assert.deepEqual(await ids(),['CITEST_LW_NEW'],'Board navigation keeps native filters');
    await click('#crm-leads-workspace [data-lead-id="CITEST_LW_NEW"] a'); await ready();
    const nativeTargetOwner=targetOwner==='EX_JOHN_DOE'?'CITEST_U_A':'EX_JOHN_DOE';
    await field('WorkspaceAssignOwner','ownerUserId',nativeTargetOwner); await submit('WorkspaceAssignOwner');
    assert.deepEqual(await ids(),['CITEST_LW_NEW'],'Owner POST keeps native filtered cohort');
    await click('#crm-lead-detail [data-record-tab="technical"]'); await ready();
    assert.deepEqual(await ids(),['CITEST_LW_NEW'],'Drawer navigation keeps native filters');
    const technical={solution:'POS and inventory '+surface,requiredFeatures:'Offline billing, GST reports',currentSystem:'Paper ledger',integrationsHardware:'USB scanner; payment terminal',expectedUsers:'10–20',budgetRange:'INR 80,000–90,000',timeline:'This quarter',priority:'High',nextStep:'Confirm scanner compatibility',notes:'Workspace technical persistence '+surface};
    for(const [name,value] of Object.entries(technical)) await field('WorkspaceTechnicalForm',name,value);
    await submit('WorkspaceTechnicalForm');
    assert.deepEqual(await ids(),['CITEST_LW_NEW'],'Technical POST keeps native filtered cohort');
    assert.equal(await page.$eval('.zlw-filters input[name="city_op"]',el=>el.value),'equals','Native operator survives mutation');
    assert.equal(await page.$eval('.zlw-filters input[name="pageSize"]',el=>el.value),'10','Page size survives mutation');
    await go(surface,{selectedLeadId:'CITEST_LW_NEW',recordTab:'technical'});
    for(const [name,value] of Object.entries(technical)) assert.equal(await page.$eval(`#WorkspaceTechnicalForm [name="${name}"]`,el=>el.value),value,name+' reload');
    const stored=json("SELECT * FROM lead_technical_needs WHERE lead_id='CITEST_LW_NEW'")[0];
    assert.equal(stored.organization_party_id,'CITEST_ORG_A'); assert.equal(stored.expected_users,technical.expectedUsers); assert.equal(stored.budget_range,technical.budgetRange); assert.equal(stored.next_step,technical.nextStep); assert.equal(stored.notes,technical.notes);
    pass(surface+': owner and every technical field survive backend round trip and reload');
    console.log('CHECK: '+surface+' schedule/note/complete activity');
    await go(surface,{selectedLeadId:'CITEST_LW_NEW',recordTab:'activity'});
    await dialog('WorkspaceScheduleDialog');
    const beforeBlankSchedule=sql("SELECT count(*) FROM crm_activity WHERE lead_id='CITEST_LW_NEW';");
    const blankScheduleDisabled=await page.$eval('#WorkspaceScheduleForm [name="submitButton"]',el=>el.disabled);
    if(!blankScheduleDisabled){await click('#WorkspaceScheduleForm [name="submitButton"]');await ready();assert(await page.$$eval('#WorkspaceScheduleForm .help-block,#WorkspaceScheduleForm .q-field__messages',els=>els.some(el=>el.getClientRects().length&&/required|cannot be empty|please enter/i.test(el.innerText))),'Blank schedule has an adjacent validation message');}
    assert.equal(sql("SELECT count(*) FROM crm_activity WHERE lead_id='CITEST_LW_NEW';"),beforeBlankSchedule,'Blank schedule cannot write an activity');
    await field('WorkspaceScheduleForm','activityType','Call'); await field('WorkspaceScheduleForm','subject','CITEST LW '+surface+' scheduled call');
    await field('WorkspaceScheduleForm','dueDate',scheduledDue); await submit('WorkspaceScheduleForm');
    const scheduled=json(`SELECT activity_id,status_id,due_date,due_date>CURRENT_TIMESTAMP AS future_due FROM crm_activity WHERE lead_id='CITEST_LW_NEW' AND subject=${q('CITEST LW '+surface+' scheduled call')}`);
    assert.equal(scheduled.length,1); assert.equal(scheduled[0].status_id,'Scheduled');
    assert(scheduled[0].due_date && scheduled[0].future_due,'Intended next-week activity date is stored in the backend');
    await dialog('WorkspaceNoteDialog');
    await field('WorkspaceNoteForm','subject','CITEST LW '+surface+' note'); await field('WorkspaceNoteForm','description','Confirmed requirements with customer'); await submit('WorkspaceNoteForm');
    assert.equal(sql(`SELECT count(*) FROM crm_activity WHERE lead_id='CITEST_LW_NEW' AND activity_type='Note' AND subject=${q('CITEST LW '+surface+' note')};`),'1');
    const completionId=await page.$$eval('#crm-lead-detail .zlw-activity-entry',(entries,subject)=>{
      const entry=entries.find(el=>el.querySelector('h5')?.textContent.trim()===subject);
      if(!entry?.querySelector('form')) throw new Error('Scheduled activity completion form not found');
      return entry.querySelector('form').id;
    },'CITEST LW '+surface+' scheduled call');
    const completionForm='#'+completionId;
    const emptyOutcomeDisabled=await page.$eval(completionForm+' [type="submit"]',el=>el.disabled);
    if(!emptyOutcomeDisabled){await click(completionForm+' [type="submit"]');await ready();assert(await page.$$eval(completionForm+' .help-block,'+completionForm+' .q-field__messages',els=>els.some(el=>el.getClientRects().length&&/required|cannot be empty|please enter/i.test(el.innerText))),'Empty outcome has an adjacent validation message');}
    assert.equal(sql(`SELECT status_id FROM crm_activity WHERE activity_id=${q(scheduled[0].activity_id)};`),'Scheduled','Empty completion cannot update status');
    await page.locator(completionForm+' input[name="outcome"]').fill('Confirmed the requirements and next step');
    await click(completionForm+' [type="submit"]');
    await ready();
    assert.equal(sql(`SELECT status_id FROM crm_activity WHERE activity_id=${q(scheduled[0].activity_id)};`),'Completed');
    assert((await page.$eval('#crm-lead-detail',el=>el.innerText)).includes('Workspace earlier note'),'Earlier activity retained');
    pass(surface+': schedule, note, complete and earlier activity history');
    console.log('CHECK: '+surface+' create/save-and-add/retry');
    const token=surface==='apps'?tokens[0]:tokens[1];
    await go(surface); await dialog('NewLeadDialog');
    await page.waitForSelector('#NewLeadForm [name="firstName"]',{visible:true});
    await field('NewLeadForm','firstName','CITEST LW '+surface+' created'); await field('NewLeadForm','companyName','Workspace UI '+surface+' shop');
    await field('NewLeadForm','mobile',surface==='apps'?'919000006111':'919000006112');
    await field('NewLeadForm','leadSourceId','CITEST_LW_SOURCE_A'); await field('NewLeadForm','interestCategory','Software');
    // The deal value sits in the main form (not the collapsed section) and keeps its decimals (#542).
    assert(await page.$eval('#NewLeadForm [name="estimatedAmount"]',el=>el.getClientRects().length>0 && !el.closest('#NewLeadAdvanced')),'Estimated value is visible without opening More details');
    await field('NewLeadForm','estimatedAmount','1250.75');
    // Supply an idempotency token in the real form; retry the same submitted token below.
    await page.$eval('#NewLeadForm',(form,token)=>{let input=form.querySelector('[name="externalSubmissionId"]'); if(!input){input=document.createElement('input');input.type='hidden';input.name='externalSubmissionId';form.append(input);}input.value=token;},token);
    await submit('NewLeadForm','saveAndAddAnother');
    await page.waitForSelector('#NewLeadForm [name="firstName"]',{visible:true});
    assert.equal(await page.$eval('#NewLeadForm [name="firstName"]',el=>el.value),'','Save and add another clears first name');
    capture();
    const created=json(`SELECT lead_id,interest_category,lead_source_id,estimated_amount FROM lead WHERE organization_party_id='CITEST_ORG_A' AND mobile=${q(surface==='apps'?'919000006111':'919000006112')}`);
    assert.equal(created.length,1);
    assert.equal(created[0].interest_category,'Software'); assert.equal(Number(created[0].estimated_amount),1250.75); assert.equal(created[0].lead_source_id,'CITEST_LW_SOURCE_A');
    await post(surface,'createLead',{firstName:'Retry must preserve',mobile:surface==='apps'?'919000006111':'919000006112',leadSourceId:'CITEST_LW_SOURCE_A',externalSubmissionId:token});
    assert.equal(sql(`SELECT count(*) FROM lead WHERE organization_party_id='CITEST_ORG_A' AND mobile=${q(surface==='apps'?'919000006111':'919000006112')};`),'1');
    assert.equal(sql(`SELECT first_name FROM lead WHERE lead_id=${q(created[0].lead_id)};`),'CITEST LW '+surface+' created');
    pass(surface+': UI creation/save-and-add and intake retry preserve existing lead');
    console.log('CHECK: '+surface+' status transitions and actual conversion');
    // /qapps qualifies a new lead with the one-click next step; /apps goes through the Status field.
    for(const statusId of surface==='qapps'?['LeadQualified']:['LeadContacted','LeadQualified']) {
      // The list is filtered to another interest: the one-click step must not copy that filter onto the lead.
      await go(surface,{selectedLeadId:created[0].lead_id,recordTab:'overview',interestCategory:'Hardware'});
      if(surface==='qapps') { await click('#crm-lead-detail .zlw-next button::-p-text("Mark qualified")'); await ready(); }
      else { await field('WorkspaceOverviewForm','statusId',statusId); await submit('WorkspaceOverviewForm'); }
      assert(!new URL(page.url()).searchParams.get('statusId'),'Saving a status must not filter the lead list');
      assert.equal(sql(`SELECT status_id FROM lead WHERE lead_id=${q(created[0].lead_id)};`),statusId,'Overview status persists');
      assert.equal(sql(`SELECT interest_category FROM lead WHERE lead_id=${q(created[0].lead_id)};`),'Software','A status change keeps the interest');
    }
    await dialog('WorkspaceConvertDialog');
    await field('WorkspaceConvertForm','createOpportunity','Y'); await submit('WorkspaceConvertForm'); capture();
    const conversion=json(`SELECT l.status_id,p.owner_party_id,o.organization_party_id,o.lead_id FROM lead l JOIN party p ON p.party_id=l.converted_party_id JOIN sales_opportunity o ON o.sales_opportunity_id=l.converted_opportunity_id WHERE l.lead_id=${q(created[0].lead_id)}`);
    assert.equal(conversion.length,1); assert.equal(conversion[0].status_id,'LeadConverted'); assert.equal(conversion[0].owner_party_id,'CITEST_ORG_A'); assert.equal(conversion[0].organization_party_id,'CITEST_ORG_A'); assert.equal(conversion[0].lead_id,created[0].lead_id);
    pass(surface+': overview status transitions and qualified conversion create a customer plus linked opportunity');
    console.log('CHECK: '+surface+' responsive layouts and shared shell identity');
    for(const width of [390,768,1024,1440]) {
      await page.setViewport({width,height:1000}); await go(surface);
      if(width===390){
        await page.waitForFunction(()=>[...document.querySelectorAll('#crm-leads-workspace .zlw-table tr[data-lead-id]')].every(row=>{const r=row.getBoundingClientRect();return r.right<=innerWidth+2&&[...row.querySelectorAll('td')].every(td=>{const c=td.getBoundingClientRect();return c.left>=r.left-2&&c.right<=r.right+2&&td.scrollWidth<=td.clientWidth+2;});}),{timeout:10000});
        const cards=await page.$$eval('#crm-leads-workspace .zlw-table tr[data-lead-id]',rows=>rows.map(row=>({id:row.dataset.leadId,card:row.getBoundingClientRect().toJSON(),cells:[...row.querySelectorAll('td')].map(td=>({label:td.dataset.label,rect:td.getBoundingClientRect().toJSON(),scrollWidth:td.scrollWidth,clientWidth:td.clientWidth}))})));
        assert(cards.length,'Mobile lead cards contain records');writeFileSync(`${evidence}/${surface}-${width}-cells.json`,JSON.stringify(cards,null,2));
      }
      if(width===768){const wrapper='#crm-leads-workspace .zlw-table-wrap';const state=await page.$eval(wrapper,el=>({scroll:el.scrollWidth,width:el.clientWidth,overflow:getComputedStyle(el).overflowX}));if(state.scroll>state.width+2){assert(['auto','scroll'].includes(state.overflow),'Tablet lead columns remain scroll-accessible');assert(await page.$eval(wrapper,el=>{el.scrollLeft=el.scrollWidth;const moved=el.scrollLeft>0;el.scrollLeft=0;return moved;}));}}
      const beforeShell=await shell(); assert(beforeShell.length>=2,'Shared navigation exists');
      await go(surface,{selectedLeadId:'CITEST_LW_NEW',recordTab:'technical'});
      assert.deepEqual(await shell(),beforeShell,'Navbar/sidebar/CRM tabs stay stable with drawer at '+width);
      assert(await page.$eval('#crm-leads-workspace',el=>el.getBoundingClientRect().right<=innerWidth+2),'Content fits viewport '+width);
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'No page-wide overflow '+width);
      assert(await page.$eval('#crm-lead-detail',el=>el.getBoundingClientRect().width<=innerWidth+2),'Drawer fits '+width);
      await page.screenshot({path:`${evidence}/${surface}-${width}.png`,fullPage:true});
    }
    pass(surface+': responsive directory/detail and stable shared navigation at 390/768/1024/1440');
  }
  await page.setViewport({width:1440,height:1000});
  console.log('CHECK: qualified fixture conversion creates owned ERP records');
  await go('apps',{selectedLeadId:'CITEST_LW_QUALIFIED',recordTab:'overview'});
  await dialog('WorkspaceConvertDialog');
  await field('WorkspaceConvertForm','createOpportunity','Y'); await submit('WorkspaceConvertForm'); capture();
  const converted=json("SELECT l.status_id,l.converted_party_id,l.converted_opportunity_id,p.owner_party_id,o.organization_party_id,o.lead_id FROM lead l JOIN party p ON p.party_id=l.converted_party_id JOIN sales_opportunity o ON o.sales_opportunity_id=l.converted_opportunity_id WHERE l.lead_id='CITEST_LW_QUALIFIED'");
  assert.equal(converted.length,1); assert.equal(converted[0].status_id,'LeadConverted'); assert.equal(converted[0].owner_party_id,'CITEST_ORG_A'); assert.equal(converted[0].organization_party_id,'CITEST_ORG_A'); assert.equal(converted[0].lead_id,'CITEST_LW_QUALIFIED');
  assert.equal(sql(`SELECT count(*) FROM party_role WHERE party_id=${q(converted[0].converted_party_id)} AND role_type_id='Customer';`),'1');
  pass('Qualified conversion creates an owned ERP customer and linked opportunity through existing flow');
  const snapshot=()=>sql(`SELECT json_build_object(
    'lead',(SELECT json_agg(t) FROM (SELECT * FROM lead WHERE lead_id IN (${list(fixtureIds)}) ORDER BY lead_id)t),
    'technical',(SELECT json_agg(t) FROM (SELECT * FROM lead_technical_needs WHERE lead_id IN (${list(fixtureIds)}) ORDER BY lead_id)t),
    'activity',(SELECT json_agg(t) FROM (SELECT * FROM crm_activity WHERE lead_id IN (${list(fixtureIds)}) ORDER BY activity_id)t),
    'audit',(SELECT json_agg(t) FROM (SELECT * FROM crm_audit_event WHERE record_id IN (${list(fixtureIds)}) ORDER BY audit_event_id)t),
    'opportunities',(SELECT json_agg(t) FROM (SELECT sales_opportunity_id,lead_id,organization_party_id FROM sales_opportunity WHERE organization_party_id IN ('CITEST_ORG_A','CITEST_ORG_B') ORDER BY sales_opportunity_id)t),
    'customers',(SELECT json_agg(t) FROM (SELECT party_id,owner_party_id FROM party WHERE owner_party_id IN ('CITEST_ORG_A','CITEST_ORG_B') ORDER BY party_id)t));`);
  const beforeForeign=snapshot();
  console.log('CHECK: cross-organization reads and writes leave CRM database unchanged');
  await go('apps',{selectedLeadId:'CITEST_LW_FOREIGN',organizationPartyId:'CITEST_ORG_B'});
  assert(!(await page.$eval('#crm-leads-workspace',el=>el.innerText)).includes('Workspace Foreign Secret'));
  for(const [transition,values] of [['saveTechnicalNeeds',{leadId:'CITEST_LW_FOREIGN',solution:'Forbidden'}],['assignLead',{leadId:'CITEST_LW_FOREIGN',ownerUserId:'EX_JOHN_DOE'}],['completeActivity',{leadId:'CITEST_LW_FOREIGN',activityId:'CITEST_LW_FOREIGN_ACT',outcome:'Forbidden completion'}]]) await post('apps',transition,values);
  assert.equal(snapshot(),beforeForeign,'Cross-tenant writes leave DB unchanged');
  pass('Cross-organization detail and mutation attempts are blocked with unchanged database');
  const context=await browser.createBrowserContext(), readonly=await context.newPage();
  console.log('CHECK: non-admin read-only access and blocked mutation');
  await establishSession(readonly,base,'citest.lw.read',process.env.SMOKE_PASS || 'moqui');
  await readonly.goto(base+route('apps')+'?selectedLeadId=CITEST_LW_NEW&recordTab=technical',{waitUntil:'networkidle2',timeout:60000});
  await readonly.waitForSelector('#crm-leads-workspace [data-metric="total"]',{timeout:60000});
  assert.equal(await readonly.$$eval('#WorkspaceTechnicalForm [type="submit"],#WorkspaceAssignOwner,#WorkspaceScheduleForm,#WorkspaceNoteForm,#NewLeadForm',els=>els.length),0,'Read-only hides mutation controls');
  assert(await readonly.$eval('.zlw-filters select[name="assignedToUserId"]',el=>[...el.options].some(option=>option.value==='CITEST_U_A')),'Read-only user can filter by a tenant-visible owner');
  const beforeReadonly=snapshot();
  const rejected=await readonly.evaluate(async path=>{const token=document.querySelector('input[name="moquiSessionToken"]')?.value || window.moqui?.webrootVue?.moquiSessionToken; if(!token) throw new Error('Read-only request must carry its real CSRF token'); const r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({leadId:'CITEST_LW_NEW',solution:'Forbidden readonly',moquiSessionToken:token})});return r.status;},route('apps')+'/saveTechnicalNeeds');
  assert(rejected>=200); assert.equal(snapshot(),beforeReadonly,'Read-only write leaves database unchanged'); await context.close();
  pass('Non-admin read-only account can inspect and cannot mutate CRM records');
  assert.deepEqual(browserErrors,[],'No browser JavaScript errors');
  rmSync(evidence+'/failure.png',{force:true}); rmSync(evidence+'/failure.html',{force:true});
  writeFileSync(evidence+'/report.json',JSON.stringify({base,checks,browserErrors,passed:true},null,2));
} catch(error) {
  if(mainPage && !mainPage.isClosed()) {
    await mainPage.screenshot({path:evidence+'/failure.png',fullPage:true}).catch(()=>{});
    writeFileSync(evidence+'/failure.html',await mainPage.content().catch(()=>''));
  }
  writeFileSync(evidence+'/report.json',JSON.stringify({base,checks,browserErrors,passed:false,error:error.stack},null,2));
  throw error;
} finally {
  if(browser) await browser.close();
  if(seeded) { console.log('CHECK: cleaning exact fixture and captured generated IDs'); cleanup(); }
}
console.log(`PASS: ${checks.length} CRM Leads acceptance groups; evidence ${evidence}`);
