module.exports = async ({ a, base, check }) => {
 const page = await a.c.newPage();
 const today = new Intl.DateTimeFormat('en-CA', {
  timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'
 }).format(new Date());
 const dashboards = [
  'Dashboard','Contacts/ContactsDashboard','sales/SalesDashboard','Inventory/InventoryDashboard',
  'Accounting/AcctgDashboard','Hr/HrDashboard','tax/TaxDashboard','pos/OwnerDashboard','pos/Dashboard'
 ];
 const range = async () => Promise.all(['dashDate','dashDateTo'].map(name =>
  page.locator('input[type=date][name='+name+']').first().inputValue()));
 try {
  for (const shell of ['apps','qapps']) {
   const root = base+'/'+shell+'/zenith/';
   for (const dashboard of dashboards) {
    await page.goto(root+dashboard,{waitUntil:'domcontentloaded'});
    const [from,to] = await range();
    check(shell+' '+dashboard+' opens on the current local day',from===today&&to===today,{from,to,today});
    if (dashboard==='Dashboard') check(shell+' Home opens on today\'s sales by hour',
     await page.locator('[data-graph=sales]').getAttribute('aria-pressed')==='true'&&
     JSON.parse(await page.locator('#homeDashboard').getAttribute('data-config')).sales.unit==='hour');
    if (dashboard==='pos/OwnerDashboard') check(shell+' Owner Overview defaults to the Today chart',
     await page.locator('.biz-tab.on').getAttribute('data-t')==='today');
    await page.goto(root+dashboard+'?dateMode=custom&dashDate=2024-09-04&dashDateTo=2024-09-06',{waitUntil:'domcontentloaded'});
    const [selectedFrom,selectedTo] = await range();
    check(shell+' '+dashboard+' preserves an explicit date range',
     selectedFrom==='2024-09-04'&&selectedTo==='2024-09-06',{selectedFrom,selectedTo});
   }
   for (const dashboard of ['sales/SalesDashboard','Inventory/InventoryDashboard']) {
    await page.goto(root+dashboard+'?dateMode=all',{waitUntil:'domcontentloaded'});
    const [from,to] = await range();
    check(shell+' '+dashboard+' preserves All time',!from&&!to,{from,to});
   }
   // Every dashboard shares one date bar; All Time runs from the first record to today.
   for (const dashboard of ['Dashboard','sales/SalesDashboard','Hr/HrDashboard','Contacts/ContactsDashboard','pos/Dashboard','pos/OwnerDashboard','kot/KotDashboard','tax/TaxDashboard']) {
    await page.goto(root+dashboard,{waitUntil:'domcontentloaded'});
    await page.locator('.z-periods').waitFor();
    const tabs = (await page.locator('.z-periods > a, .z-period-custom > summary').allTextContents()).map(text => text.trim()).join();
    check(shell+' '+dashboard+' has the shared date bar',tabs==='Today,This Week,This Month,This Year,All Time,Custom',{tabs});
    await page.goto(root+dashboard+'?dateMode=all',{waitUntil:'domcontentloaded'});
    await page.locator('.z-periods').waitFor();
    const chosen = (await page.locator('.z-periods [aria-current]').allTextContents()).map(text => text.trim()).join();
    check(shell+' '+dashboard+' selects All Time',chosen==='All Time',{chosen});
   }
   for (const [params,label] of [['','Today'],['?period=all','All Time']]) {
    await page.goto(root+'Crm/Dashboard'+params,{waitUntil:'domcontentloaded'});
    const selection = await page.locator('.zcrm-dashboard-periods a[aria-current="true"]').textContent();
    check(shell+' CRM selects '+label,selection.trim()===label,{selection});
   }
   await page.goto(root+'pos/Kitchen/KotDashboard',{waitUntil:'domcontentloaded'});
   const kotDate=await page.locator('#kd-wrap [name=dashDate]').inputValue();
   check(shell+' KOT still opens on the current local day',kotDate===today,{kotDate,today});
  }
 } finally { await page.close(); }
};
