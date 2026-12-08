const path = require('node:path');
const fs = require('node:fs');

module.exports = async ({a, foreign, base, check, q, invoke, out}) => {
 const page = await a.c.newPage();
 const row = id => q(`SELECT * FROM pos_session WHERE session_id='${id}'`)[0];
 const fact = label => page.locator('.pos-session-summary .pos-session-facts > div').filter({has:page.locator('dt', {hasText:new RegExp(`^${label}$`)})}).locator('dd').innerText();
 const go = async (shell, id) => {
  await page.goto(`${base}/${shell}/zenith/pos/EditSession?sessionId=${id}`, {waitUntil:'networkidle'});
  await page.locator('.pos-session-summary').waitFor();
 };
 const submit = async (transition, form) => {
  await Promise.all([
   page.waitForResponse(r => r.request().method()==='POST' && new URL(r.url()).pathname.endsWith('/'+transition)),
   page.locator('#'+form).locator('[type=submit]').click(),
  ]);
  await page.waitForLoadState('networkidle');
 };
 try {
  for (const shell of ['apps','qapps']) {
   const session = await invoke('open', {terminalId:'POS_QA_A_TERM2',openingCash:'500'});
   await go(shell,session.sessionId);
   check(shell+' session has three reference cards',await page.locator('.pos-session-summary > .pos-session-card').count()===3);
   check(shell+' summary preserves cash and zero counts',await fact('Opening cash')==='₹500.00' && await fact('Total sales')==='₹0.00' && await fact('Transactions')==='0');
   check(shell+' uncounted cash stays unknown',await fact('Closing cash')==='Not yet closed' && row(session.sessionId).closing_cash===null);
   const before=row(session.sessionId);
   for (const width of [390,768,1366,1920]) {
    await page.setViewportSize({width,height:1000});
    await page.evaluate(()=>new Promise(requestAnimationFrame));
    const layout=await page.locator('.pos-session-detail').evaluate(root=>{
     const inside=e=>{const r=e.getBoundingClientRect();return r.width>0 && r.left>=0 && r.right<=innerWidth+1;};
     const pairs=[...root.querySelectorAll('.pos-session-summary .pos-session-facts > div')];
     return {
      cardsFit:[...root.querySelectorAll('.pos-session-summary > .pos-session-card')].every(inside),
      labelsSeparate:pairs.every(e=>e.querySelector('dt').getBoundingClientRect().right+8<=e.querySelector('dd').getBoundingClientRect().left),
      valuesFit:pairs.every(e=>e.querySelector('dd').scrollWidth<=e.querySelector('dd').clientWidth+1),
      tablesFit:[...root.querySelectorAll('.pos-session-table')].every(inside),
      columns:getComputedStyle(root.querySelector('.pos-session-summary')).gridTemplateColumns.split(' ').length,
     };
    });
    check(`${shell} session layout at ${width}px`,layout.cardsFit && layout.labelsSeparate && layout.valuesFit && layout.tablesFit && layout.columns===(width<=850?1:3),layout);
    if(out && (width===390||width===1366))await page.screenshot({path:path.join(out,`session-${shell}-${width}.png`),fullPage:true});
   }
   check(shell+' viewing and resizing never changes session data',JSON.stringify(row(session.sessionId))===JSON.stringify(before));
   await page.setViewportSize({width:1366,height:900});
   await page.locator('.pos-session-header-actions button:visible').filter({hasText:'Session summary'}).click();
   await page.locator('.pos-session-dialog-summary').waitFor({state:'visible'});
   check(shell+' summary dialog shows recorded cash facts',await page.locator('.pos-session-dialog-summary').innerText().then(t=>t.includes('₹500.00')&&t.includes('Expected cash')));
   await page.keyboard.press('Escape');
   await page.locator('.pos-session-dialog-summary').waitFor({state:'hidden'});
   await page.locator('.pos-session-action-buttons button:visible').filter({hasText:'New Transaction'}).click();
   await page.locator('#NewTxnForm [name=customerName]').fill('Synthetic session UI customer');
   await submit('createTransaction','NewTxnForm');
   await page.waitForURL(url=>url.pathname.endsWith('/EditTransaction') && url.searchParams.has('transactionId'));
   const transactionId=new URL(page.url()).searchParams.get('transactionId');
   check(shell+' New Transaction retains the session',!!transactionId && q(`SELECT session_id FROM pos_transaction WHERE transaction_id='${transactionId}'`)[0]?.session_id===session.sessionId);
   await invoke('void',{transactionId});
   await go(shell,session.sessionId);
   const downloadPromise=page.waitForEvent('download');
   await page.locator('.pos-session-export').click();
   const download=await downloadPromise;
   const csv=fs.readFileSync(await download.path(),'utf8');
   check(shell+' transaction CSV exports real displayed rows',csv.includes(transactionId)&&csv.includes('Synthetic session UI customer')&&csv.includes('Subtotal'));
   await page.locator('.pos-session-detail button:visible').filter({hasText:'Add Denomination'}).click();
   const denomination=page.locator('#AddDenomForm');
   if(shell==='apps')await denomination.locator('[name=denomination]').selectOption('100');
   else {await denomination.getByRole('combobox').click();await page.getByRole('listbox').getByRole('option',{name:'₹100',exact:true}).click();}
   await denomination.locator('[name=denominationCount]').fill('2');
   await submit('saveDenomination','AddDenomForm');
   check(shell+' denomination count and amount remain correct',Number(q(`SELECT amount FROM cash_denomination WHERE session_id='${session.sessionId}' AND denomination=100 AND denomination_count=2`)[0]?.amount)===200);
   await page.locator('.pos-session-action-buttons button:visible').filter({hasText:'Close Session'}).click();
   await page.locator('#CloseSessionForm [name=closingCash]').fill('500');
   await submit('closeSession','CloseSessionForm');
   await page.locator('.pos-session-summary .pos-session-facts dd').filter({hasText:/^Closed$/}).waitFor();
   const closed=row(session.sessionId);
   check(shell+' cash reconciliation stays correct',closed.status_id==='PsClosed' && Number(closed.closing_cash)===500 && Number(closed.expected_cash)===500 && Number(closed.cash_difference)===0);
   check(shell+' closed summary shows a real zero difference',await fact('Status')==='Closed' && await fact('Cash difference')==='₹0.00');
   check(shell+' closed session hides open-session actions',await page.locator('.pos-session-action-buttons button:visible').filter({hasText:'New Transaction'}).count()===0 && await page.locator('.pos-session-action-buttons button:visible').filter({hasText:'Close Session'}).count()===0);
   const denied=await foreign.c.request.get(`${base}/${shell}/zenith/pos/EditSession?sessionId=${session.sessionId}`);
   check(shell+' foreign session access remains denied',denied.status()===403);
  }
  for(const shell of ['apps','qapps']) {
   await page.goto(`${base}/${shell}/zenith/pos/PosSessions`,{waitUntil:'networkidle'});
   await page.locator('.pos-session-filters[data-auto]').waitFor();
   check(shell+' reference sessions list is present',await page.locator('.pos-sessions-page h1').innerText()==='POS Sessions');
   check(shell+' terminal filter stays inside the active organization',await page.locator('[aria-label="Filter terminal"] option').evaluateAll(nodes=>nodes.every(n=>!n.value||n.value.startsWith('POS_QA_A_'))));
   await page.locator('[aria-label="Filter status"]').selectOption('closed');
   await page.waitForURL(url=>url.pathname===`/${shell}/zenith/pos/PosSessions`&&url.searchParams.get('sessionState')==='closed');
   await page.locator('.pos-session-filters[data-auto]').waitFor();
   const ids=await page.locator('.pos-sessions-table a.z-bluelink').allTextContents();
   check(shell+' status filter uses real scoped records',ids.length>0&&ids.every(id=>row(id.trim())?.status_id==='PsClosed'));
   await page.locator('[aria-label="Filter terminal"]').selectOption('POS_QA_A_TERM2');
   await page.waitForURL(url=>url.searchParams.get('terminalId')==='POS_QA_A_TERM2');
   await page.locator('.pos-session-filters[data-auto]').waitFor();
   check(shell+' terminal filter survives reload',await page.locator('[aria-label="Filter terminal"]').inputValue()==='POS_QA_A_TERM2');
   const policy=q("SELECT idle_session_auto_close FROM pos_org_billing_config WHERE organization_party_id='POS_QA_A'")[0].idle_session_auto_close;
   if(shell==='apps')await page.locator('#IdleSessionPolicyForm_enabled').selectOption(policy);
   else {
    await page.locator('#IdleSessionPolicyForm').getByRole('combobox').click();
    await page.getByRole('listbox').getByRole('option',{name:policy==='Y'?'Yes (enable automatic closure)':'No (explicit opt-out)',exact:true}).click();
   }
   await submit('saveIdlePolicy','IdleSessionPolicyForm');
   await page.waitForURL(url=>url.pathname===`/${shell}/zenith/pos/PosSessions`);
   check(shell+' policy form retains the real saved setting',q("SELECT idle_session_auto_close FROM pos_org_billing_config WHERE organization_party_id='POS_QA_A'")[0].idle_session_auto_close===policy);
   // Quasar applies the form redirect asynchronously after the POST response.
   // Reload the saved page before opening a modal, rather than opening the old
   // page's dialog while the SPA is replacing that page underneath it.
   await page.goto(`${base}/${shell}/zenith/pos/PosSessions`,{waitUntil:'networkidle'});
   await page.locator('.pos-sessions-pagehead button:visible').filter({hasText:'Open New Session'}).click();
   const form=page.locator('#OpenSessionForm');
   await form.waitFor({state:'visible'});
   if(shell==='apps')await form.locator('[name=terminalId]').selectOption('POS_QA_A_TERM2');
   else {await form.getByRole('combobox').click();await page.getByRole('listbox').getByRole('option',{name:'Disposable POS A terminal 2',exact:true}).click();}
   await form.locator('[name=openingCash]').fill('125');
   await submit('openSession','OpenSessionForm');
   await page.waitForURL(url=>url.pathname.endsWith('/EditSession')&&url.searchParams.has('sessionId'));
   const id=new URL(page.url()).searchParams.get('sessionId');
   check(shell+' list opens the actual newly created session',row(id)?.status_id==='PsOpen'&&Number(row(id)?.opening_cash)===125);
   await invoke('close',{sessionId:id,closingCash:'125'});
  }
 } finally {await page.close();}
};
