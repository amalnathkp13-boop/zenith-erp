/* Money entry for every shop: on without a setting, real GST bills, first account, undo, CSV. Synthetic disposable stack only; needs ReviewQa.xml. */
const {chromium}=require('playwright');const {execFileSync}=require('node:child_process');const {randomUUID}=require('node:crypto');
const fs=require('node:fs');const assert=require('node:assert/strict');const base='http://localhost:18088',out='/tmp/ideaerp-review645-qa';fs.mkdirSync(out,{recursive:true});
const pass=name=>console.log('PASS',name);const acct=base+'/apps/zenith/Accounting/';
// The app stores times in UTC, and the database may run in another time zone. So now() is asked for in UTC.
const sql=q=>execFileSync('docker',['exec','-e','PGTZ=UTC','ideaerp-accounting-qa-db-1','psql','-U','moqui','-d','moqui','-Atc',q],{encoding:'utf8'}).trim();
const quote=v=>{assert.match(v,/^[a-zA-Z0-9_-]+$/);return "'"+v+"'"};
const counts=()=>sql('select (select count(*) from payment),(select count(*) from payment_application),(select count(*) from owner_money_record),(select count(*) from financial_account_trans),(select count(*) from financial_account)');
(async()=>{const browser=await chromium.launch({channel:'chrome',headless:true});try{
 const ctx=await browser.newContext({viewport:{width:1440,height:1000},serviceWorkers:'block'});ctx.setDefaultTimeout(20000);ctx.setDefaultNavigationTimeout(60000);const page=await ctx.newPage();
 const ready=p=>p.locator('[data-owner-accounting] [data-content][aria-busy=false]').waitFor();
 const show=async(p,shell,tab)=>{await p.goto(`${base}/${shell}/zenith/Accounting/${tab}`,{waitUntil:'domcontentloaded'});await ready(p);};
 await page.goto(base+'/Login',{waitUntil:'domcontentloaded'});await page.locator('#login_form_organizationId').fill('CITEST_A');await page.locator('#login_form_username').fill('john.doe');await page.locator('#auth_password').fill('moqui');
 await Promise.all([page.waitForURL(/\/(apps|qapps)\//),page.locator('#login_form button[type=submit]').click()]);await show(page,'apps','Payments');
 const token=await page.locator('[data-owner-accounting]').getAttribute('data-token');
 const post=async(url,form)=>{const r=await ctx.request.post(base+url,{form:{moquiSessionToken:token,...form},timeout:60000});const t=await r.text();try{return JSON.parse(t)}catch{throw Error(url+' '+r.status()+' '+t.slice(0,800))}};
 const change=async(scenario,more={})=>{const r=await post('/apps/zenith/Accounting/ReviewQa/change',{scenario,...more});assert(r.changed,JSON.stringify(r));};
 const read=async(q={})=>{const d=await(await ctx.request.get(acct+'ownerData',{params:{queryJson:JSON.stringify(q)}})).json();assert(!d.error,d.error);return d};
 const today=(await read()).today,run=Date.now().toString(36).toUpperCase();
 const save=p=>post('/apps/zenith/Accounting/ownerSave',{payloadJson:JSON.stringify({date:today,requestId:randomUUID(),...p})});
 const saved=async p=>{const r=await save(p);assert(r.saved,JSON.stringify(r));return r};
 const undo=recordId=>save({kind:'REVERSE',recordId});
 const due=async id=>(await read()).invoices.find(row=>row.id===id)?.due??0;
 const balance=async id=>(await read({view:'accounts'})).accounts.find(row=>row.id===id)?.balance;
 const facts=id=>sql(`select invoice_total,coalesce(round_off_amount,0),coalesce(gst_invoice_number,'') from invoice where invoice_id=${quote(id)}`);

 // Who may record money
 await change('unset');let d=await read();assert(d.canWrite&&d.cashbookEnabled);pass('Money entry is on for a shop with nothing saved');
 await change('disable');for(const shell of ['apps','qapps']){await show(page,shell,'SupplierDues');assert.match(await page.locator('.oa-viewonly').textContent(),/switched off/);assert.equal(await page.locator('[data-action]').count(),0);}
 let before=counts();assert(!(await save({kind:'ACCOUNT',accountType:'CASH',name:'Synthetic refused',amount:'1'})).saved);assert.equal(counts(),before);pass('A shop can be switched off; both surfaces say so and nothing is saved');
 await change('unset');await change('ledger');d=await read();assert(!d.canWrite);assert.match(d.cashbookNote,/ledger/);before=counts();assert.match((await save({kind:'ACCOUNT',accountType:'CASH',name:'Synthetic refused',amount:'1'})).error,/ledger/);assert.equal(counts(),before);
 await change('resetLedger');pass('A shop that keeps a general ledger stays off until someone has checked it');

 // Support changes this in SaaS Admin, and each change is logged. The shop's own settings page saves other keys, but not this one.
 const setting=key=>sql(`select setting_value from company_settings where organization_party_id='CITEST_ORG_A' and setting_key=${quote(key)}`);
 const own=async(settingKey,settingValue)=>ctx.request.post(base+'/apps/zenith/Settings/CompanySetup/saveSetting',{form:{moquiSessionToken:token,settingKey,settingValue}});
 await own('OWNENT_CONTROL',run);assert.equal(setting('OWNENT_CONTROL'),run);await own('OWNER_CASHBOOK_ENABLED','N');assert.equal(setting('OWNER_CASHBOOK_ENABLED'),'');
 const logs=()=>Number(sql("select count(*) from saas_audit_log where tenant_id='OWNENT_TENANT' and event_type='MONEY_ENTRY_CHANGED'"));
 const choose=async(shell,moneyEntryMode,form={moquiSessionToken:token})=>ctx.request.post(`${base}/${shell}/zenith/saas-admin/TenantDetail/setMoneyEntry`,{form:{...form,tenantId:'OWNENT_TENANT',moneyEntryMode}});
 sql("insert into saas_tenant(tenant_id,organization_party_id,tenant_name,status_id,plan_id) values('OWNENT_TENANT','CITEST_ORG_A','Synthetic tenant','SaasTenantActive','CRM_ONLY') on conflict do nothing");
 try{
  await choose('apps','N',{});assert.deepEqual([setting('OWNER_CASHBOOK_ENABLED'),logs()],['',0]);await choose('apps','Y');assert.equal(logs(),0);
  await choose('apps','N');assert(!(await read()).cashbookEnabled);await choose('qapps','N');assert.equal(logs(),1);await choose('qapps','Y');assert((await read()).cashbookEnabled);assert.equal(logs(),2);
  await change('unset');await change('ledger');await choose('apps','N');assert.deepEqual([setting('OWNER_CASHBOOK_ENABLED'),logs()],['N',3]);await change('resetLedger');assert(!(await read()).cashbookEnabled);
 }finally{await change('unset');sql("delete from saas_audit_log where tenant_id='OWNENT_TENANT'");sql("delete from saas_tenant where tenant_id='OWNENT_TENANT'");sql("delete from company_settings where setting_key='OWNENT_CONTROL'");}
 pass('Support switches one shop off and on in SaaS Admin, each change is logged once, and Company Setup refuses it');

 // First use: no account yet. The payment asked for comes back after the account is added.
 const hidden=sql("select string_agg(quote_literal(fin_account_id),',') from financial_account where organization_party_id='CITEST_ORG_A' and thru_date is null");
 for(const [shell,width,height,key,amount] of [['apps',1440,1000,'A',1180],['qapps',390,844,'B',414]]){
  if(key==='A')await change('supplierBills',{run});
  sql("update financial_account set thru_date=now()-interval '1 minute' where organization_party_id='CITEST_ORG_A' and thru_date is null");
  await page.setViewportSize({width,height});await show(page,shell,'SupplierDues');await page.locator('[data-search]').fill('Synthetic Traders');
  await page.locator('[data-list] [data-action=PAY]').first().click();await page.locator('input[name=accountName]').fill('Synthetic drawer '+shell+run);await page.locator('input[name=amount]').fill('5000');
  const sending=page.waitForRequest(r=>r.url().endsWith('/ownerSave'));await page.locator('[data-save]').click();assert.equal(JSON.parse(new URLSearchParams((await sending).postData()).get('payloadJson')).organizationPartyId,'CITEST_ORG_A');await page.locator('select[name=partyId]').waitFor();assert.equal(await page.locator('select[name=partyId]').inputValue(),'OWNENT_SUP');
  const bill='OWNENT_'+run+key,was=facts(bill),payments=Number(sql('select count(*) from payment'));
  await page.locator('input[name=amount]').fill(String(amount));await page.locator('[data-split] summary').click();
  for(const input of await page.locator('[data-invoice-id]').all())await input.fill(await input.getAttribute('data-invoice-id')===bill?String(amount):'');
  await page.locator('[data-save]').dblclick();await page.locator('[data-money-dialog][open]').waitFor({state:'hidden'});await ready(page);
  assert.equal(Number(sql('select count(*) from payment')),payments+1);assert.equal(await due(bill),0);assert.equal(facts(bill),was);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  pass(`${shell} ${width}px: first account, then the supplier's GST bill is paid once from its row, even with a double click`);
 }
 if(hidden)sql(`update financial_account set thru_date=null where fin_account_id in (${hidden})`);
 await page.setViewportSize({width:1440,height:1000});
 d=await read({view:'accounts'});const cash=d.accounts.find(row=>row.name==='Synthetic drawer qapps'+run).id;
 const bank=sql('select category from owner_money_record where record_id='+quote((await saved({kind:'ACCOUNT',accountType:'BANK',name:'Synthetic bank '+run,amount:'9000'})).recordId));

 // A supplier who lost the Supplier role still has to be paid
 const agency='OWNENT_'+run+'C';assert(d.suppliers.some(row=>row.id==='OWNENT_NOROLE'));await saved({kind:'PAY',partyId:'OWNENT_NOROLE',accountId:bank,method:'UPI',amount:'590',allocations:[{invoiceId:agency,amount:'590'}]});assert.equal(await due(agency),0);
 assert(!(await save({kind:'PAY',partyId:'OWNENT_NOROLE',accountId:bank,method:'UPI',amount:'5',allocations:[],advance:true})).saved);pass('An open bill of a contact without the role is listed and can be paid');

 // Real Sales bills
 const workspace=async id=>{const r=JSON.parse(await(await ctx.request.get(base+'/apps/zenith/sales/FindInvoice/workspace'+(id?'?invoiceId='+id:''))).text());return id?r.record:r};
 const act=async(action,p)=>{const r=await post('/apps/zenith/sales/FindInvoice/updateWorkspace',{workspaceAction:action,payloadJson:JSON.stringify(p)});assert(r.record,JSON.stringify(r).slice(0,500));return r.record};
 const sales=await workspace(),customer=Object.keys(sales.customers)[0];let serial=0;
 const sell=(rate,tax,qty=2,discount=0,action='finalize')=>act(action,{id:null,ref:'OE'+run+(++serial),customer,customerSnapshot:sales.customers[customer],date:today,valid:today,docType:'Tax Invoice',facilityId:sales.shops[0]?.id||'',taxEnabled:true,rcm:false,export:false,payment:'Due on receipt',freight:'',note:'synthetic',meta:{},
  lines:[{description:'Sample notebook',product:'',qty,rate,discount,tax,unitId:'base',unitLabel:'Unit',unitFactor:1,salesMode:'RETAIL'}]});
 const collect=(parts,amount)=>saved({kind:'RECEIVE',partyId:customer,accountId:cash,method:'CASH',amount:String(amount??Object.values(parts).reduce((a,b)=>a+b,0)),allocations:Object.entries(parts).map(([invoiceId,amount])=>({invoiceId,amount:String(amount)}))});
 const debitOf=id=>sql(`select invoice_id from invoice where original_invoice_id=${quote(id)} and invoice_type_enum_id='InvoiceSalesDebit'`);
 const both=async(id,left)=>{assert.equal((await workspace(id)).due,left);assert.equal(await due(id),left);};
 for(const [name,rate,tax,total,first] of [['without GST',50,0,100,100],['with GST, in two parts',50,18,118,18],['with GST and round-off',50.33,18,119,119]]){
  const bill=await sell(rate,tax),was=facts(bill.id);assert.equal(bill.due,total);await collect({[bill.id]:first});if(first<total){await both(bill.id,total-first);await collect({[bill.id]:total-first});}await both(bill.id,0);assert.equal(facts(bill.id),was);pass('Sales bill '+name+' is collected in Accounting; its number and total stay');
 }
 const half=await sell(50,0);sql(`update invoice set invoice_total=5.025,unpaid_total=5.025 where invoice_id=${quote(half.id)}`);assert.equal(await due(half.id),5.03);await collect({[half.id]:5.03});
 assert.equal(sql(`select status_id,unpaid_total::numeric(18,3) from invoice where invoice_id=${quote(half.id)}`),'InvoicePmtRecvd|0.000');pass('A bill that ends in half a paisa closes when the amount asked for is received');
 let bill=await sell(50,18);bill=await act('payment',{id:bill.id,version:bill.version,amount:40,method:'Cash',reference:'synthetic',requestId:randomUUID()});await both(bill.id,78);await collect({[bill.id]:78});await both(bill.id,0);pass('The rest of a bill part-paid on the Sales page is collected in Accounting');
 const amend=async qty=>{const r=await sell(50,18);return act('amend',{id:r.id,version:r.version,requestId:randomUUID(),reason:'Bill was wrong',lines:[{key:r.lines[0].key,qty,rate:r.lines[0].nowRate}]})};
 bill=await amend(1);await both(bill.id,59);await collect({[bill.id]:59});await both(bill.id,0);
 bill=await amend(3);assert.equal(bill.due,177);const note=debitOf(bill.id);assert.equal(await due(bill.id)+await due(note),177);
 await collect({[bill.id]:await due(bill.id),[note]:await due(note)});assert.equal((await workspace(bill.id)).due,0);pass('Changed bills ask for the new amount: credit notes come off, debit notes are added');
 // What is stored counts too: Home, the aging report and a reprint read it.
 const doc=id=>sql(`select status_id,coalesce(applied_payments_total,0)::numeric(18,2),unpaid_total::numeric(18,2) from invoice where invoice_id=${quote(id)}`),hand=id=>'OWNENT_CN_'+id;
 const closed=(id,total)=>assert.equal(doc(id),`InvoicePmtRecvd|${total}.00|0.00`),stands=(id,used,left)=>assert.equal(doc(id),`InvoiceFinalized|${used}.00|${left}.00`);
 bill=await sell(50,18);await change('creditNote',{invoiceId:bill.id});await both(bill.id,100);assert(!(await save({kind:'RECEIVE',partyId:customer,accountId:cash,method:'CASH',amount:'118',allocations:[{invoiceId:bill.id,amount:'118'}]})).saved);await collect({[bill.id]:100});await both(bill.id,0);closed(bill.id,118);closed(hand(bill.id),18);
 // A note with a third decimal, as in a foreign currency, closes too.
 bill=await sell(50,18);await change('creditNote',{invoiceId:bill.id});sql(`update invoice set invoice_total=18.004,round_off_amount=0,unpaid_total=18.004 where invoice_id=${quote(hand(bill.id))}`);await collect({[bill.id]:100});closed(bill.id,118);closed(hand(bill.id),18);
 bill=await sell(50,18);await change('creditNote',{invoiceId:bill.id});await collect({[bill.id]:40});await both(bill.id,60);stands(bill.id,58,60);closed(hand(bill.id),18);await collect({[bill.id]:60});await both(bill.id,0);closed(bill.id,118);
 bill=await amend(3);await change('creditNote',{invoiceId:bill.id});const dn=debitOf(bill.id);await collect({[bill.id]:100,[dn]:59});assert.equal((await workspace(bill.id)).due,0);closed(bill.id,118);closed(dn,59);closed(hand(bill.id),18);
 pass('A credit note made by hand is taken off before the money is asked for, and closes with its bill');
 bill=await sell(50,18,2,100,'save');await post('/apps/zenith/sales/EditInvoice/updateInvoice',{invoiceId:bill.id,statusId:'InvoiceFinalized'}).catch(()=>{});
 bill=await workspace(bill.id);assert.deepEqual([bill.actualStatus,bill.due],['InvoiceFinalized',0]);const free=facts(bill.id);bill=await act('cancel',{id:bill.id,version:bill.version,reason:'Synthetic mistake'});assert.equal(bill.actualStatus,'InvoiceCancelled');assert.equal(facts(bill.id),free);
 await change('freeTillBill',{run});assert.equal(sql(`select i.status_id,i.invoice_total::numeric(18,2) from invoice i join pos_transaction t on t.linked_invoice_id=i.invoice_id where t.transaction_id=${quote('OWNENT_TILL_'+run)}`),'InvoiceFinalized|0.00');pass('A bill with a full discount is issued, not paid, and can still be cancelled; the same for a till bill');

 // Undo
 bill=await sell(50,18);let was=facts(bill.id),start=await balance(cash);const receipt=await collect({[bill.id]:118});assert.equal(await balance(cash),start+118);
 const two=await Promise.all([undo(receipt.recordId),undo(receipt.recordId)]);assert(two.every(r=>r.saved),JSON.stringify(two));assert.equal(await balance(cash),start);await both(bill.id,118);assert.equal(facts(bill.id),was);assert.match((await undo(receipt.recordId)).message,/already/);
 await collect({[bill.id]:118});await both(bill.id,0);pass('Undo opens the bill again and takes the money back once; the right entry can follow');
 bill=await sell(50,18);was=facts(bill.id);const early=await collect({[bill.id]:118});bill=await workspace(bill.id);bill=await act('amend',{id:bill.id,version:bill.version,requestId:randomUUID(),reason:'Bill was wrong',lines:[{key:bill.lines[0].key,qty:1,rate:bill.lines[0].nowRate}]});
 assert((await undo(early.recordId)).saved);await both(bill.id,59);await collect({[bill.id]:59});await both(bill.id,0);assert.equal(facts(bill.id),was);pass('Undo on a bill that was changed after it was paid asks for the new amount');
 bill=await amend(3);const extra=debitOf(bill.id),family=async()=>[await due(bill.id),await due(extra),(await workspace(bill.id)).due];
 for(const parts of [{[bill.id]:118,[extra]:59},{[extra]:59}]){const r=await collect(parts);assert.equal((await family())[1],0);assert((await undo(r.recordId)).saved);assert.deepEqual(await family(),[118,59,177]);}pass('Undo of one receipt for a bill and its debit note opens both again');
 bill=await amend(3);const tillNote=debitOf(bill.id),tillReceipt=await collect({[tillNote]:59});await change('creditNote',{invoiceId:bill.id});
 sql(`insert into pos_transaction(transaction_id,organization_party_id,transaction_type,status_id,entry_date,linked_invoice_id) values(${quote('OWNENT_LINK_'+run)},'CITEST_ORG_A','Sale','PtCompleted',now(),${quote(bill.id)})`);
 const free18=()=>{stands(bill.id,0,118);stands(hand(bill.id),0,18);};free18();assert((await undo(tillReceipt.recordId)).saved);free18();assert.equal(await due(tillNote),41);
 assert.match((await save({kind:'RECEIVE',partyId:customer,accountId:cash,method:'CASH',amount:'59',allocations:[{invoiceId:tillNote,amount:'59'}]})).error||'saved',/balance changed/);
 const again=await collect({[tillNote]:41});assert.equal(await due(tillNote),0);stands(bill.id,0,118);closed(tillNote,59);closed(hand(bill.id),18);assert((await undo(again.recordId)).saved);free18();stands(tillNote,0,59);
 pass('The debit note of a till bill is collected less its credit note, and undone; the till bill never changes');
 bill=await sell(50,18);await change('creditNote',{invoiceId:bill.id});const parts=[await collect({[bill.id]:40}),await collect({[bill.id]:60})];
 assert((await undo(parts[1].recordId)).saved);stands(bill.id,58,60);closed(hand(bill.id),18);await both(bill.id,60);
 assert((await undo(parts[0].recordId)).saved);stands(bill.id,0,118);stands(hand(bill.id),0,18);await both(bill.id,100);bill=await workspace(bill.id);assert.equal((await act('cancel',{id:bill.id,version:bill.version,reason:'Synthetic mistake'})).actualStatus,'InvoiceCancelled');
 bill=await sell(50,18);const before18=await collect({[bill.id]:118});await change('creditNote',{invoiceId:bill.id});assert((await undo(before18.recordId)).saved);stands(bill.id,0,118);stands(hand(bill.id),0,18);await both(bill.id,100);
 pass('Undo of the last money on a bill frees a credit note made by hand, so the bill and the note can still be cancelled');
 // An old bill with a paid total that no payment explains. Nobody knows what that money was, so it must survive.
 const paid=(id,amount)=>sql(`update invoice set applied_payments_total=${amount},unpaid_total=118-${amount} where invoice_id=${quote(id)}`);
 bill=await amend(3);const oldNote=debitOf(bill.id);paid(bill.id,40);await change('creditNote',{invoiceId:bill.id});
 assert.match((await save({kind:'RECEIVE',partyId:customer,accountId:cash,method:'CASH',amount:'59',allocations:[{invoiceId:oldNote,amount:'59'}]})).error||'saved',/reconciliation/);
 stands(bill.id,40,78);stands(oldNote,0,59);stands(hand(bill.id),0,18);
 bill=await amend(3);const laterNote=debitOf(bill.id);paid(bill.id,40);const first=await collect({[laterNote]:59});closed(laterNote,59);await change('creditNote',{invoiceId:bill.id});
 paid(bill.id,58);sql(`update invoice set applied_payments_total=18,unpaid_total=0,status_id='InvoicePmtRecvd' where invoice_id=${quote(hand(bill.id))}`); // the Sales page used the credit note
 assert((await undo(first.recordId)).saved);stands(bill.id,58,60);stands(laterNote,0,59);closed(hand(bill.id),18);
 bill=await amend(3);const besideTill=debitOf(bill.id);paid(bill.id,40);await change('creditNote',{invoiceId:bill.id});
 sql(`insert into pos_transaction(transaction_id,organization_party_id,transaction_type,status_id,entry_date,linked_invoice_id) values(${quote('OWNENT_OLD_'+run)},'CITEST_ORG_A','Sale','PtCompleted',now(),${quote(bill.id)})`);
 assert.match((await save({kind:'RECEIVE',partyId:customer,accountId:cash,method:'CASH',amount:'41',allocations:[{invoiceId:besideTill,amount:'41'}]})).error||'saved',/reconciliation/);
 stands(bill.id,40,78);stands(besideTill,0,59);stands(hand(bill.id),0,18);
 bill=await amend(3);const shared=debitOf(bill.id),used=id=>sql(`update invoice set applied_payments_total=18,unpaid_total=0,status_id='InvoicePmtRecvd' where invoice_id=${quote(hand(id))}`);
 paid(bill.id,118);sql(`update invoice set status_id='InvoicePmtRecvd' where invoice_id=${quote(bill.id)}`);const part=await collect({[shared]:35});await change('creditNote',{invoiceId:bill.id});
 used(bill.id);sql(`update invoice set applied_payments_total=53,unpaid_total=6 where invoice_id=${quote(shared)}`); // the Sales page used the credit note on the debit note
 assert((await undo(part.recordId)).saved);stands(shared,18,41);closed(bill.id,118);closed(hand(bill.id),18);
 bill=await amend(3);const alone=debitOf(bill.id);await collect({[alone]:18});const slip=await collect({[alone]:10});await change('creditNote',{invoiceId:bill.id});
 used(bill.id);paid(bill.id,18);sql(`update invoice set status_id='InvoiceCancelled' where invoice_id=${quote(bill.id)}`); // cancelled while it held the credit note
 assert((await undo(slip.recordId)).saved);stands(alone,18,41);closed(hand(bill.id),18);assert.equal(doc(bill.id),'InvoiceCancelled|18.00|100.00');
 pass('A paid total that no payment explains is never changed: a receipt next to it is refused, and Undo takes off its own money only');
 bill=await amend(3);const gift=debitOf(bill.id);sql(`update invoice set invoice_total=0,total_taxable_amount=0,total_tax_amount=0,unpaid_total=0 where invoice_id=${quote(gift)}`);await change('creditNote',{invoiceId:bill.id});
 const beside=await collect({[bill.id]:100});closed(bill.id,118);assert((await undo(beside.recordId)).saved);stands(bill.id,0,118);stands(hand(bill.id),0,18);stands(gift,0,0);
 pass('A bill with nothing to pay stays as it was when money is received and undone beside it');
 bill=await sell(50.33,18);was=facts(bill.id);await collect({[bill.id]:119});await post('/apps/zenith/sales/EditInvoice/updateInvoice',{invoiceId:bill.id,statusId:'InvoiceCancelled'}).catch(()=>{});
 assert.equal(sql(`select status_id from invoice where invoice_id=${quote(bill.id)}`),'InvoiceCancelled');assert.equal(facts(bill.id),was);pass('A bill cancelled after it was paid in Accounting keeps its number and total');
 start=await balance(cash);const other=await balance(bank),spent=(await read()).summary.expenses;
 const transfer=await saved({kind:'TRANSFER',accountId:cash,otherAccountId:bank,amount:'30'}),expense=await saved({kind:'EXPENSE',accountId:cash,amount:'12.50',category:'Transport',description:'Synthetic delivery '+run});
 const ledger=sql('select count(*) from acctg_trans');for(const r of [transfer,expense])assert((await undo(r.recordId)).saved);assert.deepEqual([await balance(cash),await balance(bank),(await read()).summary.expenses,sql('select count(*) from acctg_trans')],[start,other,spent,ledger]);
 const wrong=await saved({kind:'ACCOUNT',accountType:'CASH',name:'Synthetic mistake '+run,amount:'7'});assert((await undo(wrong.recordId)).saved);assert(!(await read()).accounts.some(row=>row.name==='Synthetic mistake '+run));
 const opening=(await read()).movements.find(row=>row.kind==='ACCOUNT'&&row.accountId===cash);assert.match((await undo(opening.recordId)).error,/other entries/);pass('Undo works for a transfer, an expense and a wrong account, and posts nothing to the ledger');
 await change('supplierBills',{run:run+'2'});const owed='OWNENT_'+run+'2A';was=facts(owed);start=await balance(bank);
 const pay=()=>saved({kind:'PAY',partyId:'OWNENT_SUP',accountId:bank,method:'BANK',amount:'1180',allocations:[{invoiceId:owed,amount:'1180'}]}),sent=await pay();assert.equal(await due(owed),0);
 assert((await undo(sent.recordId)).saved);assert.deepEqual([await due(owed),await balance(bank),facts(owed)],[1180,start,was]);assert.equal(doc(owed),'InvoiceApproved|0.00|1180.00');
 await pay();assert.equal(await due(owed),0);pass('Undo of a supplier payment opens the bill again and it can be paid again');
 await change('twoContacts',{run});const keep='OWNENT_KEEP_'+run,twin='OWNENT_TWIN_'+run;start=await balance(cash);
 const advance=(kind,amount)=>saved({kind,partyId:twin,accountId:cash,method:'CASH',amount,allocations:[],advance:true});
 // Not even a platform administrator may merge contacts of two businesses.
 const away='OWNENT_AWAY_'+run,off=()=>sql(`select coalesce(disabled,'N') from party where party_id=${quote(away)}`);
 await ctx.request.post(base+'/apps/zenith/Contacts/MergeContacts/mergeContacts',{form:{moquiSessionToken:token,survivingPartyId:keep,mergedPartyId:away}});assert.equal(off(),'N');
 const good=await advance('RECEIVE','5'),taken=await advance('RECEIVE','6'),given=await advance('PAY','7');assert((await undo(taken.recordId)).saved);assert.equal(await balance(cash),start-2);
 await ctx.request.post(base+'/apps/zenith/Contacts/MergeContacts/mergeContacts',{form:{moquiSessionToken:token,survivingPartyId:keep,mergedPartyId:twin}});
 const moved=id=>sql(`select string_agg(amount::int||status_id,',' order by amount) from payment where ${quote(id)} in (from_party_id,to_party_id)`);assert.deepEqual([moved(keep),moved(twin)],['5PmntDelivered,6PmntVoid,7PmntDelivered','']);
 assert.deepEqual((await read()).movements.filter(row=>[good.recordId,given.recordId].includes(row.recordId)).map(row=>row.partyId),[keep,keep]);assert.equal(await balance(cash),start-2);
 for(const edit of [{fromPartyId:twin},{amount:'999'}])await post('/apps/zenith/Accounting/OwnerQa/paymentEdit',{paymentId:good.paymentId,...edit}).then(r=>assert(!r.changed),()=>{});assert.equal(moved(keep),'5PmntDelivered,6PmntVoid,7PmntDelivered');
 for(const r of [good,given])assert((await undo(r.recordId)).saved);assert.equal(await balance(cash),start);pass('Two contacts with recorded and undone money can be merged; only the merge moves the contact, and advances can be undone');
 let asked=counts();assert.match((await save({kind:'ACCOUNT',accountType:'CASH',name:'Synthetic wrong business',amount:'1',organizationPartyId:'CITEST_ORG_B'})).error||'saved',/another business/);assert.equal(counts(),asked);pass('A form opened for another business is refused and saves nothing');
 // An older tab: its next read answers for the other business. The page must keep the business it shows, and say so.
 await show(page,'apps','CashBank');let older;
 await page.route('**/ownerData*',async route=>{const r=await route.fetch();await route.fulfill({response:r,json:{...await r.json(),organizationPartyId:'CITEST_ORG_B'}})});
 await page.route('**/ownerSave',route=>{older=JSON.parse(new URLSearchParams(route.request().postData()).get('payloadJson'));return route.fulfill({json:{error:'stopped by the check'}})});
 await page.locator('[data-periods] button[data-period=today]').click();await page.locator('[data-notice]').filter({hasText:'another business'}).waitFor();
 await page.locator('[data-action=ACCOUNT]:visible').first().click();await page.locator('input[name=accountName]').fill('Synthetic older tab');await page.locator('[data-save]').click();
 await page.locator('[data-form-error]').filter({hasText:'stopped by the check'}).waitFor();assert.equal(older.organizationPartyId,'CITEST_ORG_A');
 await page.unroute('**/ownerData*');await page.unroute('**/ownerSave');await show(page,'apps','Payments');
 pass('A page left open while the business changes keeps the business it shows, and says so');
 await change('ledger');await change('enable');start=await balance(cash);const booked=await saved({kind:'RECEIVE',partyId:'OWNREV_CUSTOMER',accountId:cash,method:'CASH',amount:'100',allocations:[{invoiceId:'OWNREV_GL_INV',amount:'100'}]});
 const books=()=>sql(`select count(distinct t.acctg_trans_id),sum(e.amount) filter (where e.debit_credit_flag='D')::int,count(distinct e.gl_account_id) filter (where e.net<>0) from acctg_trans t join (select *,sum(case debit_credit_flag when 'D' then amount else -amount end) over (partition by gl_account_id) net from acctg_trans_entry where acctg_trans_id in (select acctg_trans_id from acctg_trans where payment_id=${quote(booked.paymentId)} or reverse_of_acctg_trans_id in (select acctg_trans_id from acctg_trans where payment_id=${quote(booked.paymentId)}))) e on e.acctg_trans_id=t.acctg_trans_id where t.is_posted='Y'`);
 assert.equal(books(),'1|100|2');assert((await undo(booked.recordId)).saved);assert.equal(books(),'2|200|0');assert.equal(await due('OWNREV_GL_INV'),100);assert.equal(await balance(cash),start);await change('resetLedger');await change('unset');
 pass('Undo in a shop that keeps a ledger posts the opposite entry once');
 const kept=await saved({kind:'EXPENSE',accountId:cash,amount:'1',category:'Other',description:'Synthetic closed month'});await change('close');assert.match((await undo(kept.recordId)).error,/closed/);await change('reopen');
 sql(`insert into owner_money_record(record_id,organization_party_id,request_id,entry_type) values('OWNENT_FOREIGN','CITEST_ORG_B','synthetic-foreign-entry','EXPENSE') on conflict do nothing`);assert.match((await undo('OWNENT_FOREIGN')).error,/not in your business/);pass('A closed month and another business stay as they are');
 for(const [shell,width,height] of [['apps',1440,1000],['qapps',390,844]]){
  const text='Synthetic click '+shell+run;await saved({kind:'EXPENSE',accountId:cash,amount:'3',category:'Supplies',description:text});await page.setViewportSize({width,height});await show(page,shell,'OwnerExpenses');await page.locator('[data-search]').fill(text);
  await page.locator('[data-list] [data-action=REVERSE]').click();await page.screenshot({path:`${out}/undo-${shell}.png`});await page.locator('[data-save]').click();await page.locator('[data-money-dialog][open]').waitFor({state:'hidden'});await page.getByText('Entry undone.').waitFor();
  await ready(page);assert.equal(await page.locator('[data-list] [data-action=REVERSE]').count(),0);
 }
 await page.setViewportSize({width:1440,height:1000});pass('Undo works from the list on both surfaces');

 // CSV files have names a shop owner can read
 for(const [tab,heads] of [['CashBank','Date,Type,Name,Details,Category,Account,Method,Reference,Amount,Kept as advance,Status'],['CustomerDues','Type,Name,Open bills,Outstanding,Overdue'],['OwnerExpenses','Date,Expense,Category,Paid from,Amount']]){
  if(tab==='CustomerDues')await sell(50,18);await show(page,'apps',tab);const [file]=await Promise.all([page.waitForEvent('download'),page.locator('[data-export]').click()]);
  const text=fs.readFileSync(await file.path(),'utf8').replace(/^\ufeff/,'');assert.equal(text.split('\r\n')[0].replace(/"/g,''),heads);assert(text.split('\r\n').length>1);
 }
 pass('CSV files have plain column names and no record numbers');
 }finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
