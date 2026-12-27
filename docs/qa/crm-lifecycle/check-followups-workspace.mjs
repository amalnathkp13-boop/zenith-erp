// Explicit disposable-loopback acceptance. Seeds and purges exact synthetic IDs.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync} from 'node:fs';
import puppeteer from 'puppeteer';
import {establishSession} from '../../infra/ci/session.mjs';
assert.equal(process.env.CRM_FOLLOWUPS_QA_DISPOSABLE,'1');
const db=process.env.CRM_FOLLOWUPS_QA_DB;
assert.match(db,/^[a-z0-9-]+-db-1$/);
const meta=JSON.parse(execFileSync('docker',['inspect',db],{encoding:'utf8'}))[0];
assert(Object.hasOwn(meta.HostConfig.Tmpfs||{},'/var/lib/postgresql/data') || meta.Mounts.some(m=>m.Type==='tmpfs' && m.Destination==='/var/lib/postgresql/data'));
const sql=q=>execFileSync('docker',['exec',db,'psql','-U','moqui','-d','moqui','-At','-v','ON_ERROR_STOP=1','-c',q],{encoding:'utf8'}).trim();
const out=process.env.CRM_FOLLOWUPS_QA_OUTPUT||'/tmp/crm-followups-browser';mkdirSync(out,{recursive:true});
const prefix='QA_FUB_'+Date.now(),lead=prefix+'_LEAD';
const quote=x=>"'"+String(x).replaceAll("'","''")+"'";
const ids=[];const report={surfaces:[],clean:false};
const browser=await puppeteer.launch({headless:true,args:['--no-sandbox']});
try {
 sql(`INSERT INTO lead (lead_id,organization_party_id,first_name,last_name,company_name,status_id) VALUES (${quote(lead)},'CITEST_ORG_A','QA Followup','Contact','QA Workspace Company','LeadNew')`);
 for(const surface of ['apps','qapps']) {
  const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.setViewport({width:1440,height:1000});await establishSession(page,'http://127.0.0.1:8080','john.doe',process.env.CRM_QA_PASSWORD||'moqui');
  const root=`http://127.0.0.1:8080/${surface}/zenith/Crm/`;
  const go=async tail=>{await page.goto(root+tail,{waitUntil:'networkidle0'});assert(!(await page.$eval('body',e=>e.innerText)).includes('Template Error'));};
  const fill=async(selector,value)=>{await page.waitForSelector(selector);await page.click(selector);await page.$eval(selector,e=>e.select());await page.keyboard.press('Backspace');await page.type(selector,value);assert.equal(await page.$eval(selector,e=>e.value),value);};
  const pick=async(field,label,term,expected)=>{
   if(surface==='apps') {await page.click('#select2-'+field+'-container');if(term){await page.waitForSelector('.select2-container--open .select2-search__field',{visible:true});await page.type('.select2-container--open .select2-search__field',term);}await page.waitForSelector('.select2-results__option[aria-selected]',{visible:true});await page.locator('.select2-results__option[aria-selected]::-p-text("'+expected+'")').click();}
   else {
    const input='input[role=combobox][aria-label="'+label+'"]';
    await page.locator(input).click();if(term) await page.type(input,term);
    const menuId=await page.$eval(input,e=>e.getAttribute('aria-controls'));assert(menuId,'Combobox must identify its listbox');
    // Visibility alone permits a fading menu before Quasar finishes positioning it.
    // Wait only before selection; the rapid Notes click below still exercises closing-menu behavior.
    await page.waitForFunction((id,text,selector)=>{
     const menu=document.getElementById(id);if(document.querySelector(selector)?.getAttribute('aria-expanded')!=='true' || !menu || /-(enter|leave)-active/.test(menu.className) || menu.getAnimations().some(a=>a.playState==='running')) return false;
     const option=[...menu.querySelectorAll('[role=option]')].find(e=>e.textContent.trim().includes(text));
     if(!option || getComputedStyle(menu).opacity!=='1') return false;
     const box=option.getBoundingClientRect(),hit=document.elementFromPoint(box.x+box.width/2,box.y+box.height/2);
     return box.width>0 && box.height>0 && (hit===option || option.contains(hit));
    },{},menuId,expected,input);
    const optionId=await page.$eval('#'+menuId,(menu,text)=>[...menu.querySelectorAll('[role=option]')].find(e=>e.textContent.trim().includes(text))?.id,expected);assert(optionId,'Ready option must have a stable id');
    await page.evaluate(()=>{
     window.followUpPickerEvents=[];
     for(const type of ['pointerdown','click']) document.addEventListener(type,event=>{
      const option=event.target.closest('[role=option]');
      window.followUpPickerEvents.push({type,option:option?.textContent.trim()||null,optionId:option?.id||null,menu:option?.closest('[role=listbox]')?.id||null,x:event.clientX,y:event.clientY});
     },{once:true,capture:true});
    });
    await page.locator('#'+optionId).click();
   }
  };
  const shell=()=>page.evaluate(surface=>Object.fromEntries((surface==='qapps'?['#zq-sidebar','#zq-ownerview','#zq-search-input','.q-header']:['#z-sidebar','#z-ownerview','#z-search-input','#top']).map(selector=>{const e=document.querySelector(selector);if(!e)return [selector,null];const b=e.getBoundingClientRect(),s=getComputedStyle(e);return [selector,{x:Math.round(b.x),y:Math.round(b.y),width:Math.round(b.width),height:Math.round(b.height),font:s.fontFamily,size:s.fontSize,color:s.color,background:s.backgroundColor}]})),surface);
  await go('Activities');const priorShell=await shell();
  await go('FollowUps?queue=all');assert.deepEqual(await shell(),priorShell);
await page.locator('.zfu-primary').click();await page.waitForSelector('#ScheduleFollowUpForm');
  assert.equal(await page.$eval('#FollowUpDrawer',e=>e.getAttribute('role')),'dialog');
  await pick('ScheduleFollowUpForm_leadId','Lead',lead,'QA Followup Contact');
  await fill('#ScheduleFollowUpForm [name=subject]',prefix+' '+surface+' action');
  await fill('#ScheduleFollowUpForm [name=dueDate]','2031-01-15 10:30');
  await fill('#ScheduleFollowUpForm [name=description]','QA original notes');
  await page.locator('#ScheduleFollowUpForm button[type=submit]').click();
  await page.waitForFunction(()=>!document.querySelector('#ScheduleFollowUpForm'),{timeout:15000});
  const created=sql(`SELECT activity_id FROM crm_activity WHERE subject=${quote(prefix+' '+surface+' action')} AND lead_id=${quote(lead)}`);assert(created);ids.push(created);
  assert.equal(sql(`SELECT status_id||'|'||assigned_to_user_id FROM crm_activity WHERE activity_id=${quote(created)}`),'Scheduled|EX_JOHN_DOE');
  await go('FollowUps?queue=upcoming&searchText='+encodeURIComponent(prefix+' '+surface));assert.equal(await page.$$eval('.zfu-row',e=>e.length),1);assert((await page.$eval('.zfu-row-title',e=>e.textContent)).includes('Normal priority'));
  await page.locator('.zfu-open').click();await page.waitForSelector('#RescheduleFollowUpForm');
  await fill('#RescheduleFollowUpForm [name=dueDate]','2031-01-16 11:45');await fill('#RescheduleFollowUpForm [name=note]','QA customer requested later');
  await page.locator('#RescheduleFollowUpForm button[type=submit]').click();await page.waitForFunction(()=>document.querySelector('.zfu-history')?.textContent.includes('QA customer requested later'));
  assert((await page.$eval('.zfu-detail-summary',e=>e.textContent)).includes('16 Jan 2031 11:45'));
  assert((await page.$eval('.zfu-history',e=>e.textContent)).includes('To: 16 Jan 2031 11:45'));
  assert.equal(sql(`SELECT count(*) FROM crm_audit_event WHERE record_id=${quote(created)} AND action='Rescheduled' AND note='QA customer requested later'`),'1');
  await pick('CompleteFollowUpForm_outcome','Result','','Reached / discussed');
  if(surface==='qapps') {
   const closingMenus=await page.$$eval('.q-menu[class*="-leave-active"]',menus=>menus.map(menu=>getComputedStyle(menu).pointerEvents));
   assert(closingMenus.every(value=>value==='none'),'A closing result menu must not intercept the following Notes click');
  }
  assert.equal(await page.$eval('#CompleteFollowUpForm [name=outcome]',e=>e.value),'Reached');
  if(surface==='qapps') await page.evaluate(()=>{
   window.followUpNotesClick=false;
   document.addEventListener('click',event=>{window.followUpNotesClick=!!event.target.closest('#CompleteFollowUpForm textarea[name=description]');},{once:true,capture:true});
  });
  await fill('#CompleteFollowUpForm [name=description]','QA confirmed next step');
  if(surface==='qapps') assert(await page.evaluate(()=>window.followUpNotesClick),'Rapid Notes click must reach its textarea, not a closing menu option');
  assert.equal(await page.$eval('#CompleteFollowUpForm [name=outcome]',e=>e.value),'Reached','Editing Notes must preserve the selected result');
  await page.locator('#CompleteFollowUpForm button[type=submit]').click();
  await page.waitForFunction(()=>document.querySelector('.zfu')?.dataset.queue==='completed');assert.equal(sql(`SELECT status_id||'|'||outcome||'|'||description||'|'||lead_id FROM crm_activity WHERE activity_id=${quote(created)}`),'Completed|Reached|QA confirmed next step|'+lead);
  assert((await page.$eval('.zfu-history',e=>e.textContent)).includes('Completed'));
  assert((await page.$eval('.zfu-history',e=>e.textContent)).includes('QA original notes'));
  await page.keyboard.press('Escape');await page.waitForFunction(()=>!document.querySelector('#FollowUpDrawer'));
  await page.waitForFunction(()=>document.activeElement?.classList.contains('zfu-open'));
  for(const width of [1440,768,390]) {await page.setViewport({width,height:1000});await go('FollowUps?queue=completed&searchText='+encodeURIComponent(prefix));assert.equal(await page.$$eval('.zfu-row',e=>e.length),surface==='apps'?1:2);
   const geometry=await page.$eval('.zfu',e=>({left:e.getBoundingClientRect().left,right:e.getBoundingClientRect().right,scroll:e.scrollWidth,width:e.clientWidth,viewport:innerWidth}));assert(geometry.right<=width+1&&geometry.scroll<=geometry.width+1,JSON.stringify(geometry));
   await page.screenshot({path:`${out}/${surface}-${width}.png`});
  }
  await page.setViewport({width:1440,height:1000});await go('FollowUps?queue=completed&searchText='+encodeURIComponent(prefix+' '+surface));await page.locator('.zfu-open').click();await page.waitForSelector('#FollowUpDrawer');await page.keyboard.press('Tab');assert(await page.$eval('#FollowUpDrawer',e=>e.contains(document.activeElement)));await page.screenshot({path:`${out}/${surface}-completed-drawer.png`});await page.keyboard.press('Escape');await page.waitForFunction(()=>!document.querySelector('#FollowUpDrawer'));
  for(let i=0;i<26;i++){const id=prefix+'_'+surface[0]+'P'+i;ids.push(id);sql(`INSERT INTO crm_activity(activity_id,organization_party_id,lead_id,subject,activity_type,due_date,status_id,priority,assigned_to_user_id) VALUES (${quote(id)},'CITEST_ORG_A',${quote(lead)},${quote(prefix+' paging '+surface+' '+i)},'Task','2031-01-17 17:45:00','Scheduled','Low','EX_JOHN_DOE')`);}
  await go('FollowUps?queue=all&searchText='+encodeURIComponent(prefix+' paging '+surface));assert.equal(await page.$$eval('.zfu-row',e=>e.length),25);
  assert((await page.$eval('.zfu-row-title',e=>e.textContent)).includes('Low priority'));
  const nextHref=await page.locator('.zfu-pagination a::-p-text("Next")').map(e=>e.href).wait();assert.deepEqual(new URL(nextHref).searchParams.getAll('pageIndex'),['1']);
  await page.locator('.zfu-pagination a::-p-text("Next")').click();await page.waitForFunction(()=>document.querySelectorAll('.zfu-row').length===1);
  // The row appears while page 2 is still loading and moving; a click then can miss the link.
  await page.waitForNetworkIdle();
  await page.locator('.zfu-pagination a::-p-text("Previous")').click();await page.waitForFunction(()=>document.querySelectorAll('.zfu-row').length===25);
  for(const route of ['Leads','Pipeline','Activities']) {await go(route);assert(!(await page.$eval('body',e=>e.innerText)).includes('Internal Server Error'));}
  assert.deepEqual(errors,[]);report.surfaces.push({surface,schedule:true,reschedule:true,complete:true,history:true,filters:true,mobile:true,keyboard:true,regressions:true});await page.close();
 }
} catch(error) {report.error=error.stack;const active=(await browser.pages()).at(-1);if(active){report.pickerEvents=await active.evaluate(()=>window.followUpPickerEvents||[]);await active.screenshot({path:out+'/failure.png'});writeFileSync(out+'/failure.html',await active.content());}throw error;} finally {
 const captured=sql(`SELECT activity_id FROM crm_activity WHERE lead_id=${quote(lead)}`).split('\n').filter(Boolean);for(const id of captured) if(!ids.includes(id)) ids.push(id);
 for(const id of ids) {sql(`DELETE FROM crm_follow_up_reminder WHERE activity_id=${quote(id)}; DELETE FROM crm_audit_event WHERE record_type='Activity' AND record_id=${quote(id)}; DELETE FROM crm_activity WHERE activity_id=${quote(id)}`);}
 sql(`DELETE FROM lead WHERE lead_id=${quote(lead)}`);report.clean=sql(`SELECT count(*) FROM lead WHERE lead_id=${quote(lead)}`)==='0';writeFileSync(out+'/report.json',JSON.stringify(report,null,2));await browser.close();console.log(JSON.stringify(report));
}
