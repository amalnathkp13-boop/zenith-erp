const {randomUUID}=require('node:crypto');

// Run with the disposable POS runtime harness. Every write uses Contacts/POS transitions.
module.exports=async function({a,base,q,check,invoke,post}) {
 const {sessionId}=await invoke('open',{terminalId:'POS_QA_A_TERM1',openingCash:'0'});
 const phone='9'+String(Date.now()).slice(-9), hiddenPhone='8'+String(Date.now()).slice(-9);
 const customerId='POSCUST_POS_QA_A_'+phone, hiddenId='POSCUST_POS_QA_A_'+hiddenPhone;
 const credits=()=>q(`SELECT transaction_id,customer_party_id FROM pos_transaction WHERE session_id='${sessionId}' AND is_credit='Y' AND status_id='PtCompleted'`);
 async function legacyCredit(name,number,partyId) {
  const cart=await invoke('cart',{sessionId,reuseOpenCart:false});
  await invoke('add',{transactionId:cart.transactionId,productId:'POS_QA_A_P18',quantity:'1',taxOn:'N'});
  const snap=await (await post('Terminal','ajaxCart',{action:'refresh',sessionId,transactionId:cart.transactionId,taxOn:'N'})).json();
  const sale={version:2,offlineId:'OFL-'+randomUUID(),checkoutAttemptId:randomUUID(),terminalId:'POS_QA_A_TERM1',sessionId,
   organizationPartyId:'POS_QA_A',userId:'POS_QA_MANAGER',ts:new Date().toISOString(),mode:'RETAIL',taxOn:'N',taxAmount:0,total:100,
   items:[{productId:'POS_QA_A_P18',qty:1,price:100,mode:'RETAIL'}],paymentMethod:'Credit',payments:[],change:0,
   sourceTransactionId:cart.transactionId,sourceRevision:snap.sourceRevision,customer:{name,phone:number,...(partyId?{partyId}:{})}};
  const response=await a.c.request.post(base+'/apps/zenith/pos/Terminal/syncOfflineTransactions',{
   data:{terminalId:sale.terminalId,moquiSessionToken:a.t,transactions:[JSON.stringify(sale)]}});
  const result=await response.json();
  check('legacy queued customer credit imports',result.syncedIds?.includes(sale.offlineId),result);
 }
 await legacyCredit('Walk-in Customer',phone);
 await legacyCredit('Synthetic canonical billing customer',phone);
 check('a named repeat customer retains the original receivable identity',
  credits().filter(row=>row.customer_party_id===customerId).length===2,credits());
 check('anonymous credit retains its accounting customer role and phone',
  q(`SELECT party_id FROM party_role WHERE party_id='${customerId}' AND role_type_id='Customer'`).length===1&&
  q(`SELECT party_id FROM party_contact_mech WHERE party_id='${customerId}'`).length===1);
 await legacyCredit('Walk-in Customer',hiddenPhone);
 await legacyCredit('Walk-in Customer',hiddenPhone,hiddenId);
 check('an explicit selected placeholder never gets rerouted to a second ledger',
  credits().filter(row=>row.customer_party_id===hiddenId).length===2&&
  !q(`SELECT party_id FROM party WHERE party_id='POSWALK_POS_QA_A_${hiddenPhone}'`).length,credits());
 const directory=await (await a.c.request.get(base+'/apps/zenith/Contacts/Customers/directoryData?quickSearch='+hiddenPhone)).json();
 check('billing-only customer stays outside the directory',!directory.rows.some(row=>row.id===hiddenId),directory);
 const named=await (await a.c.request.get(base+'/apps/zenith/Contacts/Customers/directoryData?quickSearch='+phone)).json();
 check('named customer is visible without splitting old dues',named.rows.some(row=>row.id===customerId),named);
 const picker=await (await post('Terminal','searchCustomers',{sessionId,term:hiddenPhone})).json();
 check('billing-only identity is excluded from POS selection',!picker.customers.some(row=>row.partyId===hiddenId),picker);
 const before=q(`SELECT first_name FROM person WHERE party_id='${hiddenId}'`)[0].first_name;
 await a.c.request.post(base+'/apps/zenith/Contacts/EditContact/updateContact',{
  form:{moquiSessionToken:a.t,partyId:hiddenId,contactName:'Tampered billing identity'},maxRedirects:0});
 check('direct profile update cannot mutate an excluded billing party',q(`SELECT first_name FROM person WHERE party_id='${hiddenId}'`)[0].first_name===before);
 const formula=await invoke('contact',{partyTypeEnumId:'PtyPerson',firstName:'=1+1'});
 const csv=await a.c.request.post(base+'/apps/zenith/Contacts/FindContact/export',{
  form:{moquiSessionToken:a.t,format:'csv',selectedIds:JSON.stringify([formula.partyId])}});
 check('CSV exports keep formula-like contact names literal',(await csv.text()).includes("'=1+1"));
 const count=()=>Number(q("SELECT count(*) AS n FROM party WHERE owner_party_id='POS_QA_A'")[0].n);
 const initial=count();
 for(const [action,data] of [['createPerson',{firstName:'Walk-in',lastName:'Customer'}],['createOrganization',{organizationName:'Walk-in Customer'}]]) {
  await a.c.request.post(base+'/apps/zenith/Contacts/FindContact/'+action,{form:{moquiSessionToken:a.t,...data},maxRedirects:0});
 }
 check('legacy creation routes cannot create reserved billing names',count()===initial);
 const promoted=await invoke('contact',{partyTypeEnumId:'PtyPerson',firstName:'Synthetic explicit directory customer',contactNumber:hiddenPhone});
 check('creating a named contact promotes its hidden phone-based billing identity',promoted.partyId===hiddenId,promoted);
 check('promoting a contact preserves all previous customer dues',credits().filter(row=>row.customer_party_id===hiddenId).length===2,credits());
};
