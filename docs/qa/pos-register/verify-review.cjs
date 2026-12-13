// Read-only browser checks against the existing disposable POS suite's authenticated manager.
const assert=require('node:assert/strict');
module.exports=async ({a,base,check})=>{
 assert(/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(base),'Disposable loopback required');
 const page=await a.c.newPage(),errors=[];
 const ready=async()=>{
  // Quasar inserts the screen after DOMContentLoaded; hidden on a missing locator resolves too early.
  await page.locator('#idea-pos-register #txTab[aria-pressed]').waitFor({state:'attached',timeout:60000});
  await page.locator('#idea-pos-register #loadStatus').waitFor({state:'hidden',timeout:60000});
 };
 page.on('pageerror',error=>errors.push(error.message));
 try {
  for(const shell of ['apps','qapps']) {
   const pos=base+'/'+shell+'/zenith/pos/';
   const standalone=await a.c.request.get(pos+'BillNumberRegister/printDoc');
   const print=await standalone.text();
   check(shell+' register print transition returns standalone printable HTML',standalone.status()===200 && /<!DOCTYPE html>/i.test(print) && /window\.print/.test(print));
   const invalid=await a.c.request.get(pos+'PosTransactions/snapshot?fromDate=2026-02-30');
   const invalidPayload=await invalid.json();
   check(shell+' invalid register date fails without widening to all history',invalid.status()===400 && Boolean(invalidPayload.error),{status:invalid.status(),error:invalidPayload.error,errors:invalidPayload.errors});
   for(const endpoint of ['printDoc','exportCsv']) {
    const bad=await a.c.request.get(pos+'BillNumberRegister/'+endpoint+'?period=custom&fromDate=2026-02-30');
    check(shell+' '+endpoint+' preserves invalid-date status',bad.status()===400 && (await bad.text()).includes('Choose valid dates'),{status:bad.status()});
   }
   await page.goto(pos+'PosTransactions',{waitUntil:'domcontentloaded'});
   const root=page.locator('#idea-pos-register');
   await ready();
   await root.locator('#regTab').click();
   await ready();
   check(shell+' register tab is retained in URL',new URL(page.url()).searchParams.get('view')==='reg');
   check(shell+' dead Missing KPI removed',!await root.locator('#stats').getByText('Missing',{exact:true}).count());
   await root.locator('#filter').click();
   const modal=root.locator('dialog');
   check(shell+' server default window is visible in filters',Boolean(await modal.getByLabel('From date',{exact:true}).inputValue()) && Boolean(await modal.getByLabel('To date',{exact:true}).inputValue()));
   const from=await modal.getByLabel('From date',{exact:true}).inputValue(),to=await modal.getByLabel('To date',{exact:true}).inputValue();
   await modal.getByRole('button',{name:'Apply filters',exact:true}).click();
   await ready();
   const snapshot=await a.c.request.get(pos+'PosTransactions/snapshot?fromDate='+from+'&thruDate='+to),data=await snapshot.json();
   check(shell+' server supplies bounded rows and summarized gaps',snapshot.status()===200 && data.tx.length<=10000 && data.reg.length<=20000 && data.reg.filter(row=>row.status==='Unused').every(row=>/^\d+$/.test(row.count)));
   await page.reload({waitUntil:'domcontentloaded'});
   await ready();
   check(shell+' reload restores selected register tab',await page.locator('#idea-pos-register #regTab').getAttribute('aria-pressed')==='true',{
    url:page.url(),initialView:await root.getAttribute('data-initial-view'),pressed:await root.locator('#regTab').getAttribute('aria-pressed')});
   await page.goto(pos+'BillNumberRegister?view=tx',{waitUntil:'domcontentloaded'});
   await ready();
   check(shell+' legacy register URL respects explicit Transactions view',await page.locator('#idea-pos-register #txTab').getAttribute('aria-pressed')==='true');
  }
  check('register review flow has no browser exceptions',errors.length===0,errors);
 } finally {await page.close();}
};
