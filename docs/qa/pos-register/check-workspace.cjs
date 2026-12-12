// Isolated browser regression for actual workspace assets. No ERP server or data writes.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
(async()=>{
 const root=path.resolve(__dirname,'../../..'),asset=path.join(root,'component/zenith-erp-app/screen/zenithstatic');
 let html=fs.readFileSync(path.join(root,'component/zenith-erp-pos/template/pos/TransactionRegister.ftl'),'utf8')
  .replace(/^<#assign.*$/gm,'').replace(/\$\{[^}]+\}/g,token=>token==='${posRoot}'?'/apps/zenith/pos/':token==='${initialView}'?'tx':token.includes('initialView')?'PosTransactions':'1');
 const bill={key:'test-1',id:'test-1',bill:'POS/QA/00001',date:'2026-12-10',time:'00:00',terminal:'Synthetic',terminalId:'test',customer:'Synthetic',type:'Sale',source:'POS',tax:0,total:100,grandTotal:100.4,paid:100,due:0,status:'Completed'};
 const gap={key:'gap:QA/4',bill:'POS/QA/00004–99999998',sequence:'POS/QA',date:'',time:'',status:'Unused',count:'99999995',total:null,ref:null};
 const data={tx:[bill,{...bill,key:'test-2',id:'test-2',bill:'POS/QA/99999999'}],reg:[{...bill,status:'Issued',ref:bill.id},gap,{...bill,key:'bill:test-2',bill:'POS/QA/99999999',status:'Issued',ref:'test-2'}],gaps:[{first:'4',last:'99999998'}],terminals:[{id:'test',name:'Synthetic'}],completeScope:true,currency:'INR<img src=x onerror="window.badCurrency=true">',scope:'Synthetic QA',shop:'Synthetic shop',fromDate:'2026-09-12',thruDate:'2026-12-10',sequences:['POS/QA'],storageKey:'synthetic-register',auditNote:'Synthetic audit'};
 const browser=await chromium.launch({headless:true,executablePath:process.env.POS_QA_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 try {
  const page=await browser.newPage(),requests=[],errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('http://127.0.0.1:18380/**',async route=>{
   const url=new URL(route.request().url());
   if(url.pathname.endsWith('/snapshot')){
    if(url.pathname.startsWith('/qapps/'))await new Promise(resolve=>setTimeout(resolve,300));
    requests.push(url.searchParams.toString());
    if(url.searchParams.get('fromDate')==='2025-01-01')return route.fulfill({status:400,json:{error:'Synthetic row limit: shorten the date range.'}});
    return route.fulfill({json:{...data,fromDate:url.searchParams.get('fromDate')||data.fromDate,thruDate:url.searchParams.get('thruDate')||data.thruDate}});
   }
   if(url.pathname.startsWith('/zenithstatic/'))return route.fulfill({path:path.join(asset,url.pathname.replace('/zenithstatic/',''))});
   const requested=url.searchParams.get('view'),initial=['tx','reg'].includes(requested)?requested:url.pathname.endsWith('/BillNumberRegister')?'reg':'tx';
   let content=html.replace('data-initial-view="tx"','data-initial-view="'+initial+'"');
   if(url.pathname.startsWith('/qapps/')){
    content=content.replaceAll('/apps/zenith/pos/','/qapps/zenith/pos/');
    // Reproduce asynchronous Quasar screen insertion followed by its data request.
    content='<html><body><script>setTimeout(()=>document.body.insertAdjacentHTML("beforeend",'+JSON.stringify(content)+'),200)</script></body></html>';
   }
   // ZenithApp loads the shared report helper in <head> on both surfaces.
   return route.fulfill({contentType:'text/html',body:'<script src="/zenithstatic/js/zenith-report-tools.js"></script>'+content});
  });
  await page.goto('http://127.0.0.1:18380/apps/zenith/pos/PosTransactions');
  const ui=page.locator('#idea-pos-register');
  await ui.locator('#loadStatus').waitFor({state:'hidden'});
  await ui.locator('#regTab').click();await ui.locator('#loadStatus').waitFor({state:'hidden'});
  assert.equal(new URL(page.url()).searchParams.get('view'),'reg');
  assert.equal(await ui.locator('#tbody tr').count(),3);
  assert.equal(await ui.locator('#stats [data-status="Unused"] b').innerText(),'99999995');
  assert.equal(await ui.locator('#stats').getByText('Missing',{exact:true}).count(),0);
  await ui.locator('#gaps').click();assert.equal(await ui.locator('#tbody tr').count(),1);
  await ui.locator('#gaps').click();
  await ui.locator('#filter').click();const dialog=ui.locator('dialog');
  assert.equal(await dialog.locator('img').count(),0);assert(!await page.evaluate(()=>window.badCurrency));
  await dialog.getByLabel('From date',{exact:true}).fill('2026-12-10');
  await dialog.getByRole('button',{name:'Apply filters',exact:true}).click();await ui.locator('#loadStatus').waitFor({state:'hidden'});
  assert(requests.at(-1).includes('fromDate=2026-12-10'));
  assert.equal(await ui.locator('#tbody tr').count(),3,'Date filter retains the server-verified undated gap range');
  await page.evaluate(()=>window.dispatchEvent(new Event('beforeprint')));assert.equal(await ui.locator('#tbody tr').count(),3);
  await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
  await ui.locator('#filter').click();
  await dialog.getByLabel('From date',{exact:true}).fill('2025-01-01');
  await dialog.getByRole('button',{name:'Apply filters',exact:true}).click();await ui.locator('#retry').waitFor({state:'visible'});
  assert(await ui.locator('#filter').isEnabled());assert(await ui.locator('#reset').isEnabled());
  await ui.locator('#reset').click();await ui.locator('#loadStatus').waitFor({state:'hidden'});
  await page.goto('http://127.0.0.1:18380/apps/zenith/pos/BillNumberRegister?view=tx');
  await ui.locator('#loadStatus').waitFor({state:'hidden'});
  assert.equal(await ui.locator('#txTab').getAttribute('aria-pressed'),'true');
  await page.goto('http://127.0.0.1:18380/qapps/zenith/pos/PosTransactions?view=reg',{waitUntil:'domcontentloaded'});
  await ui.locator('#loadStatus').waitFor({state:'hidden'});
  assert.equal(await ui.locator('#regTab').getAttribute('aria-pressed'),null,'An inserted Quasar tab can exist before initialization; the old hidden wait races');
  await ui.locator('#txTab[aria-pressed]').waitFor({state:'attached'});
  await ui.locator('#loadStatus').waitFor({state:'hidden'});
  assert.equal(await ui.locator('#regTab').getAttribute('aria-pressed'),'true');
  assert.deepEqual(errors,[]);
  console.log('PASS real workspace assets: huge-gap bounded rendering, exact counts, date reload/undated range, escaped currency, URL tabs, print and error recovery');
 } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
