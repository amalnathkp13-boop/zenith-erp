// Two existing disposable fixture accounts. No production hosts or credentials in source.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const base=process.env.INVOICE_QA_BASE,out=process.env.INVOICE_QA_OUT;
assert.ok(base&&['localhost','127.0.0.1'].includes(new URL(base).hostname));
for(const key of ['INVOICE_QA_USER','INVOICE_QA_PASSWORD','INVOICE_QA_OTHER_USER','INVOICE_QA_OTHER_PASSWORD'])assert.ok(process.env[key],key);
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.INVOICE_QA_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 const prefix='INV-PREVIEW-'+Date.now(),created=[];
 try{
  async function account(user,password){
   const context=await browser.newContext({serviceWorkers:'block'});
   await context.route('**/*',r=>r.request().url().startsWith(base+'/')?r.continue():r.abort());
   const response=await context.request.get(base+'/apps/zenith/sales/FindInvoice',{headers:{Authorization:'Basic '+Buffer.from(user+':'+password).toString('base64')}});
   assert.equal(response.status(),200);const token=(await response.text()).match(/data-token="([^"]+)"/)?.[1];assert.ok(token,'Authenticated fixture account required');
   const endpoint=base+'/apps/zenith/sales/FindInvoice',boot=await(await context.request.get(endpoint+'/workspace')).json();assert.ok(boot.canWrite);
   return {context,token,boot,read:async id=>context.request.get(endpoint+'/workspace',{params:{invoiceId:id}}),write:async(action,data)=>context.request.post(endpoint+'/updateWorkspace',{form:{workspaceAction:action,payloadJson:JSON.stringify(data),moquiSessionToken:token}})};
  }
  const a=await account(process.env.INVOICE_QA_USER,process.env.INVOICE_QA_PASSWORD),b=await account(process.env.INVOICE_QA_OTHER_USER,process.env.INVOICE_QA_OTHER_PASSWORD);
  assert.equal(a.boot.organizationId,'POS_QA_A');assert.equal(b.boot.organizationId,'POS_QA_B');
  const date=new Date().toISOString().slice(0,10),draft=(owner,suffix)=>{
   const product=owner.boot.catalog.find(p=>p.mrp>0);assert.ok(product);assert.ok(owner.boot.shops[0]);
   return {ref:prefix+'-'+suffix,customer:Object.keys(owner.boot.customers)[0],date,valid:date,docType:'Tax Invoice',facilityId:owner.boot.shops[0].id,taxEnabled:true,lines:[{product:product.id,qty:1,rate:product.mrp,discount:0,tax:product.tax,unitId:product.units[0].id,unitFactor:product.units[0].factor,salesMode:'RETAIL'}]};
  };
  const response=await b.write('save',draft(b,'Draft'));assert.equal(response.status(),200,await response.text());
  const foreign=(await response.json()).record;created.push({owner:b,id:foreign.id});
  const finalized=await b.write('finalize',draft(b,'Finalized'));assert.equal(finalized.status(),200,await finalized.text());
  const issued=(await finalized.json()).record;created.push({owner:b,id:issued.id});
  const before=await(await b.read(foreign.id)).json(),issuedBefore=await(await b.read(issued.id)).json(),page=await a.context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  for(const shell of ['apps','qapps']){
   const denied=await a.read(foreign.id),body=await denied.json();assert.ok(!denied.ok()&&body.error&&!body.record);
   await page.goto(base+'/'+shell+'/zenith/sales/EditInvoice?invoiceId='+foreign.id,{waitUntil:'networkidle'});
   await page.locator('#sales-invoice-workspace[data-ready=error]').waitFor();
   const text=await page.locator('#sales-invoice-workspace').innerText();assert.match(text,/organization|access/i);assert.ok(!text.includes(foreign.ref));
   assert.equal(await page.locator('#sales-invoice-workspace input,#sales-invoice-workspace button').count(),0);
   for(const action of ['save','finalize','cancel','payment']){
    const target=['save','finalize'].includes(action)?foreign:issued;
    const rejected=await a.write(action,{...target,...draft(a,'Attempt'),id:target.id,version:target.version,reason:'Disposable isolation check',amount:1,method:'Cash',requestId:crypto.randomUUID()});
    assert.ok(!rejected.ok()&&(await rejected.json()).error,action+' must reject the real foreign ID');
   }
   assert.deepEqual(await(await b.read(foreign.id)).json(),before,'Foreign record stays byte-for-byte unchanged');
   assert.deepEqual(await(await b.read(issued.id)).json(),issuedBefore,'Foreign issued invoice and payments stay unchanged');
  }
  for(const data of [{...draft(a,'InvalidCustomer'),customer:foreign.customer},{...draft(a,'InvalidShop'),facilityId:foreign.facilityId},{...draft(a,'InvalidProduct'),lines:[{product:b.boot.catalog[0].id,qty:1,rate:0,discount:0,tax:0}]}]){
   const rejected=await a.write('save',data),body=await rejected.json();
   if(body.record)created.push({owner:a,id:body.record.id});
   assert.ok(!rejected.ok()&&body.error,'Real foreign customer/shop/product must be rejected');
  }
  assert.deepEqual(errors,[]);
  if(out){fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'access-proof.json'),JSON.stringify({prefix,ids:created.map(f=>f.id),owner:b.boot.organizationId,unchanged:true,shells:['apps','qapps'],actions:['save','finalize','cancel','payment'],foreignSelectionsRejected:true},null,2));}
  console.log('PASS real foreign invoice GET/UI and four mutations, actual foreign customer/shop/product selections, both shells, unchanged owner record');
 }finally{
  const byOwner=new Map();for(const fixture of created){if(!byOwner.has(fixture.owner))byOwner.set(fixture.owner,[]);byOwner.get(fixture.owner).push(fixture.id);}
  for(const [owner,ids] of byOwner){
   const endpoint=base+'/apps/zenith/sales/InvoiceWorkspaceQa/',response=await owner.context.request.post(endpoint+'cleanup',{form:{prefix,ids:ids.join(','),moquiSessionToken:owner.token}});
   assert.equal(response.status(),200,await response.text());
   assert.equal((await(await owner.context.request.get(endpoint+'capture',{params:{prefix}})).json()).records.length,0);
  }
  await browser.close();
 }
 console.log('PASS exact-ID cross-organization fixture cleanup; zero residue');
})().catch(e=>{console.error(e);process.exit(1)});
