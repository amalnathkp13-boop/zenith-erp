module.exports=async function({foreign,base,check,q,invoke}) {
 const stock=()=>Number(q("SELECT quantity_on_hand_total AS n FROM asset WHERE asset_id='POS_QA_B_A4_STOCK'")[0].n);
 const txn=id=>q(`SELECT * FROM pos_transaction WHERE transaction_id='${id}'`)[0];
 const call=(op,params)=>invoke(op,params,false,foreign);
 check('default-stock fixture has no opt-in configuration and starts at 1000',
  q("SELECT * FROM pos_org_billing_config WHERE organization_party_id='POS_QA_B'").length===0&&stock()===1000);
 const existing=q("SELECT session_id FROM pos_session WHERE terminal_id='POS_QA_B_TERM1' AND status_id='PsOpen'");
 const session=existing.length?{sessionId:existing[0].session_id}:await call('open',{terminalId:'POS_QA_B_TERM1',openingCash:'0'});
 const cart=await call('cart',{sessionId:session.sessionId,reuseOpenCart:'false'});
 await call('add',{transactionId:cart.transactionId,productId:'POS_QA_B_A4',quantity:'20',taxOn:'N'});
 await call('pay',{transactionId:cart.transactionId,paymentMethod:'Cash',amount:String(txn(cart.transactionId).payable_amount)});
 await call('complete',{transactionId:cart.transactionId});
 check('default checkout immediately deducts 20 sheets exactly once',stock()===980&&txn(cart.transactionId).stock_posted==='Y');
 await call('sync',{transactionId:cart.transactionId});await call('sync',{transactionId:cart.transactionId});
 check('background invoice sync and retry do not deduct default stock twice',stock()===980);
 for(const shell of ['apps','qapps']) {
  const suffix=shell==='qapps'?'.qvt':'';
  const r=await foreign.c.request.get(`${base}/${shell}/zenith/Inventory/StockLevels${suffix}?facilityId=POS_QA_B_FAC&pseudoId=POS_QA_B_A4&pseudoId_op=equals`);
  const body=await r.text();
  check(`${shell} Stock Levels renders the reduced default-shop quantity`,r.status()===200&&body.includes('POS_QA_B_A4')&&/\b980(?:\.0+)?\b/.test(body));
 }
 const credit=await call('cart',{sessionId:session.sessionId,reuseOpenCart:'false'});
 await call('add',{transactionId:credit.transactionId,productId:'POS_QA_B_A4',quantity:'20',taxOn:'N'});
 const customer=await call('contact',{partyTypeEnumId:'PtyPerson',firstName:'Synthetic default stock customer',contactNumber:'9000000091'});
 await call('credit',{transactionId:credit.transactionId,customerPartyId:customer.partyId,customerName:'Synthetic default stock customer',customerPhone:'9000000091',creditDays:'2'});
 await call('sync',{transactionId:credit.transactionId});
 check('default credit checkout also deducts once before collection',stock()===960&&txn(credit.transactionId).stock_posted==='Y');
};
