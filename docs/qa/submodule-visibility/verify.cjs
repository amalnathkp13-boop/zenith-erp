const {request}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
const base=process.env.VISIBILITY_QA_BASE||'http://127.0.0.1:18172';
assert.match(base,/^http:\/\/(127\.0\.0\.1|localhost):\d+$/);
const runtime=path.resolve(process.env.VISIBILITY_QA_RUNTIME||'');
assert.equal(path.basename(runtime),'hidden-submodules-runtime');
const configFile=path.join(runtime,'runtime/component/zenith-erp-app/config/submodule-visibility.json');
const out=process.env.VISIBILITY_QA_OUT;
assert(out);assert(process.env.VISIBILITY_QA_PASSWORD);
(async()=>{
 const c=await request.newContext(),original=await fs.readFile(configFile),checks=[];
 async function check(label,ok){assert(ok,label);checks.push(label);console.log('PASS '+label);}
 try {
  await c.get(base+'/apps/zenith/pos/Dashboard',{headers:{Authorization:'Basic '+Buffer.from('pos.qa:'+process.env.VISIBILITY_QA_PASSWORD).toString('base64')},timeout:120000});
  const state=async()=>{const r=await c.get(base+'/apps/zenith/pos/VisibilityQa/state');assert.equal(r.status(),200);return r.json();};
  const before=await state(),hidden=JSON.parse(original).hiddenPaths;
  // Direct Purchase saves the vendor bill too, so no purchase bill page has a tab. The pages open from the Purchase dashboard.
  const retired=['/Purchase/FindPurchaseInvoice','/Purchase/CreatePurchaseInvoice'];
  const rendered=hidden.filter(p=>!retired.includes(p));
  function checkRestoredHtml(html) {
   assert(rendered.every(p=>html.includes('data-match="'+p+'"')));
   assert(retired.every(p=>!html.includes('data-match="'+p+'"')));
   assert(!html.includes('data-match="/Purchase/PurchaseInvoices"'));
  }
  await check('The shared configuration has 14 sections and preserves purchase bill entry points',hidden.length===14&&retired.every(p=>!hidden.includes(p)));
  await check('Originally empty role sections are retained',before.policy.visibleRoleSections.some(s=>s.mount==='/empty'&&s.screens.length===0));
  await check('Sections emptied by this policy are omitted',!before.policy.visibleRoleSections.some(s=>s.mount==='/inventory'));
  await check('Role navigation omits POS Stock and preserves Billing Terminal and dedicated Barcode',before.policy.visibleRoleSections[0].screens.length===1&&before.policy.visibleRoleSections[0].screens[0].id==='/pos/Terminal'&&before.policy.visibleRoleSections[1].mount==='/barcode');
  for(const route of ['/pos/Dashboard','/Inventory/InventoryDashboard','/sales/SalesDashboard','/Purchase/Dashboard']) {
   const r=await c.get(base+'/apps/zenith'+route),html=await r.text();assert.equal(r.status(),200);
   await check(route+' omits all hidden tabs before rendering',hidden.every(p=>!html.includes('data-match="'+p+'"')));
  }
  for(const route of ['/Inventory/StockLevels','/barcode/BarcodeDashboard','/barcode/FindBarcode','/barcode/LabelTemplates']) {
   const r=await c.get(base+'/apps/zenith'+route);await check(route+' remains available',r.status()===200);
  }
  await fs.writeFile(configFile,JSON.stringify({hiddenPaths:[]}));
  const restored=await state();
  await check('One configuration change restores all sections',restored.policy.hiddenPaths.length===0&&restored.policy.visibleRoleSections[0].screens.length===2);
  const visibleHtml=await (await c.get(base+'/apps/zenith/pos/Dashboard')).text();
  checkRestoredHtml(visibleHtml);
  await check('Restoration preserves the 14 current tabs and no purchase bill tab',true);
  assert.deepEqual(restored.snapshot,before.snapshot);
  await check('Restoration changes no product, stock, barcode, label, invoice or navigation preference records',true);
  const invalidConfigs=[
   ['malformed JSON','{'],
   ['missing hiddenPaths','{}'],
   ['null hiddenPaths','{"hiddenPaths":null}'],
   ['non-string path','{"hiddenPaths":[1]}'],
   ['duplicate paths',JSON.stringify({hiddenPaths:[hidden[0],hidden[0]]})],
   ['invalid route','{"hiddenPaths":["/pos/Stock/child"]}'],
   ['oversized list',JSON.stringify({hiddenPaths:Array(81).fill(hidden[0])})]
  ];
  async function checkFailOpen(label) {
   const result=await state();
   assert.deepEqual(result.policy.hiddenPaths,[]);assert.equal(result.policy.hiddenPathsJson,'[]');
   assert.equal(result.policy.visibleRoleSections[0].screens.length,2);
   assert(result.policy.visibleRoleSections.some(s=>s.mount==='/empty'&&s.screens.length===0));
   assert(result.policy.visibleRoleSections.some(s=>s.mount==='/inventory'&&s.screens.length===1));
   assert.deepEqual(result.snapshot,before.snapshot);
   for(const shell of ['apps','qapps']) {
    const response=await c.get(base+'/'+shell+'/zenith/pos/Dashboard');
    assert.equal(response.status(),200,label+' '+shell+' page stays available');
    if(shell==='apps') checkRestoredHtml(await response.text());
   }
   await check(label+' keeps pages available, restores navigation and preserves data',true);
  }
  for(const [label,contents] of invalidConfigs) {
   await fs.writeFile(configFile,contents);await checkFailOpen(label);
  }
  const missingFile=configFile+'.visibility-qa-missing';
  await assert.rejects(fs.stat(missingFile),{code:'ENOENT'});
  await fs.rename(configFile,missingFile);
  try {await checkFailOpen('Missing configuration file');}
  finally {await fs.rename(missingFile,configFile);}
  await fs.writeFile(configFile,original);
  const after=await state();assert.deepEqual(after.snapshot,before.snapshot);
  await check('Re-hiding restores the policy and preserves all recorded data',after.policy.hiddenPaths.length===14);
  await fs.mkdir(out,{recursive:true});
  await fs.writeFile(path.join(out,'verification.json'),JSON.stringify({passed:true,checks,counts:Object.fromEntries(Object.entries(before.snapshot).map(([k,v])=>[k,v.length])),
   scope:'Visibility only. Existing route authorization and business services remain unchanged.'},null,2));
 } finally {await fs.writeFile(configFile,original);await c.dispose();}
})().catch(e=>{console.error(e.message.split('Call log:')[0]);process.exitCode=1;});
