const assert=require('node:assert/strict'),{chromium}=require('playwright');
const base=process.env.DRIVE_UI_URL||'http://127.0.0.1:18096';
assert(['127.0.0.1','localhost'].includes(new URL(base).hostname));
assert.equal(process.env.DRIVE_UI_FIXTURE,'1');assert(process.env.SMOKE_PASS);
(async()=>{const b=await chromium.launch({channel:'msedge'});try{const c=await b.newContext(),p=await c.newPage();
await c.route('**/*',r=>['127.0.0.1','localhost'].includes(new URL(r.request().url()).hostname)?r.continue():r.abort());
await p.goto(base+'/Login');await p.locator('#login_form_organizationId').fill(process.env.DRIVE_UI_ORGANIZATION||'CITEST_A');await p.locator('#login_form_username').fill(process.env.SMOKE_USER||'john.doe');await p.locator('#login_form input[name=password]').fill(process.env.SMOKE_PASS);await p.getByRole('button',{name:'Sign in',exact:true}).click();await p.waitForURL('**/zenith/**');
await p.goto(base+'/qapps/zenith/Inventory/StockTransfers');await p.getByRole('button',{name:'Filters',exact:true}).click();await p.waitForTimeout(300);
const d=p.locator('#TransferListForm_hdialog');assert(!(await d.innerText()).includes('Template Error'));
for(const w of [320,390,768,1366,1920]){await p.setViewportSize({width:w,height:900});const r=await d.locator('.q-card').boundingBox();assert(r.x>=0&&r.x+r.width<=w+1);}
await p.setViewportSize({width:1366,height:900});
const dates=d.locator('input[name^=transferDate_]');assert.equal(await dates.count(),2);
const boxes=await dates.evaluateAll(ns=>ns.map(n=>{const r=n.closest('.q-field').getBoundingClientRect();return {x:r.x,y:r.y,w:r.width}}));assert(Math.abs(boxes[0].y-boxes[1].y)<2);assert(Math.abs(boxes[0].w-boxes[1].w)<2);
await dates.first().fill('2026-12-01');await dates.last().fill('2026-12-03');await d.getByRole('button',{name:'Find',exact:true}).click();await p.waitForTimeout(300);const u=new URL(p.url());assert(u.searchParams.get('transferDate_from').includes('2026-12-01'));assert(u.searchParams.get('transferDate_thru').includes('2026-12-03'));console.log('PASS Quasar transfer filter responsive geometry and native date search');
}finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1});
