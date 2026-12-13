// The capture/cleanup helper must be explicitly installed in a disposable runtime.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const base=process.env.INVOICE_QA_BASE,out=process.env.INVOICE_QA_OUT;
assert.ok(base && ['localhost','127.0.0.1'].includes(new URL(base).hostname));
assert.ok(out && process.env.INVOICE_QA_USER && process.env.INVOICE_QA_PASSWORD);
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.INVOICE_QA_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 try{
  const context=await browser.newContext();
  const auth=await context.request.get(base+'/apps/zenith/sales/FindInvoice',{headers:{Authorization:'Basic '+Buffer.from(process.env.INVOICE_QA_USER+':'+process.env.INVOICE_QA_PASSWORD).toString('base64')}});
  const token=(await auth.text()).match(/data-token="([^"]+)"/)[1];
  const prefixes=new Set();
  for(const filename of process.argv.slice(2))prefixes.add(JSON.parse(fs.readFileSync(filename,'utf8')).prefix);
  // Recovery after an interrupted test, only on this chat's explicitly named private preview.
  if(process.env.INVOICE_QA_PRIVATE_PREVIEW==='true'){
   assert.equal(base,'http://127.0.0.1:18192');
   const response=await context.request.get(base+'/apps/zenith/sales/FindInvoice/workspace',{params:{queryJson:JSON.stringify({resource:'register',search:'INV-PREVIEW-',pageSize:100})}});
   const rows=await response.json();assert.ok(rows.recordCount<=100);
   for(const row of rows.records){const match=row.ref.match(/^(INV-PREVIEW-[0-9]{13})-(Draft|Finalized|Payment|UI)$/);assert.ok(match);prefixes.add(match[1]);}
  }
  assert.ok(prefixes.size,'Captured fixture prefixes required');
  const proof=[];
  for(const prefix of prefixes){
   assert.match(prefix,/^INV-PREVIEW-[0-9]{13}$/);
   const endpoint=base+'/apps/zenith/sales/InvoiceWorkspaceQa/';
   const capture=await context.request.get(endpoint+'capture',{params:{prefix}});assert.equal(capture.status(),200,await capture.text());
   const rows=(await capture.json()).records;
   for(const row of rows){
    assert.ok(Math.abs(Number(row.taxable)-Number(row.lineTaxable||0))<0.001);
    assert.ok(Math.abs(Number(row.total)-Number(row.taxable)-Number(row.lineTax||0))<0.001);
    assert.ok(Math.abs(Number(row.balance)-(row.status==='InvoiceCancelled'?0:Number(row.total)+Number(row.roundOff)-Number(row.paid)))<0.001);
   }
   proof.push({prefix,records:rows});
   if(!rows.length)continue;
   const response=await context.request.post(endpoint+'cleanup',{form:{prefix,ids:rows.map(r=>r.id).join(','),moquiSessionToken:token}});
   assert.equal(response.status(),200,await response.text());assert.deepEqual((await response.json()).deleted.sort(),rows.map(r=>r.id).sort());
   assert.equal((await(await context.request.get(endpoint+'capture',{params:{prefix}})).json()).records.length,0);
  }
  fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'database-proof-and-cleanup.json'),JSON.stringify(proof,null,2));
  console.log('PASS independent database totals/line sums/balances and exact-ID cleanup; zero fixture residue');
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exit(1)});
