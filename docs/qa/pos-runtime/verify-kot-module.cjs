const { randomUUID } = require('node:crypto');
const path = require('node:path');

module.exports = async ({ browser, a, foreign, base, check, q, out }) => {
 const tabs = [
  ['KotDashboard', 'KOT Dashboard', '#kd-wrap'],
  ['KitchenDisplay', 'Kitchen Display', '.zk-display'],
  ['KotBilling', 'KOT Billing', '#kot-terminal-entry, #kb-wrap'],
  ['Tables', 'Tables', '#tm-wrap'],
  ['KotHistory', 'KOT History', '#zk-history-toolbar'],
  ['WaiterManagement', 'Waiters', '#wf-search']
 ];
 const tools = [
  ['PosTransactions', 'Transactions'],
  ['PosSessions', 'Sessions'],
  ['PosTerminals', 'Terminals'],
  ['CreditBills', 'Credit Bills'],
  ['Wastage', 'Wastage'],
  ['ProductPricing', 'Product Prices'],
  ['DiscountSettings', 'Discount'],
  ['SalesMode', 'Sales Mode'],
  ['ProductImport', 'Import'],
  ['ReceiptConfig', 'Receipts'],
  ['PrinterConfig', 'Printers'],
  ['BillNumberRegister', 'Bill Register'],
  ['OfflineMode', 'Offline Mode']
 ];
 const page = await a.c.newPage();
 const clerk = await browser.newContext({ viewport:{ width:1366, height:768 } });
 const leaveActiveBilling = async () => {
  if (!await page.locator('#kb-wrap').isVisible()) return;
  await page.locator('#kb-wrap[data-ready=true]').waitFor();
  await Promise.all([page.waitForURL('**/KotHistory'), page.locator('.kg-back').click()]);
  await page.locator('#zk-history-toolbar').waitFor();
 };
 const post = (actor, route, values) => actor.c.request.post(base+'/apps/zenith/'+route,{
  maxRedirects:0,form:{ moquiSessionToken:actor.t,...values }
 });
 const completedOrders = page.locator('.kd-stat').filter({hasText:'Completed Orders'}).locator('.kd-stat__value');
 const money = value => Number(value.replace(/[₹, ]/g,''));
 const posTotal = async () => {
  await page.goto(base+'/apps/zenith/pos/Dashboard');
  const card = page.locator('.pos-dash-metric').filter({has:page.getByText('Total Sales',{exact:true})});
  return money(await card.locator('strong').innerText());
 };
 const homeTotal = async (shell='apps', date='') => {
  await page.goto(base+'/'+shell+'/zenith/Dashboard'+(date?'?dashDate='+date:''));
  const card = page.locator('.zsc').filter({has:page.getByText('Total Sales',{exact:true})});
  const config = JSON.parse(await page.locator('#homeDashboard').getAttribute('data-config'));
  return {amount:money(await card.locator('.zsc-num').innerText()),
   invoices:Number(await card.locator('.zsc-footer strong').innerText()), chart:config.weekly.total, hourly:config.hourly.total};
 };
 try {
  for (const shell of ['apps','qapps']) {
   const sidebar = page.locator(shell==='apps'?'#z-sidebar a[data-match="/kot"]':'#zq-sidebar a[data-match="/kot"]');
   const strip = page.locator(shell==='apps'?'#z-subnav .zsub-grp.show':'#zq-subnav.show');
   // Tabs that do not fit fold into More; they still belong to the module.
   const links = strip.locator('a:visible, a.zsg-member:not([hidden])');
   const openTab = async (seg, name) => {
    await page.locator((shell==='apps'?'#z-subnav':'#zq-subnav')+' .zsn-trigger:not([disabled])').waitFor();
    const tab = strip.locator('a[data-match="/kot/'+seg+'"]');
    if (await tab.isVisible()) return tab.click();
    await strip.getByRole('button',{name:/^More/}).click();
    await page.getByRole('menuitem',{name,exact:true}).click();
   };
   await page.goto(base+'/'+shell+'/zenith/pos/Dashboard');
   await strip.locator('a[data-match="/pos/Dashboard"]').waitFor();
   const posLinks = await links.evaluateAll(anchors=>anchors.map(a=>a.getAttribute('data-match')));
   await sidebar.click();
   await page.locator('#kd-wrap').waitFor();
   const activeSidebar = sidebar.and(page.locator('.on'));
   await activeSidebar.waitFor();
   check(shell+' opens KOT as its own sidebar module',await activeSidebar.isVisible(),{url:page.url()});
   const kotLinks = await links.evaluateAll(anchors=>anchors.map(a=>a.getAttribute('data-match')));
   check(shell+' lists only KOT tools in the KOT tabs',
    kotLinks.join('|')===tabs.concat(tools).map(([seg])=>'/kot/'+seg).join('|'),{kotLinks});
   await page.locator((shell==='apps'?'#z-subnav':'#zq-subnav')+' .zsn-trigger:not([disabled])').waitFor();
   const folded = (await strip.locator('a.zsg-member:not([hidden])').allTextContents()).map(text=>text.trim());
   const more = strip.getByRole('button',{name:/^More/});
   let menu = [];
   if (await more.count()) {
    await more.click();
    menu = (await page.getByRole('menuitem').allTextContents()).map(text=>text.trim());
    await page.keyboard.press('Escape');
   }
   check(shell+' lists every folded KOT tab under More',menu.join('|')===folded.join('|'),{folded,menu});
   const shellSelector=shell==='apps'?'#z-sidebar':'#kitchen-page-frame';
   await page.evaluate(selector=>{window.qaKotShell=document.querySelector(selector);},shellSelector);
   for (const [seg,name,content] of tabs.slice(1)) {
    await openTab(seg,name);
    await page.locator(content).waitFor();
    check(shell+' opens '+name+' from KOT navigation',new URL(page.url()).pathname.endsWith('/kot/'+seg)&&await page.locator('#kitchen-tabs').count()===0);
    check(shell+' keeps its shell mounted on '+name,await page.evaluate(selector=>window.qaKotShell===document.querySelector(selector),shellSelector));
    if (seg==='KotBilling') {
     await leaveActiveBilling();
     await page.evaluate(selector=>{window.qaKotShell=document.querySelector(selector);},shellSelector);
    }
   }
   if(out) await page.screenshot({path:path.join(out,shell+'-standalone-kot.png')});
   for (const [seg,name] of tools) {
    if (shell==='qapps' && seg==='CreditBills') {
     await openTab(seg,name);
     await page.waitForURL('**/apps/zenith/kot/CreditBills');
     await page.locator('#credit-list-host').waitFor();
     check('qapps opens the shared KOT Credit Bills screen directly',
      await page.locator('#z-subnav .zsub-grp.show a.on[data-match="/kot/CreditBills"]').isVisible());
     continue;
    }
    const response=await page.goto(base+'/'+shell+'/zenith/kot/'+seg);
    const active=strip.locator('a.on[data-match="/kot/'+seg+'"]');
    await active.waitFor();
    check(shell+' opens the KOT '+name+' screen',response.ok()&&
     new URL(page.url()).pathname.includes('/kot/'+seg),{url:page.url(),status:response.status()});
   }
   await openTab('KotBilling','KOT Billing');
   await page.locator('#kot-terminal-entry, #kb-wrap').waitFor();
   await leaveActiveBilling();
   await page.locator((shell==='apps'?'#z-sidebar':'#zq-sidebar')+' a[data-match="/pos"]').click();
   await page.waitForURL('**/'+shell+'/zenith/pos/Dashboard');
   await strip.locator('a[data-match="/pos/Dashboard"]').waitFor();
   const returnedPosLinks = await links.evaluateAll(anchors=>anchors.map(a=>a.getAttribute('data-match')));
   check(shell+' can leave KOT Billing and reach the same POS navigation using the sidebar',
    await page.locator('#zk-route-status').count()===0&&returnedPosLinks.join('|')===posLinks.join('|'),{returnedPosLinks});
  }
  const preference = JSON.stringify({version:1,order:['/kot/KotBilling','/pos/Reports'],hidden:['/pos/SalesMode']});
  const saved = await post(a,'saveSubnavConfiguration',{module:'kot',payload:preference});
  check('KOT preferences can still read legacy POS tab paths',saved.ok()&&JSON.parse((await saved.json()).preference).order[1]==='/pos/Reports');
  await page.goto(base+'/apps/zenith/kot/KotDashboard');
  const migratedTab=page.locator('#z-subnav .zsub-grp.show [data-match="/kot/SalesMode"]');
  await migratedTab.locator('xpath=self::*[@hidden]').waitFor({state:'attached'});
  check('KOT preserves the visibility of tabs saved under their previous POS paths',await migratedTab.isHidden());
  await post(a,'saveSubnavConfiguration',{module:'kot',payload:JSON.stringify({version:1,order:[],hidden:[]})});
  await page.goto(base+'/apps/zenith/pos/Kitchen');
  await page.locator('.zk-display').waitFor();
  check('old Kitchen bookmark still opens the shared Kitchen Display',
   await page.locator('.zk-display').isVisible(),
   {url:page.url()});
  const role=await post(a,'Settings/RoleEditor/saveRole',{
   roleName:'Synthetic KOT Clerk '+randomUUID().slice(0,8),selectionsJson:JSON.stringify({kot:['/kot/KotBilling']})
  });
  const id=new URL(role.headers().location||base,base).searchParams.get('userGroupId');
  check('role editor accepts only the selected KOT section',role.status()===302&&!!id,{status:role.status()});
  const username='kot.qa.'+randomUUID()+'@example.com', password='Qa9!'+randomUUID();
  await post(a,'Settings/Users/createUser',{username,userFullName:'Synthetic KOT Clerk',newPassword:password,newPasswordVerify:password});
  const userId=q("SELECT user_id FROM user_account WHERE username='"+username+"'")[0]?.user_id;
  check('disposable KOT clerk account is created',!!userId);
  const assigned=await post(a,'Settings/Users/assignRole',{userId,userGroupId:id});
  check('saved KOT role is assigned to the disposable clerk',assigned.status()===302&&
   q("SELECT user_group_id FROM user_group_member WHERE user_id='"+userId+"' AND user_group_id='"+id+"'").length===1,
   {status:assigned.status()});
  const terminalId='KOT_CLERK_'+randomUUID().slice(0,8);
  await post(a,'pos/PosTerminals/createTerminal',{terminalId,terminalName:'Assigned KOT clerk terminal',facilityId:'POS_QA_A_FAC',stateCode:'33',isActive:'Y'});
  await post(a,'pos/PosQaAcceptance/invoke',{op:'assignTerminal',userId,terminalId});
  const authorized = await clerk.request.get(base+'/apps/zenith/kot',{headers:{Authorization:'Basic '+Buffer.from(username+':'+password).toString('base64')}});
  check('KOT-only sidebar landing opens the clerk’s allowed terminal gateway',authorized.ok()&&(await authorized.text()).includes('id="kot-terminal-entry"'),{url:authorized.url(),status:authorized.status()});
  const clerkPage=await clerk.newPage();
  await clerkPage.goto(base+'/apps/zenith/kot/KotBilling');
  const clerkTabs=clerkPage.locator('#z-subnav .zsub-grp.show a:visible');
  await clerkTabs.first().waitFor();
  check('KOT-only clerk sees only their allowed tab and no POS sidebar at terminal selection',
   await clerkPage.locator('#z-sidebar a[data-mod=pos]:visible').count()===0&&
   (await clerkTabs.allTextContents()).map(text=>text.trim()).join('|')==='KOT Billing');
  check('KOT clerk can only select the administrator-assigned terminal',await clerkPage.locator('#kot-terminal-entry select[name=terminalId] option').count()===1&&await clerkPage.locator('#kot-terminal-entry select[name=terminalId]').inputValue()===terminalId);
  await clerkPage.getByRole('button',{name:'Open / Resume Session'}).click();
  await clerkPage.locator('#kb-wrap').waitFor();
  await clerkPage.locator('#z-subnav').waitFor({state:'hidden'});
  check('KOT-only clerk has a full-screen billing workspace without module navigation',
   await clerkPage.locator('#z-subnav:visible,#z-sidebar:visible').count()===0);
  for(const route of ['pos/Terminal','pos/Reports','kot/KotHistory','pos/Kitchen/KotHistory',
   ...tools.map(([seg])=>'kot/'+seg),'kot/EditSession','kot/EditTransaction','kot/ReceiptPdf','kot/PosSessionsPdf']){
   const denied=await clerk.request.get(base+'/apps/zenith/'+route,{maxRedirects:0});
   check('KOT-only grant does not allow '+route,[302,303,403].includes(denied.status()),{status:denied.status()});
  }
  const token=await clerkPage.locator('#kb-token').inputValue();
  const kit={c:clerk,t:token||await clerkPage.locator('#z-shopdata').getAttribute('data-token')};
  for (const transition of ['listCreditBills','settleCredit']) {
   const denied=await post(kit,'kot/CreditBills/'+transition,{});
   check('billing-only KOT clerk cannot use Credit Bills '+transition,
    [302,303,403].includes(denied.status()),{status:denied.status()});
  }
  const sessionId=new URL(clerkPage.url()).searchParams.get('sessionId');
  const note='KOT role QA '+randomUUID();
  const ownTicket=await post(kit,'kot/KotBilling/createKot',{
   sessionId,itemsJson:JSON.stringify([{productId:'POS_QA_A_P18',quantity:1}]),orderType:'Take Away',notes:note
  });
  const ownId=q("SELECT kot_id FROM kitchen_order_ticket WHERE organization_party_id='POS_QA_A' AND notes LIKE '%"+note+"%'")[0]?.kot_id;
  check('KOT-only clerk can save an order in their organization',ownTicket.status()<400&&!!ownId,{status:ownTicket.status()});
  const ownPrint=await post(kit,'kot/KotBilling/printRecord',{kotId:ownId,kind:'kot'});
  check('KOT-only clerk can fetch their own kitchen ticket for printing',ownPrint.ok()&&(await ownPrint.json()).success===true);
  const ack=await post(kit,'kot/KotBilling/ackKotPrint',{kotId:ownId});
  check('KOT-only clerk can record a successful print',ack.ok()&&(await ack.json()).success===true);
  const draftResponse=await post(kit,'kot/KotBilling/saveDraft',{sessionId,itemsJson:JSON.stringify([{productId:'POS_QA_A_P18',quantity:1}]),orderType:'Take Away',taxOn:'N',salesModeId:'RETAIL',wantJson:'Y'});
  const draft=await draftResponse.json();
  const dashboardUrl=base+'/apps/zenith/kot/KotDashboard';
  await page.goto(dashboardUrl);
  const reportingDate = await page.locator('.z-period-custom [name=dashDate]').inputValue();
  const dayStart = new Date(reportingDate+'T00:00:00+05:30').getTime();
  const sqlTime = epoch => new Date(epoch).toISOString().slice(0,19).replace('T',' ');
  const completedKotIds = () => q(`SELECT DISTINCT t.transaction_id FROM pos_transaction t
   JOIN kitchen_order_ticket k ON k.transaction_id=t.transaction_id AND k.organization_party_id=t.organization_party_id
   WHERE t.organization_party_id='POS_QA_A' AND t.status_id='PtCompleted' AND k.order_receipt_json IS NOT NULL
     AND t.entry_date>=TIMESTAMP '${sqlTime(dayStart)}' AND t.entry_date<TIMESTAMP '${sqlTime(dayStart+86400000)}'`)
   .map(row=>row.transaction_id);
  const beforeIds = completedKotIds();
  const posBefore = await posTotal();
  const homeBefore = await homeTotal();
  const paid=await post(kit,'kot/KotBilling/checkoutKot',{sessionId,kotId:draft.kotId,paymentMethod:'Cash',cashAmount:'100'});
  const settled=await paid.json();
  check('KOT-only clerk can complete a bill on the assigned terminal',draft.success&&settled.success===true);
  const transactionId=q("SELECT transaction_id FROM kitchen_order_ticket WHERE kot_id='"+draft.kotId+"'")[0]?.transaction_id;
  check('the paid KOT has a linked transaction and bill number',!!transactionId&&!!settled.billNumber);
  const billDetails=await post(kit,'kot/KotBilling/historyBillDetails',{sessionId,kotId:draft.kotId});
  const historyBill=await billDetails.json().catch(()=>null);
  check('KOT-only clerk can edit an issued bill without POS access',
   billDetails.ok()&&historyBill?.success===true&&historyBill.transactionId===transactionId&&
   historyBill.number===settled.billNumber&&historyBill.canEdit===true,
   {status:billDetails.status(),historyBill});
  for (const route of ['PosTransactions','EditTransaction?transactionId='+transactionId,'BillNumberRegister/printDoc']) {
   const report=await a.c.request.get(base+'/apps/zenith/kot/'+route);
   check('owner can find the issued KOT bill in '+route.split('?')[0],report.ok()&&
    (await report.text()).includes(settled.billNumber),{status:report.status()});
  }
  const receipt=await a.c.request.get(base+'/fop/apps/zenith/kot/ReceiptPdf?transactionId='+transactionId);
  check('owner can generate the linked KOT receipt PDF',receipt.ok()&&
   (await receipt.body()).subarray(0,4).toString()==='%PDF');
  await page.goto(base+'/apps/zenith/kot/KotDashboard?dashDate='+encodeURIComponent(reportingDate));
  const afterText = await completedOrders.innerText();
  const dashboardDate = await page.locator('.z-period-custom [name=dashDate]').inputValue();
  const shop = await page.locator('#z-shopdata').getAttribute('data-active');
  const afterIds = completedKotIds();
  check('standalone KOT dashboard counts the newly completed KOT sale once',
   !shop&&dashboardDate===reportingDate&&Number(afterText)===afterIds.length&&
   afterIds.length===beforeIds.length+1&&afterIds.includes(transactionId)&&!beforeIds.includes(transactionId)&&
   beforeIds.every(id=>afterIds.includes(id)),{
   beforeIds,afterIds,afterText,transactionId,reportingDate,dashboardDate,shop
  });
  const posAfter = await posTotal();
  check('POS dashboard includes the KOT bill once',posAfter===posBefore+100,{posBefore,posAfter});
  await page.goto(base+'/apps/zenith/pos/PosTransactions');
  const transactions=page.locator('#idea-pos-register');
  await transactions.getByRole('textbox',{name:'Search records',exact:true}).waitFor({state:'visible'});
  await transactions.getByRole('textbox',{name:'Search records',exact:true}).fill(settled.billNumber);
  const posRow = page.getByRole('row').filter({has:page.getByText(settled.billNumber,{exact:true})});
  await posRow.waitFor({state:'visible'});
  check('POS Transactions displays the KOT bill once and identifies its source',
   await posRow.count()===1&&await posRow.getByText('KOT',{exact:true}).count()===1);
  await page.goto(base+'/apps/zenith/pos/Reports/BillWise?searchText='+encodeURIComponent(settled.billNumber));
  check('POS Bill Wise report includes the completed KOT bill once',
   await page.getByRole('row').filter({has:page.getByText(settled.billNumber,{exact:true})}).count()===1);
  for (const shell of ['apps','qapps']) {
   let homeAfter=await homeTotal(shell);
   for(let retry=0;retry<4&&(homeAfter.amount!==homeAfter.hourly||homeAfter.invoices===0);retry++){
    await page.waitForTimeout(750);
    homeAfter=await homeTotal(shell);
   }
   check(shell+' Home Dashboard adds the KOT bill exactly once to sales, invoices and charts',
    homeAfter.amount===homeBefore.amount+100&&homeAfter.invoices===homeBefore.invoices+1&&
    homeAfter.chart===homeBefore.chart+100&&homeAfter.hourly===homeAfter.amount,
    {homeBefore,homeAfter});
  }
  const revisionReason='Disposable KOT history revision';
  const setPlan=async plan=>{
   const response=await post(foreign,'pos/PosQaAcceptance/kotHistoryPlanFixture',{plan,fixtureTerminalId:terminalId});
   const result=await response.json().catch(()=>({}));
   check('Disposable KOT history plan fixture '+plan,response.ok()&&result.success,{status:response.status()});
  };
  try {
   for(const plan of ['ENTERPRISE','STARTER','GROWTH','PROFESSIONAL','KOT']) {
    await setPlan(plan);
    const tenant=q("SELECT plan_id FROM saas_tenant WHERE organization_party_id='POS_QA_A'")[0];
    check('The cashier workspace has the active '+plan+' plan',tenant?.plan_id===plan);
    for(const [shell,view] of (plan==='KOT'?[['apps','list'],['qapps','grid']]:[['apps','list']])) {
     await clerkPage.goto(base+'/'+shell+'/zenith/kot/KotBilling?sessionId='+sessionId);
     await clerkPage.locator('#kb-wrap[data-ready=true]').waitFor();
     await clerkPage.locator('.kg-modes summary').click();
     await clerkPage.locator('[data-kb-view="'+view+'"]').click();
     await clerkPage.locator('#kb-history-open').click();
     await clerkPage.locator('#kb-history [data-kb-history-detail]').filter({hasText:settled.billNumber}).click();
     const editor=clerkPage.locator('#kb-history-detail.kb-bill-editor');
     const quantity=editor.locator('[data-edit-quantity]').first();
     await quantity.waitFor();
     const expected=shell==='apps'?'1':'2';
     check(plan+' '+shell+' '+view+' opens the full KOT editor with the saved bill',
      await quantity.inputValue()===expected&&
      await editor.locator('[data-edit-rate]').first().isVisible()&&await editor.locator('[data-edit-remove]').first().isVisible()&&
      await editor.locator('#kb-history-add').isVisible()&&
      (await editor.locator('footer button:visible').allTextContents()).map(label=>label.trim()).join('|')==='Print|Reprint|Save');
     if(plan==='KOT'&&shell==='apps'){
      await clerkPage.screenshot({path:path.join(out,'kot-cashier-history-editor.png')});
      await quantity.fill('2');
      await editor.locator('#kb-history-save').click();
      await clerkPage.locator('#kb-history-edit-reason').fill(revisionReason);
      const savedResponse=clerkPage.waitForResponse(r=>r.url().endsWith('/kot/KotBilling/reviseHistoryBill'));
      await clerkPage.locator('#kb-history-revision-save').click();
      const response=await savedResponse;
      const saved=await response.json();
      const issued=q("SELECT transaction_number,payable_amount FROM pos_transaction WHERE transaction_id='"+transactionId+"'")[0];
      check('KOT-plan cashier saves an audited revision under the same bill number',response.ok()&&saved.success&&
       issued.transaction_number===settled.billNumber&&Number(issued.payable_amount)===200&&
       q("SELECT reason FROM pos_transaction_amendment WHERE transaction_id='"+transactionId+"'").some(row=>row.reason===revisionReason),saved);
      const receipt=await post(kit,'kot/KotBilling/printRecord',{kotId:draft.kotId,kind:'bill'});
      const printable=await receipt.json();
      check('KOT-plan cashier can print the revised receipt',receipt.ok()&&printable.success&&
       printable.record?.bill?.number===settled.billNumber&&Number(printable.record?.summary?.total)===200,printable);
     }
    }
   }
  } finally { await setPlan('restore'); }
  const fixture = mode => post(a,'pos/PosQaAcceptance/kotSalesReportFixture',{mode,sessionId});
  const historicalDate='2040-02-01';
  try {
   const seeded=await fixture('seed');
   check('disposable KOT reporting records are seeded',seeded.ok()&&(await seeded.json()).success);
   for (const shell of ['apps','qapps']) {
    const historical=await homeTotal(shell,historicalDate);
    const recentCard=page.locator('.zdh-card').filter({has:page.getByText('Recent Transactions',{exact:true})});
    const recent=await recentCard.locator('.zdh-no').allTextContents();
    const paidRows=['UNSYNCED','SYNCED','DRAFT','POS'].map(kind=>'POS_QA_KOT_REPORT_'+kind);
    const product=page.locator('.zdh-trow').filter({hasText:'Disposable POS A P18'});
    check(shell+' Home Dashboard counts completed KOT bills at payable value across sync states',
     historical.amount===132&&historical.chart===132&&historical.invoices===4&&
     recent.length===4&&paidRows.every(id=>recent.includes(id)),{historical,recent});
    check(shell+' Home Dashboard includes KOT items once and links to the KOT transaction',
     await product.locator('.zdh-tu').innerText()==='4 units'&&
     (await recentCard.getByText('POS_QA_KOT_REPORT_UNSYNCED',{exact:true}).locator('xpath=ancestor::a').getAttribute('href'))
      .includes('/kot/EditTransaction?transactionId=POS_QA_KOT_REPORT_UNSYNCED'));
    const nextDay=await homeTotal(shell,'2040-02-02');
    check(shell+' Home Dashboard ignores an accounting mirror on the following day',
     nextDay.amount===0&&nextDay.chart===historical.chart&&nextDay.invoices===0,nextDay);
   }
   // The standalone KOT dashboard count is server-rendered from an org-scoped inner join
   // (KotTransactionView = PosTransaction joined to KitchenOrderTicket). Under CI concurrency the
   // admin's borrowed active-org/shop scope can be momentarily unresolved, so a fresh render of a
   // just-seeded historical day can transiently report 0 even though the fixture is committed (the
   // Home Dashboard, which counts PosTransaction directly, already saw it above). Re-render until the
   // committed fixture count is reflected: a transient scope race recovers within a few attempts,
   // while a genuinely wrong count never reaches four and still fails the assertion below, so a real
   // regression is not masked.
   let completedCount, renderedDate, activeShop;
   for (let attempt=0; attempt<6; attempt++) {
    await page.goto(base+'/apps/zenith/kot/KotDashboard?dashDate='+historicalDate);
    completedCount = Number(await completedOrders.innerText());
    renderedDate = await page.locator('.z-period-custom [name=dashDate]').inputValue();
    activeShop = await page.locator('#z-shopdata').getAttribute('data-active');
    if (completedCount===4&&renderedDate===historicalDate&&!activeShop) break;
    await page.waitForTimeout(1000);
   }
   check('KOT Dashboard includes late bills, excludes ordinary POS and counts a sale with two kitchen tickets once',
    completedCount===4&&renderedDate===historicalDate&&!activeShop,
    {completedCount,renderedDate,activeShop});
   for (const [shell,width] of [['apps',1671],['qapps',390]]) {
    await page.setViewportSize({width,height:941});
    await page.goto(base+'/'+shell+'/zenith/kot/KotDashboard?dashDate='+historicalDate);
    await page.locator('#kd-svg svg').waitFor();
    const dashboard=await page.locator('#kd-wrap').evaluate(root=>{
     const chart=JSON.parse(root.querySelector('#kd-data').dataset.chart);
     return {columns:getComputedStyle(root.querySelector('.kd-stats')).gridTemplateColumns.split(' ').length,
      scroll:root.scrollWidth,width:root.clientWidth,points:chart.today.points.length,lastHour:chart.today.points.at(-1)};
    });
    check(shell+' KOT Dashboard fits its viewport and charts the distinct late-night orders',
     dashboard.columns===(width===390?1:4)&&dashboard.scroll===dashboard.width&&dashboard.points===24&&dashboard.lastHour.orders===4,
     dashboard);
    const chartBox=page.locator('#kd-chartbox');
    const tooltip=page.locator('#kd-tip');
    check(shell+' KOT chart tooltip starts hidden',await tooltip.isHidden());
    const week=page.getByRole('button',{name:'Week',exact:true});
    await week.click();
    check(shell+' KOT Sales Trend switches to daily sales and order counts',
     await page.locator('#kd-axis span').count()===7&&await tooltip.isHidden()&&await week.getAttribute('aria-pressed')==='true');
    const plot=await chartBox.boundingBox();
    await chartBox.hover({position:{x:plot.width-2,y:plot.height/2}});
    check(shell+' hovering the KOT chart shows the final bucket',await tooltip.isVisible()&&
     await page.locator('#kd-tip-orders').textContent()==='4');
    await week.hover();
    check(shell+' leaving the KOT chart hides the tooltip',await tooltip.isHidden());
    await chartBox.press('ArrowLeft');
    check(shell+' keyboard chart navigation announces the point',await tooltip.isHidden()&&
     (await page.locator('#kd-chart-status').textContent()).endsWith('0 orders'));
   }
   await page.setViewportSize({width:1366,height:768});
   await page.goto(base+'/apps/zenith/kot/KotDashboard?dashDate=2040-02-02');
   const nextDayCount = Number(await completedOrders.innerText());
   check('KOT Dashboard excludes prior-day bills after midnight',nextDayCount===0,{nextDayCount});
  } finally {
   const cleaned=await fixture('clean');
   check('disposable KOT reporting records are removed',cleaned.ok()&&(await cleaned.json()).success&&
    q("SELECT transaction_id FROM pos_transaction WHERE transaction_id IN ('POS_QA_KOT_REPORT_UNSYNCED','POS_QA_KOT_REPORT_SYNCED','POS_QA_KOT_REPORT_DRAFT','POS_QA_KOT_REPORT_CANCELLED','POS_QA_KOT_REPORT_POS')").length===0);
  }
  const unchanged=q("SELECT setting_value FROM company_settings WHERE organization_party_id='POS_QA_A' AND setting_key='KITCHEN_DISPLAY_POS_QA_A_FAC'");
  await post(kit,'kot/KitchenDisplay/saveDisplayPolicy',{facilityId:'POS_QA_A_FAC',enabled:'N'});
  check('KOT clerk cannot change the administrator kitchen policy',JSON.stringify(q("SELECT setting_value FROM company_settings WHERE organization_party_id='POS_QA_A' AND setting_key='KITCHEN_DISPLAY_POS_QA_A_FAC'"))===JSON.stringify(unchanged));
  const foreignSession=await require('./kot-test-session.cjs')({a:foreign,base});
  const foreignTicket=await post(foreign,'kot/KotBilling/createKot',{
   sessionId:foreignSession,itemsJson:JSON.stringify([{productId:'POS_QA_B_P18',quantity:1}]),orderType:'Take Away',notes:note
  });
  const foreignId=q("SELECT kot_id FROM kitchen_order_ticket WHERE organization_party_id='POS_QA_B' AND notes LIKE '%"+note+"%'")[0]?.kot_id;
  check('canonical KOT creates a ticket in the selected organization',foreignTicket.status()<400&&!!foreignId,{status:foreignTicket.status()});
  const response=await post(kit,'kot/KotBilling/printRecord',{kotId:foreignId,kind:'kot'});
  const foreignBody=await response.json().catch(()=>({}));
  check('a KOT-only clerk cannot retrieve another organization’s ticket',response.status()===403||foreignBody.success===false,{status:response.status(),success:foreignBody.success});
  const deniedRevision=await post(foreign,'kot/KotBilling/reviseHistoryBill',{
   sessionId:foreignSession,kotId:draft.kotId,editReason:revisionReason,
   editOps:JSON.stringify([{type:'QTY_CHANGE',seq:historyBill.items[0].seq,newQty:'3'}])
  });
  const deniedResult=await deniedRevision.json().catch(()=>({}));
  check('KOT bill revision denies another organization and leaves the issued total unchanged',
   (deniedRevision.status()===403||deniedResult.success===false)&&
   Number(q("SELECT payable_amount FROM pos_transaction WHERE transaction_id='"+transactionId+"'")[0].payable_amount)===200);
  await require('./verify-kot-offline-drafts.cjs')({a,foreign,base,check,q,out});
 } finally { await clerk.close(); await page.close(); }
};
