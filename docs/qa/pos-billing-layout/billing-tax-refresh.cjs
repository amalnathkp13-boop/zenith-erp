// Real checkout regression. Only the named synthetic QA database may receive these bills.
const assert=require('node:assert/strict'),{execFileSync}=require('node:child_process'),{chromium}=require('playwright');
const base=process.env.POS_LAYOUT_URL||'http://localhost:8080',db=process.env.POS_LAYOUT_TAX_DB;
assert(['localhost','127.0.0.1'].includes(new URL(base).hostname));assert.equal(db,'zenith_pos_tax_qa');assert(process.env.SMOKE_PASS);
const sql=q=>execFileSync('docker',['exec','zenith-erp-local-db-1','psql','-U','moqui','-d',db,'-t','-A','-v','ON_ERROR_STOP=1','-c',q],{encoding:'utf8'}).trim();
assert.equal(sql('SELECT current_database()'),db);assert.equal(sql("SELECT terminal_name FROM pos_terminal WHERE terminal_id='CITEST_A_TERM'"),'PBL_TAX_QA_ONLY');
const record=id=>{assert(/^\w+$/.test(id));return JSON.parse(sql("SELECT row_to_json(t) FROM pos_transaction t WHERE transaction_id='"+id+"'"));};
const completed=()=>Number(sql("SELECT count(*) FROM pos_transaction WHERE session_id='CITEST_A_SESS' AND status_id='PtCompleted'"));
const payCount=()=>Number(sql("SELECT count(*) FROM pos_payment p JOIN pos_transaction t ON t.transaction_id=p.transaction_id WHERE t.session_id='CITEST_A_SESS'"));
(async()=>{
 const browser=await chromium.launch({channel:'msedge'}),ctx=await browser.newContext({viewport:{width:1600,height:1000},serviceWorkers:'block'}),errors=[],ids=[];
 const before=completed(),paymentsBefore=payCount();
 try{
  await ctx.route('**/*',r=>['localhost','127.0.0.1'].includes(new URL(r.request().url()).hostname)?r.continue():r.abort());ctx.on('page',p=>p.on('pageerror',e=>errors.push(e.message)));
  const editor=await ctx.newPage();editor.setDefaultTimeout(15000);await editor.goto(base+'/Login');await editor.locator('#login_form_organizationId').fill('CITEST_A');await editor.locator('#login_form_username').fill('john.doe');await editor.locator('#login_form input[name=password]').fill(process.env.SMOKE_PASS);await editor.getByRole('button',{name:'Sign in',exact:true}).click();await editor.waitForURL('**/zenith/**');
  const probe=await ctx.request.get(base+'/apps/zenith/pos/Terminal?sessionId=CITEST_A_SESS&newCart=Y');assert((await probe.text()).includes('PBL_TAX_QA_ONLY'),'HTTP server must point to isolated QA data');
  const pos=await ctx.newPage();pos.setDefaultTimeout(15000);
  const ready=()=>pos.waitForFunction(()=>!!document.querySelector('#pos-terminal-root[data-pos-layout-bound]')&&typeof window._posCurrentTax==='function');
  const policy=async(mode,view)=>{await pos.waitForFunction(m=>window._posCurrentTax?.()===m,mode);assert.equal(await pos.locator('#pos-terminal-root').getAttribute('data-pos-hidden-tax'),mode);assert.equal(await pos.locator('.nb-tax').isVisible(),false);assert(await pos.locator('body.pos-mode-'+view).count());};
  async function committed(id,qty,mode){
   for(let n=0;n<80;n++){const row=record(id),amount=100*qty+(mode==='Y'?5*qty:0);const units=Number(sql("SELECT sum(quantity) FROM pos_transaction_item WHERE transaction_id='"+id+"'"));if(units===qty&&Number(row.payable_amount)===amount){assert.equal(Number(row.total_tax_amount),mode==='Y'?5*qty:0);return row;}await pos.waitForTimeout(100);}throw Error('Cart totals did not commit for '+id);
  }
  async function add(view){
   const response=pos.waitForResponse(r=>r.url().endsWith('/Terminal/ajaxCart')&&new URLSearchParams(r.request().postData()||'').get('action')==='addItem');
   if(view==='advanced')await pos.locator('.pos-product-grid').getByText('CI Widget 5pct',{exact:true}).click();
   else{await pos.locator('#cartInlineSearch').fill('CI Widget 5pct');await pos.locator('#cartSearchDropdown .cart-dd-item[data-pid=CITEST_BW5]').click();}
   const data=await (await response).json();assert.equal(data.success,true,JSON.stringify(data));assert(data.transactionId);await pos.waitForFunction(id=>document.querySelector('#cartInlineAddForm input[name=transactionId]')?.value===id,data.transactionId);return data.transactionId;
  }
  let caseNo=0;
  for(const shell of ['apps','qapps'])for(const view of ['normal','advanced'])for(const mode of ['Y','N']){
   await editor.goto(base+'/'+shell+'/zenith/pos/BillingLayout');await editor.locator('#pbl-choose option[value=tax]').waitFor({state:'attached'});await editor.locator('#pbl-choose').selectOption('tax');await editor.locator('#pbl-hidden-tax').selectOption(mode);await editor.locator('[data-id=tax] input[type=checkbox]').uncheck();
   if(await editor.locator('#pbl-save').isEnabled()){await editor.locator('#pbl-save').click();await editor.locator('#pbl-state').filter({hasText:/^Saved$/}).waitFor();}
   // Re-read saved policy through a full editor refresh, then start with a contrary stale URL.
   await editor.reload();await editor.locator('#pbl-choose option[value=tax]').waitFor({state:'attached'});await editor.locator('#pbl-choose').selectOption('tax');assert.equal(await editor.locator('#pbl-hidden-tax').inputValue(),mode);assert.equal(JSON.parse(sql("SELECT setting_value FROM company_settings WHERE organization_party_id='CITEST_ORG_A' AND setting_key='POS_BILLING_LAYOUT'")).hiddenTaxMode,mode);
   const billingUrl=new URL(await editor.getByRole('link',{name:'Back to billing'}).getAttribute('href'),base);assert.equal(billingUrl.pathname,'/apps/zenith/pos/Terminal','Both customizer shells must return to the supported billing surface');assert.equal(billingUrl.searchParams.get('sessionId'),'CITEST_A_SESS');billingUrl.searchParams.set('newCart','Y');billingUrl.searchParams.set('taxOn',mode==='Y'?'N':'Y');await pos.goto(billingUrl.href);await ready();await pos.evaluate(v=>window.posSetLayout(v),view);await pos.reload();await ready();await policy(mode,view);
   const id=await add(view);ids.push(id);await committed(id,1,mode);
   // Real browser refresh of the populated bill must retain its transaction and saved tax.
   await pos.reload();await ready();await policy(mode,view);assert.equal(await pos.locator('#cartInlineAddForm input[name=transactionId]').inputValue(),id);await pos.evaluate(()=>window._posRefreshCart());await committed(id,1,mode);
   assert.equal(await add(view),id);await committed(id,2,mode);await pos.reload();await ready();await policy(mode,view);await pos.evaluate(()=>window._posRefreshCart());await committed(id,2,mode);
   const amount=mode==='Y'?210:200,method=['Cash','Card','UPI','Split'][caseNo%4];
   if(method==='Cash'){await pos.locator('#pos-pay-cash').click();await pos.locator('.pos-cash-input').fill(String(amount));await pos.locator('.pos-cash-confirm').click();}
   else if(method==='Split'){await pos.locator('#pos-split').click();await pos.locator('.pos-split-panel [name=cashAmount]').fill('80');await pos.locator('.pos-split-panel [name=cardAmount]').fill(String(amount-80));await pos.locator('.pos-split-confirm').click();}
   else await pos.locator(method==='Card'?'#pos-pay-card':'#pos-pay-upi').click();
   await pos.locator('#posPaySave,#posPayConfOk').first().waitFor();if(await pos.locator('#posPayConfOk').isVisible())await pos.locator('#posPayConfOk').click();await pos.locator('#posPaySave').waitFor();
   let stored;for(let n=0;n<40;n++){stored=record(id);if(stored.status_id==='PtCompleted')break;await pos.waitForTimeout(100);}assert.equal(stored.status_id,'PtCompleted');assert.equal(Number(stored.total_tax_amount),mode==='Y'?10:0);assert.equal(Number(stored.payable_amount),amount);assert.equal(Number(stored.paid_amount),amount);
   const payment=JSON.parse(sql("SELECT json_build_object('count',count(*),'amount',sum(amount)) FROM pos_payment WHERE transaction_id='"+id+"'"));assert.equal(payment.count,method==='Split'?2:1);assert.equal(Number(payment.amount),amount);assert.equal(completed(),before+caseNo+1);
   await pos.locator('#posPaySave').click();assert.equal(completed(),before+caseNo+1,'Dismissing completion must not create another bill');caseNo++;
   console.log('PASS '+shell+' '+(view==='normal'?'List':'Grid')+' Tax '+(mode==='Y'?'On':'Off')+' '+method+': empty/cart refresh, add after refresh, completed tax '+stored.total_tax_amount+', payable/paid '+amount+', payment rows '+payment.count);
  }
  assert.equal(new Set(ids).size,8);assert.equal(completed()-before,8);assert.equal(payCount()-paymentsBefore,10);assert.deepEqual(errors,[]);
  console.log('PASS eight distinct completed bills, ten expected payment rows, no duplicate bills/tenders and no browser errors');
 }catch(e){for(const p of ctx.pages())if(p.url().includes('/Terminal'))await p.screenshot({path:'tmp/zenith-docker/billing-tax-refresh-failure.png'}).catch(()=>{});throw e;}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
