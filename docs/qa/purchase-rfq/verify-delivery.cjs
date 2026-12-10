// Use a fresh disposable RFQ fixture and the SMTP sink in smtp-sink.py. Never configure real SMTP.
const assert=require('node:assert/strict'), cp=require('node:child_process');
const {chromium}=require('playwright');
const base=process.argv[2]||'http://127.0.0.1:18176',db=process.argv[3]||'zenith-purchase-rfq-preview-db-1';
assert(['localhost','127.0.0.1'].includes(new URL(base).hostname)&&db.startsWith('zenith-purchase-rfq-preview-'));
const q=sql=>JSON.parse(cp.execFileSync('docker',['exec',db,'psql','-U','moqui','-d','moqui','-tAc',`SELECT coalesce(json_agg(x),'[]') FROM (${sql}) x`],{encoding:'utf8'}));
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{})});
 try {
  const admin=await browser.newContext();
  const auth=await admin.request.get(base+'/apps/zenith/Purchase/RfqList',{headers:{Authorization:'Basic '+Buffer.from('john.doe:moqui').toString('base64')}});
  let token=auth.headers().moquisessiontoken;
  if(!token){const page=await admin.newPage();await page.goto(base+'/apps/zenith/Purchase/RfqList');token=await page.locator('[name=moquiSessionToken]').first().inputValue();}
  const adminToken=token;
  const setup=await admin.request.post(base+'/apps/zenith/pricing/RfqQaAcceptance/prepareDelivery',{form:{moquiSessionToken:token}});
  assert((await setup.json()).ok);
  const user=await browser.newContext();
  const login=await user.request.get(base+'/apps/zenith/Purchase/RfqList',{headers:{Authorization:'Basic '+Buffer.from('purchase.pricing.qa:moqui').toString('base64')}});
  token=login.headers().moquisessiontoken;
  if(!token){const page=await user.newPage();await page.goto(base+'/apps/zenith/Purchase/RfqList');token=await page.locator('[name=moquiSessionToken]').first().inputValue();}
  const post=(screen,action,data)=>user.request.post(`${base}/apps/zenith/Purchase/${screen}/${action}`,{form:{moquiSessionToken:token,...data},maxRedirects:0});
  const filtered=await user.request.get(base+'/apps/zenith/Purchase/CreateRfq/findProducts?organizationPartyId=PP_QA_A&term=Synthetic%20stock-filter&stock=available');
  assert.deepEqual((await filtered.json()).map(p=>p.id),['PP_QA_FILTER_27'],'stock filtering must precede the 25-result limit');
  const getStamp=async id=>{const page=await user.newPage();try{await page.goto(base+'/apps/zenith/Purchase/CreateRfq?rfqId='+encodeURIComponent(id));return JSON.parse(await page.locator('#purchase-rfq-workspace').getAttribute('data-state')).stamp;}finally{await page.close();}};
  const description='Synthetic delivery regression '+Date.now();
  await post('CreateRfq','saveDraft',{organizationPartyId:'PP_QA_A',description,
    itemsJson:JSON.stringify([{description:'Synthetic requested item',quantity:1}]),vendorsJson:JSON.stringify(['PP_QA_VENDOR_A','PP_QA_VENDOR_SECOND'])});
  const {rfq_id:id}=q(`SELECT rfq_id FROM purchase_rfq WHERE description='${description}'`)[0];
  const stamp=await getStamp(id);
  const send=async()=>{const r=await post('CreateRfq','sendToVendors',{organizationPartyId:'PP_QA_A',rfqId:id,stamp:String(stamp)});return r.json();};
  const first=await send();
  const recipients=()=>q(`SELECT vendor_party_id,sent_date,attempted_date FROM purchase_rfq_recipient WHERE rfq_id='${id}' ORDER BY vendor_party_id`);
  const before=recipients();
  assert.equal(before.filter(r=>r.sent_date).length,1,JSON.stringify({first,before}));
  assert.equal(before.filter(r=>r.attempted_date).length,2);
  assert.equal(first.ok,false);
  await send();assert.deepEqual(recipients(),before,'retry must not resend confirmed or uncertain recipients');
  assert.equal(q(`SELECT reply_to_addresses FROM email_template WHERE email_template_id LIKE 'RFQ_%'`)[0].reply_to_addresses,'organization@example.invalid');
  await post('EditRfq','updateRfq',{rfqId:id,statusId:'RfqDraft',description:'Tampered delivery'});
  const item=q(`SELECT rfq_item_seq_id FROM purchase_rfq_item WHERE rfq_id='${id}'`)[0].rfq_item_seq_id;
  await post('EditRfq','updateRfqItem',{rfqId:id,rfqItemSeqId:item,quantity:'9'});
  await post('EditRfq','deleteRfqItem',{rfqId:id,rfqItemSeqId:item});
  assert.equal(q(`SELECT description FROM purchase_rfq WHERE rfq_id='${id}'`)[0].description,description);
  assert.equal(Number(q(`SELECT quantity FROM purchase_rfq_item WHERE rfq_id='${id}'`)[0].quantity),1);
  await post('EditRfq','updateRfq',{rfqId:id,statusId:'RfqCancelled'});
  assert.equal(q(`SELECT status_id FROM purchase_rfq WHERE rfq_id='${id}'`)[0].status_id,'RfqCancelled','cancelling a partial delivery must preserve delivered content');
  const completedDescription=description+' complete';
  await post('CreateRfq','saveDraft',{organizationPartyId:'PP_QA_A',description:completedDescription,itemsJson:JSON.stringify([{description:'Completed fixture',quantity:1}]),vendorsJson:JSON.stringify(['PP_QA_VENDOR_A'])});
  const completed=q(`SELECT rfq_id FROM purchase_rfq WHERE description='${completedDescription}'`)[0].rfq_id;
  const sent=await post('CreateRfq','sendToVendors',{organizationPartyId:'PP_QA_A',rfqId:completed,stamp:await getStamp(completed)});
  assert((await sent.json()).ok);
  await post('EditRfq','updateRfq',{rfqId:completed,statusId:'RfqClosed'});
  assert.equal(q(`SELECT status_id FROM purchase_rfq WHERE rfq_id='${completed}'`)[0].status_id,'RfqClosed','a fully sent RFQ can still be closed');
  const limit=await admin.request.post(base+'/apps/zenith/pricing/RfqQaAcceptance/prepareDelivery',{form:{moquiSessionToken:adminToken,dailyLimit:'2'}});
  assert((await limit.json()).ok);
  const cappedDescription=description+' capped';
  await post('CreateRfq','saveDraft',{organizationPartyId:'PP_QA_A',description:cappedDescription,itemsJson:JSON.stringify([{description:'Capped fixture',quantity:1}]),vendorsJson:JSON.stringify(['PP_QA_VENDOR_A'])});
  const capped=q(`SELECT rfq_id FROM purchase_rfq WHERE description='${cappedDescription}'`)[0];
  capped.stamp=await getStamp(capped.rfq_id);
  const denied=await post('CreateRfq','sendToVendors',{organizationPartyId:'PP_QA_A',rfqId:capped.rfq_id,stamp:String(capped.stamp)});
  assert.match((await denied.json()).message,/daily recipient limit/);
  assert.equal(q(`SELECT attempted_date FROM purchase_rfq_recipient WHERE rfq_id='${capped.rfq_id}'`)[0].attempted_date,null);
  console.log('PASS: per-recipient commits, no duplicate retry, organization Reply-To and immutable attempted RFQ');
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
