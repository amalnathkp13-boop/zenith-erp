// Browser regression for authored Purchase UI, using synthetic responses only.
// This checks presentation and client report scope; it does not replace Moqui/DB acceptance.
// npm install --no-save playwright; node docs/infra/ci/purchase-ui-reports.mjs
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile, mkdir} from 'node:fs/promises';
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const {chromium} = createRequire(import.meta.url)('playwright');
const root = fileURLToPath(new URL('../../../',import.meta.url));
const read = name => readFile(path.join(root,name),'utf8');
const staticRoot = 'component/zenith-erp-app/screen/zenithstatic/';
const template = (await read('component/zenith-erp-purchase/template/purchase/PurchaseDashboard.ftl'))
    .replace(/<#assign[^\n]*\n/g,'').replaceAll('${purchase}','/apps/zenith/Purchase/')
    .replaceAll('${shell}','/apps').replace('${(modCanWrite!false)?c}','true');
const assets = await read('component/zenith-erp-app/script/SharedAssets.groovy');
const styles = assets.match(/styles: \["([^"]+)"/)[1];
const today = '2026-12-28';
const baseSnapshot = {available:true,today,currency:'INR',activeShop:'',restricted:false,
    shops:[{id:'QA_SHOP',name:'QA shop'}],vendors:{QA_VENDOR:'UI test supplier'},facilities:{QA_SHOP:'QA shop'},
    bills:[],payments:[],orders:[],rfqs:[]};
const shift = days => new Date(Date.parse(today+'T00:00:00Z')+days*86400000).toISOString().slice(0,10);
const dueDays = [0,7,8,-1,-15,-16,-30,-31,-60,-61,null];
const bills = dueDays.map((days,index) => ({id:'UIQA_'+index,reference:'UIQA_'+index,vendor:'QA_VENDOR',shop:'QA_SHOP',currency:'INR',
    amount:100,paid:20,balance:80,issued:index===10?'2026-01-01':today,due:days===null?'':shift(days),match:'FullMatch',categories:{Test:100}}));
let snapshot = {...baseSnapshot,bills:[...bills,{...bills[0],id:'UIQA_USD',reference:'UIQA_USD',currency:'USD',amount:50,paid:0,balance:50}]};
let history = null; // answers by date, as the real screen does
const server = createServer(async(req,res) => {
    const url = new URL(req.url,'http://localhost');
    if (url.pathname.endsWith('/snapshot')) {
        if (history) {
            const old=url.searchParams.has('since');
            if (history.wait) await new Promise(done=>setTimeout(done,history.wait));
            if (history.fail==='all' || old && history.fail) {res.writeHead(500).end();return;}
            res.setHeader('Content-Type','application/json');
            res.end(JSON.stringify(history.off?{available:false}:{...baseSnapshot,since:old?url.searchParams.get('since'):'2025-01-01',bills:old?[...history.bills,history.old]:history.bills}));return;
        }
        res.setHeader('Content-Type','application/json');res.end(JSON.stringify(snapshot));return;
    }
    if (url.pathname.startsWith('/zenithstatic/')) {
        const name = url.pathname.slice('/zenithstatic/'.length);
        if (!/^(css|js|assets)\/[a-zA-Z0-9.-]+$/.test(name)) {res.writeHead(404).end();return;}
        res.setHeader('Content-Type',name.endsWith('.css')?'text/css':'text/javascript');
        res.end(await read(staticRoot+name));return;
    }
    res.setHeader('Content-Type','text/html');
    const content=url.searchParams.has('readOnly')?template.replace('data-can-write="true"','data-can-write="false"'):template;
    res.end('<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="'+styles+'"><script src="/zenithstatic/js/zenith-report-tools.js"></script></head><body class="body--dark">'+content+'</body></html>');
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base = 'http://127.0.0.1:'+server.address().port;
const browser = await chromium.launch({headless:true,executablePath:process.env.PURCHASE_UI_CHROME || undefined});
const page = await browser.newPage({viewport:{width:1366,height:768},acceptDownloads:true});
const errors=[];page.on('pageerror',error=>errors.push(error.message));
const evidence=process.env.PURCHASE_UI_EVIDENCE;
if(evidence)await mkdir(evidence,{recursive:true});
const dialog=page.locator('dialog[open]');
const close=async()=>{await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});};
const report = async(view,filter) => {
    await page.locator('#zc-purchase-dashboard button[data-pd-view="'+view+'"]'+(filter?'[data-filter="'+filter+'"]':'')).first().click();
    await dialog.waitFor();
};
const csv = async(selector) => {
    const [download]=await Promise.all([page.waitForEvent('download'),page.locator(selector).click()]);
    const stream=await download.createReadStream(),chunks=[];
    for await(const chunk of stream)chunks.push(chunk);
    return Buffer.concat(chunks).toString('utf8');
};
try {
    await page.goto(base+'/apps/zenith/Purchase/Dashboard');
    await page.locator('[data-pd-content]').waitFor({state:'visible'});
    const cards=page.locator('[data-pd-kpis]'),quick=page.locator('[data-pd-quick]');
    assert.match(await cards.innerText(),/11 unpaid bills/);assert.match(await cards.innerText(),/7 bills past the due date/);
    assert(await quick.isVisible()&&await page.locator('[data-pd-trend] rect.is-billed').count()===1,'Quick actions and the chart show');
    await report('bills','open');
    assert.equal(await dialog.locator('tbody tr').count(),11);
    assert.equal(await dialog.locator('thead th').count(),8);
    assert.match(await dialog.locator('.pd-report-summary').innerText(),/11.*bills/);
    assert.match(await dialog.innerText(),/880/);
    assert.equal(await dialog.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 255, 255)');
    for(const width of [1920,1366,1093,768,390]) {
        await page.setViewportSize({width,height:800});
        const fit=await dialog.evaluate(el=>{const r=el.getBoundingClientRect(),f=el.querySelector('.pd-dialog-footer').getBoundingClientRect();return r.x>=0&&r.right<=innerWidth&&r.bottom<=innerHeight&&f.bottom<=r.bottom;});
        assert(fit,'Dialog/footer fit at '+width);
    }
    await page.setViewportSize({width:1366,height:768});
    if(evidence)await page.screenshot({path:path.join(evidence,'supplier-bills.png')});
    const exported=await csv('dialog [data-pd-action="export-bill-report"]');
    for(const bill of bills)assert(exported.includes('"'+bill.id+'"'));
    await close();
    assert(await page.locator('[data-pd-kpis] button[data-filter="open"]').first().evaluate(el=>el===document.activeElement));
    await report('bills','soon');
    const soon=await dialog.locator('tbody').innerText();
    assert(soon.includes('UIQA_0')&&soon.includes('UIQA_1')&&!soon.includes('UIQA_2'),'Due today and day 7 included; day 8 excluded');
    await close();
    await report('bills','period');
    assert.equal(await dialog.locator('tbody tr').count(),10,'Period report excludes prior-period bill');
    await close();
    await report('aging');
    assert.equal(await dialog.locator('thead th').count(),8,'Six age buckets including no due date');
    assert.equal(await dialog.locator('tbody tr').count(),1);
    const ageCsv=await csv('dialog [data-pd-action="export-aging"]');
    assert(ageCsv.includes('"240","160","160","160","80","80","880","INR"'),'Aging CSV matches boundary buckets');
    if(evidence)await page.screenshot({path:path.join(evidence,'supplier-aging.png')});
    await close();
    await report('reports');
    assert.equal(await dialog.locator('.pd-report-links button').count(),6);
    const positions=await dialog.locator('.pd-report-links button').evaluateAll(buttons=>buttons.map(b=>b.getBoundingClientRect().top));
    assert(positions[0]===positions[2]&&positions[3]===positions[5]&&positions[0]<positions[3],'Three by two report choices');
    if(evidence)await page.screenshot({path:path.join(evidence,'report-menu.png')});
    for(const label of ['Payable aging','Supplier balances','Purchases by bill','Payment history','Open purchase orders','Supplier performance']) {
        await dialog.getByRole('button',{name:label,exact:true}).click();
        await dialog.getByRole('button',{name:'Close report'}).waitFor();
        await close();await report('reports');
    }
    await close();
    await page.locator('[data-pd-currency]').selectOption('USD');
    await report('aging');assert.match(await dialog.locator('.pd-report-summary').innerText(),/1.*bills/);
    assert.match(await dialog.locator('tbody').innerText(),/50/);await close();
    await page.goto(base+'/apps/zenith/Purchase/Dashboard?readOnly=1');await page.locator('[data-pd-content]').waitFor({state:'visible'});
    assert.equal(await quick.isVisible(),false,'Read-only access has no quick actions');
    await report('aging');assert.equal(await dialog.getByRole('link',{name:'New Purchase Invoice',exact:true}).count(),0,'Read-only access keeps creation hidden');
    await close();
    snapshot={...baseSnapshot};
    await page.reload();await page.locator('[data-pd-content]').waitFor({state:'visible'});
    await report('bills','open');
    assert.equal(await dialog.locator('.pd-empty').innerText(),'No matching records');
    assert.equal(await dialog.locator('thead th').count(),8,'Empty state retains headers');
    await close();
    assert(await page.getByText('No purchases or payments in this time.').isVisible()&&!await page.locator('[data-pd-trend]').isVisible(),'An empty period says so instead of drawing an empty chart');
    // The first card compares with the same days of the period before.
    for(const [amount,text] of [[80,'1 bill, 25% more than last month'],[125,'1 bill, 20% less than last month'],[100,'1 bill, same as last month'],[1,'1 bill this month']]) {
        snapshot={...baseSnapshot,bills:[bills[0],{...bills[0],id:'UIQA_NOV',issued:'2026-11-05',amount}]};
        await page.reload();await page.locator('[data-pd-content]').waitFor({state:'visible'});await page.locator('button[data-period="month"]').click();
        assert.match(await cards.innerText(),new RegExp(text));
    }
    snapshot={...baseSnapshot,bills,activeShop:'OTHER_SHOP'};
    await page.reload();await page.locator('[data-pd-content]').waitFor({state:'visible'});
    await report('aging');assert.equal(await dialog.locator('.pd-empty').count(),1,'Shop scope applies to aging');
    // Older bills that fail to load must never leave a part of All Time on screen as the whole of it.
    history={fail:true,bills:[bills[0],{...bills[1],id:'UIQA_USD2',currency:'USD'}],old:{...bills[0],id:'UIQA_OLD',reference:'UIQA_OLD',issued:'2024-01-05'}};
    const content=page.locator('[data-pd-content]'),retry=page.locator('[data-pd-action="retry"]'),period=name=>page.locator('button[data-period="'+name+'"]').click();
    await page.reload();await content.waitFor({state:'visible'});
    await period('all');await retry.waitFor({state:'visible'});
    await page.locator('[data-pd-currency]').selectOption('USD');await page.locator('[data-pd-currency]').selectOption('INR');
    assert.equal(await content.isVisible(),false,'Figures stay hidden while older bills are missing');
    await period('month');
    assert(await content.isVisible()&&!await retry.isVisible(),'A period already loaded shows again at once');
    await period('all');await retry.waitFor({state:'visible'});
    await page.locator('[data-pd-currency]').selectOption('USD');await period('month');
    assert.match(await content.innerText(),/\$/,'A currency picked while figures are hidden is used when they return');
    assert.doesNotMatch(await page.locator('[data-pd-kpis]').innerText(),/₹/);
    await page.locator('[data-pd-currency]').selectOption('INR');
    await period('all');await retry.waitFor({state:'visible'});
    history.fail=false;await retry.click();await content.waitFor({state:'visible'});
    await report('bills','period');assert.equal(await dialog.locator('tbody tr').count(),2,'All Time includes the older bill after Try again');await close();
    const status=page.locator('[data-pd-status]'),refresh=()=>page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    const dates=page.locator('[data-pd-dates]'),custom=async(from,send=true)=>{
        if(!await dates.isVisible())await page.locator('.z-period-custom summary').click();
        await dates.locator('[name="from"]').fill(from);await dates.locator('[name="to"]').fill(today);
        if(send)await dates.locator('button').click();
    };
    // Dates typed but not yet shown change nothing.
    await page.reload();await content.waitFor({state:'visible'});
    await custom(today);await custom('2023-01-01',false);
    await page.locator('[data-pd-currency]').selectOption('USD');await page.locator('[data-pd-currency]').selectOption('INR');
    await report('reports');const picked=await csv('dialog [data-pd-action="export-report"]');await close();
    assert(picked.includes(today+' to '+today),'The report keeps the dates that were shown');
    // All Time pressed while a background refresh is on its way still ends on the newest bills.
    await period('all');await content.waitFor({state:'visible'});await period('month');
    history.bills=[...history.bills,{...bills[0],id:'UIQA_NEW',reference:'UIQA_NEW'}];history.wait=400;
    const late=page.waitForResponse(/snapshot$/);await refresh();await period('all');history.wait=0;
    const newest=page.waitForResponse(/since=1900/);await late;await newest;await page.waitForTimeout(100);
    await report('bills','period');assert.equal(await dialog.locator('tbody tr').count(),3,'All Time has the newest and the oldest bill');await close();
    // The background refresh fails while older dates are missing: the message and Try again stay.
    await page.reload();await content.waitFor({state:'visible'});
    history.fail=true;await custom('2023-01-01');await retry.waitFor({state:'visible'});await refresh();await page.waitForTimeout(200);
    assert(await retry.isVisible()&&await status.isVisible()&&!await content.isVisible(),'Try again stays until older dates load');
    // The organization goes away: old figures must not come back.
    history.fail=false;await period('month');assert(await content.isVisible());
    history.off=true;await refresh();await content.waitFor({state:'hidden'});
    const back=page.waitForResponse(/snapshot/);await period('week');await back;await status.getByText('Select an active organization').waitFor();
    assert.equal(await content.isVisible(),false,'Figures of the last organization stay hidden');
    // The first load fails: Custom must ask again, not show an empty page.
    history.off=false;history.fail='all';await page.reload();await retry.waitFor({state:'visible'});
    await custom(today);await status.getByText('could not be loaded').waitFor();await retry.waitFor({state:'visible'});
    assert.equal(await content.isVisible(),false,'No empty dashboard after a failed first load');
    history.fail=false;await retry.click();await content.waitFor({state:'visible'});assert.equal(await status.isVisible(),false);
    assert.deepEqual(errors,[]);
    console.log('PASS Purchase dialogs: contrast, viewport fit, empty/populated rows, period/shop scope, aging boundaries, CSV, six report actions and Escape/focus return');
} catch(error) {
    console.error({errors,status:await page.locator('[data-pd-status]').textContent()});
    if(evidence)await page.screenshot({path:path.join(evidence,'failure.png')});
    throw error;
} finally {await browser.close();await new Promise(resolve=>server.close(resolve));}
