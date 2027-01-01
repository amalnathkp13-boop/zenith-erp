// A POS sale must take its stock cost from the oldest received lot first (#692).
// Fixture: 4 units at 70 received first (ID sorts last), then 4 units at 40.
module.exports = async function ({check,q,invoke}) {
 const lots = ()=>Object.fromEntries(q(`SELECT asset_id,quantity_on_hand_total AS physical,available_to_promise_total AS free
  FROM asset WHERE product_id='POS_QA_A_FIFO'`).map(lot=>[lot.asset_id,[Number(lot.physical),Number(lot.free)]]));
 const holds = (oldLot,newLot)=>{
  const now = lots();
  return Object.keys(now).length===2&&['POS_QA_FIFO_Z_OLD','POS_QA_FIFO_A_NEW'].every((id,i)=>now[id].every(n=>n===[oldLot,newLot][i]));
 };
 // Every movement of the product, not only this bill's, so a repeat posted under another description is seen too.
 const movements = ()=>q("SELECT * FROM asset_detail WHERE product_id='POS_QA_A_FIFO' ORDER BY asset_detail_id");
 check('FIFO fixture starts with 4 old and 4 new units and no movements',holds(4,4)&&movements().length===0,lots());

 const open = q("SELECT session_id FROM pos_session WHERE terminal_id='POS_QA_A_TERM1' AND status_id='PsOpen'");
 const sessionId = open.length?open[0].session_id:(await invoke('open',{terminalId:'POS_QA_A_TERM1',openingCash:'0'})).sessionId;
 const {transactionId} = await invoke('cart',{sessionId,reuseOpenCart:'false'});
 await invoke('add',{transactionId,productId:'POS_QA_A_FIFO',quantity:'5',taxOn:'N'});
 await invoke('pay',{transactionId,paymentMethod:'Cash',amount:'500'});
 await invoke('complete',{transactionId});

 const sold = movements();
 const costOf = id=>sold.filter(row=>row.asset_id===id).map(row=>[Number(row.quantity_on_hand_diff),Number(row.available_to_promise_diff),Number(row.unit_cost)].join());
 check('a sale across two lots records one cost row per lot for that bill',sold.length===2&&sold.every(row=>row.description==='POS sale '+transactionId),sold);
 check('the oldest lot is used up first, at its own cost',costOf('POS_QA_FIFO_Z_OLD').join(';')==='-4,-4,70',sold);
 check('only the remainder comes from the newer lot, at its own cost',costOf('POS_QA_FIFO_A_NEW').join(';')==='-1,-1,40',sold);
 check('the sale costs 320 in total',sold.reduce((sum,row)=>sum-row.quantity_on_hand_diff*row.unit_cost,0)===320,sold);
 check('the old lot is empty and 3 units remain in the newer lot',holds(0,3),lots());

 await invoke('complete',{transactionId},true);
 await invoke('sync',{transactionId});
 check('completing or syncing the same bill again adds no cost and moves no stock',
  JSON.stringify(movements())===JSON.stringify(sold)&&holds(0,3),movements());
};
