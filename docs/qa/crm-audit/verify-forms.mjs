// Native CRM form contracts, only on the loopback disposable acceptance database.
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer';
import {execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync} from 'node:fs';
import {establishSession} from '../../infra/ci/session.mjs';
assert.equal(process.env.CRM_AUDIT_DISPOSABLE,'1');
const db=process.env.CRM_AUDIT_DB;
assert(db);
const meta=JSON.parse(execFileSync('docker',['inspect',db],{encoding:'utf8'}))[0];
assert(meta.Mounts.some(m=>m.Type==='tmpfs'&&m.Destination==='/var/lib/postgresql/data') || Object.hasOwn(meta.HostConfig.Tmpfs||{},'/var/lib/postgresql/data'));
assert(meta.Config.Env.includes('POSTGRES_DB=moqui'));
const sql=q=>execFileSync('docker',['exec',db,'psql','-X','-U','moqui','-d','moqui','-Atc',q],{encoding:'utf8'}).trim();
const out=process.env.CRM_AUDIT_OUT||'/tmp/crm-audit-forms';mkdirSync(out,{recursive:true});
const b=await puppeteer.launch({headless:true,args:['--no-sandbox']});
const failures=[],passed=[];
try {
 const page=await b.newPage();await establishSession(page,'http://127.0.0.1:8080','john.doe','moqui');
 const check=async(name,run)=>{try{await run();passed.push(name);console.log('PASS',name)}catch(e){failures.push({name,error:e.message});console.error('FAIL',name,e.message.split('\n')[0])}};
 for(const surface of ['apps','qapps']) {
  await page.setViewport({width:1440,height:1000});
  await page.goto(`http://127.0.0.1:8080/${surface}/zenith/Crm/FollowUps?drawer=schedule`,{waitUntil:'networkidle2'});
  await page.waitForSelector('#ScheduleFollowUpForm');
  await check(surface+' follow-up rejection remains editable',async()=>{
   const before=sql("SELECT count(*) FROM crm_activity WHERE organization_party_id='CITEST_ORG_A'");
   await page.$eval('#ScheduleFollowUpForm',async form=>{
    const data=new FormData(form);if(!data.get('moquiSessionToken'))data.set('moquiSessionToken',window.moqui?.webrootVue?.moquiSessionToken||'');data.set('leadId','CITEST_AUDIT_MISSING_LEAD');data.set('activityType','Call');data.set('subject','QA retained purpose');data.set('dueDate','2030-01-02 10:00');
    await fetch('/apps/zenith/Crm/FollowUps/scheduleFollowUp',{method:'POST',body:data,credentials:'same-origin',redirect:'manual'});
   });
   // Quasar loads the child as .qvt. Loading its outer shell first consumes saved errors.
   const result=await page.evaluate(async surface=>{
    const response=await fetch('/'+surface+'/zenith/Crm/FollowUps'+(surface==='qapps'?'.qvt':'')+'?drawer=schedule');
    return {status:response.status,text:await response.text()};
   },surface);
   assert.equal(result.status,200);
   assert(!/No such property: message|Error rendering|FTL stack trace|ScreenRenderException/.test(result.text),'Error must render without an exception');
   assert(result.text.includes('Choose an active lead from your organization'),'Active-lead validation is shown');
   if(surface==='apps')assert(result.text.includes('QA retained purpose'),'Entered purpose is preserved');
   assert.equal(sql("SELECT count(*) FROM crm_activity WHERE organization_party_id='CITEST_ORG_A'"),before);
  });
  for(const width of [1440,390]) {
   await page.setViewport({width,height:width===390?844:1000});
   await page.goto(`http://127.0.0.1:8080/${surface}/zenith/Crm/Leads`,{waitUntil:'networkidle2'});
   await page.waitForSelector('#crm-leads-workspace');
   if(surface==='apps')await page.click('#NewLeadDialog-button');
   else await page.locator('#crm-leads-workspace .zlw-heading-actions button::-p-text("+ New lead")').click();
   await page.waitForSelector('#NewLeadForm [name=firstName]',{visible:true});
   await page.waitForNetworkIdle({idleTime:500,timeout:30000});
   await check(surface+' '+width+' lead form fits and actions remain available',async()=>{
    const layout=await page.$eval('#NewLeadForm',form=>{
     const dialog=form.closest('.modal-content,.q-card'),box=dialog.getBoundingClientRect(),input=form.querySelector('[name="firstName"]'),row=input.closest('.form-group,.form-single-field,.q-ma-sm'),save=form.querySelector('[name="submitButton"]'),r=save.getBoundingClientRect();
     const footer=form.querySelector('.zcrm-form-actions'),f=footer.getBoundingClientRect();
     const footerUnobscured=[...form.querySelectorAll('.q-field__label')].every(label=>{
      const r=label.getBoundingClientRect(),left=Math.max(r.left,f.left),right=Math.min(r.right,f.right),top=Math.max(r.top,f.top),bottom=Math.min(r.bottom,f.bottom);
      if(right<=left||bottom<=top)return true;
      return Number(getComputedStyle(footer).zIndex)>Number(getComputedStyle(label).zIndex);
     });
     return {footerUnobscured,left:box.left,right:box.right,top:box.top,bottom:box.bottom,w:innerWidth,h:innerHeight,inputWidth:input.getBoundingClientRect().width,rowWidth:row.getBoundingClientRect().width,saveBottom:r.bottom,saveTop:r.top};
    });
    assert(layout.left>=0&&layout.right<=layout.w+1,'Dialog must fit horizontally');
    assert(layout.top>=0&&layout.bottom<=layout.h+1,'Dialog must fit vertically with internal scroll');
    assert(layout.saveTop>=0&&layout.saveBottom<=layout.h,'Save lead must be visible without scrolling');
    assert(layout.inputWidth>=layout.rowWidth*.8,'Contact input uses the available row width');
    assert(layout.footerUnobscured,'Form fields must not paint over or intercept the action footer');
   });
   await page.screenshot({path:`${out}/${surface}-lead-${width}.png`});
  }
 }
 writeFileSync(out+'/results.json',JSON.stringify({passed,failures},null,2));assert.equal(failures.length,0,JSON.stringify(failures));
} finally {await b.close();}
