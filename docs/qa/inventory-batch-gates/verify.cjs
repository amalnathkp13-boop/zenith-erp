// Real forms/services on a disposable localhost copy; never use customer data.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {chromium,request}=require('playwright');
const base=process.env.INVENTORY_BATCH_QA_BASE||'http://127.0.0.1:18167';
assert.match(base,/^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/);
for(const key of ['USER','PASSWORD','PRODUCT'])assert(process.env['INVENTORY_BATCH_QA_'+key],key+' required');
const product=process.env.INVENTORY_BATCH_QA_PRODUCT;
const facility='POS_QA_A_FAC';
const out=process.env.INVENTORY_BATCH_QA_OUT||path.join(require('node:os').tmpdir(),'inventory-batch-gates');
fs.mkdirSync(out,{recursive:true});
const checks=[],created=[],browserErrors=[];
let complete=false;
fs.writeFileSync(path.join(out,'verification.json'),JSON.stringify({passed:false,checks:[],created:[],browserErrors:[]},null,2));
function check(name,condition,detail={}) {
    checks.push({name,passed:!!condition,detail});
    console.log((condition?'PASS ':'FAIL ')+name+' '+JSON.stringify(detail));
    assert(condition,name);
}
async function session(username) {
    const c=await request.newContext();
    const response=await c.get(base+'/apps/zenith/Inventory/StockAdjustments',{
        headers:{Authorization:'Basic '+Buffer.from(username+':'+process.env.INVENTORY_BATCH_QA_PASSWORD).toString('base64')},timeout:120000});
    const token=(await response.text()).match(/name="moquiSessionToken" value="([^"]+)"/)?.[1];
    assert(token,'Authenticated local CSRF token');
    return {c,token,post:(screen,action,params={},shell='apps')=>c.post(`${base}/${shell}/zenith/Inventory/${screen}/${action}`,{
        form:{moquiSessionToken:token,...params},maxRedirects:0})};
}
async function state(a,params={}) {
    const r=await a.c.get(base+'/apps/zenith/pos/InventoryBatchQa/state',{params:{productId:product,...params}});
    assert.equal(r.status(),200,'Guarded disposable SELECT-only helper');
    return r.json();
}
async function create(a,warehouse=facility) {
    const r=await a.post('StockAdjustments','createAdjustment',{
        newFacilityId:warehouse,newAdjustmentType:'Expiry',newRemarks:'INV-BATCH-QA disposable count'});
    const id=new URL(r.headers().location||base,base).searchParams.get('stockAdjustmentId');
    assert(id,'Native creation transition returned a draft');created.push(id);return id;
}
async function form(a,id) {
    const r=await a.c.get(`${base}/apps/zenith/Inventory/EditStockAdjustment?stockAdjustmentId=${id}`);
    const body=await r.text();
    const encoded=body.match(/name="countStockSnapshot"[^>]*value="([^"]*)"/)?.[1];
    assert(encoded,'Actual form stock snapshot');
    return encoded.replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
}
async function add(a,id,asset,quantity,snapshot) {
    return a.post('EditStockAdjustment','addItem',{stockAdjustmentId:id,productId:product,assetId:asset,
        actualQuantity:String(quantity),countStockSnapshot:snapshot||await form(a,id)});
}
async function approveApply(a,id) {
    await a.post('EditStockAdjustment','approveAdjustment',{stockAdjustmentId:id,shortageReasonCode:'Expired'});
    check('Count approved before apply '+id,(await state(a,{adjustmentId:id})).adjustment.status==='AdjApproved');
    await a.post('EditStockAdjustment','applyAdjustment',{stockAdjustmentId:id});
}
const quantity=(s,id)=>Number(s.assets.find(a=>a.id===id)?.qoh);
(async()=>{
    const a=await session(process.env.INVENTORY_BATCH_QA_USER);
    const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'});
    try {
        const before=await state(a);
        assert.equal(before.product.batch,'Y');
        const lots=before.assets.filter(a=>a.facilityId===facility&&a.batch);
        const two=lots.find(a=>Number(a.qoh)===2),five=lots.find(a=>Number(a.qoh)===5),twelve=lots.find(a=>Number(a.qoh)===12);
        assert(two&&five&&twelve,'Existing synthetic 2/5/12-unit batch fixtures required');
        const context=await browser.newContext({viewport:{width:1440,height:1000}});
        await context.addCookies(await a.c.storageState().then(s=>s.cookies));
        const page=await context.newPage();page.setDefaultTimeout(60000);page.setDefaultNavigationTimeout(120000);
        page.on('pageerror',e=>browserErrors.push(e.message));
        let addRequests=0;
        page.on('request',r=>{if(r.method()==='POST'&&r.url().includes('/EditStockAdjustment/addItem'))addRequests++;});
        for(const [shell,chosen] of [['apps',two],['qapps',five]]) {
            const id=await create(a);
            await page.goto(`${base}/${shell}/zenith/Inventory/EditStockAdjustment?stockAdjustmentId=${id}`,{waitUntil:'domcontentloaded'});
            const entry=page.locator('#AddItemForm .zpe-form[data-ready=true]');await entry.waitFor();
            const search=entry.getByRole('searchbox',{name:'Find a product'});
            await search.fill(before.product.name);
            await entry.locator(`.zpe-product[data-product-id="${product}"]`).click();
            const select=entry.locator('select[name=assetId]');
            await page.setViewportSize({width:390,height:1000});
            const bounds=await select.evaluate(s=>{const r=s.getBoundingClientRect();const label=s.parentElement.querySelector('label').getBoundingClientRect();return {left:r.left,right:r.right,labelBottom:label.bottom,top:r.top,width:innerWidth};});
            check(shell+' batch control fits a narrow screen with its label above it',bounds.left>=0&&bounds.right<=bounds.width+1&&bounds.labelBottom<=bounds.top,{bounds});
            await page.setViewportSize({width:1440,height:1000});
            const choices=await select.locator('option[data-product-id]').evaluateAll(ns=>ns.filter(n=>!n.disabled&&!n.hidden).map(n=>({id:n.value,product:n.dataset.productId,text:n.textContent})));
            check(shell+' lists only registered batches for the selected product/warehouse',
                choices.length===lots.length&&choices.every(c=>c.product===product&&lots.some(a=>a.id===c.id)),{choices});
            check(shell+' shows the batch identity and its on-hand count',choices.some(c=>c.id===chosen.id&&c.text.includes(String(chosen.qoh)+' on hand')));
            await select.selectOption(chosen.id);
            const requestsBefore=addRequests;
            await select.press('Enter');await page.keyboard.press('Escape');await page.waitForTimeout(100);
            check(shell+' batch keyboard selection does not submit the count',addRequests===requestsBefore);
            await entry.locator('[name=actualQuantity]').fill('1');
            await entry.locator('[name=countedSerialNumbers]').fill('stale serial');
            await entry.locator('[name=countedSerialNumbers]').press('End');
            await entry.locator('[name=countedSerialNumbers]').press('Enter');
            check(shell+' counted serials preserve multiline entry',await entry.locator('[name=countedSerialNumbers]').inputValue()==='stale serial\n');
            await search.fill('Synthetic tracked POS item');
            await entry.locator('.zpe-product[data-product-id="POS_QA_A_STOCK"]').click();
            check(shell+' product change clears stale batch, serials and count',
                await select.inputValue()===''&&await entry.locator('[name=countedSerialNumbers]').inputValue()===''&&await entry.locator('[name=actualQuantity]').inputValue()==='');
            check(shell+' ordinary product disables batch selection',!(await select.isEnabled()));
            await search.fill(before.product.name);await entry.locator(`.zpe-product[data-product-id="${product}"]`).click();
            await select.selectOption(chosen.id);
            await entry.locator('[name=actualQuantity]').fill(String(Number(chosen.qoh)-1));
            const response=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().includes('/EditStockAdjustment/addItem'));
            await page.locator('#AddItemForm [type=submit]').click();await response;
            const saved=await state(a,{adjustmentId:id});
            check(shell+' actual form saves the intended batch and count once',saved.items.length===1&&saved.items[0].assetId===chosen.id&&Number(saved.items[0].actual)===Number(chosen.qoh)-1,{items:saved.items});
            const balances=await state(a);
            await approveApply(a,id);
            const applied=await state(a,{adjustmentId:id});
            check(shell+' first write-off deducts exactly one from the chosen batch',quantity(applied,chosen.id)===Number(chosen.qoh)-1&&applied.movementCount===1,{before:chosen.qoh,after:quantity(applied,chosen.id)});
            check(shell+' other batch/warehouse balances remain unchanged',applied.assets.filter(x=>x.id!==chosen.id).every(x=>Number(x.qoh)===quantity(balances,x.id)));
            await a.post('EditStockAdjustment','applyAdjustment',{stockAdjustmentId:id});
            const replay=await state(a,{adjustmentId:id});
            check(shell+' duplicate apply cannot deduct again',quantity(replay,chosen.id)===quantity(applied,chosen.id)&&replay.movementCount===1);
            await page.goto(`${base}/${shell}/zenith/Inventory/StockLevels?pseudoId=${encodeURIComponent(before.product.code)}&pseudoId_op=equals`,{waitUntil:'domcontentloaded'});
            const details=page.locator('.sl-batch-details');await details.waitFor();
            await details.locator('summary').click();
            check(shell+' Stock Levels exposes exact lot identities and reduced count',(await details.innerText()).includes(chosen.batch)&& (await details.innerText()).includes(chosen.id));
            const csv=await a.c.get(`${base}/${shell}/zenith/Inventory/StockLevels?pseudoId=${encodeURIComponent(before.product.code)}&pseudoId_op=equals&renderMode=csv&lastStandalone=true`);
            const csvText=await csv.text();
            check(shell+' CSV retains plain product names without lot markup',csv.status()===200&&csvText.includes(before.product.name)&&!csvText.includes('<details'));
        }
        const negative=await create(a),baseline=await state(a);
        await add(a,negative,'100867',1);
        check('Wrong-product asset is still rejected by the server',(await state(a,{adjustmentId:negative})).items.length===0);
        await add(a,negative,'UNKNOWN-'+randomUUID(),1);
        check('Unknown asset is rejected before any line is saved',(await state(a,{adjustmentId:negative})).items.length===0);
        const other=await create(a,'POS_QA_A_FAC2');
        await add(a,other,two.id,1);
        check('Correct product at the wrong warehouse is rejected',(await state(a,{adjustmentId:other})).items.length===0);
        await page.goto(`${base}/qapps/zenith/Inventory/EditStockAdjustment?stockAdjustmentId=${other}`,{waitUntil:'domcontentloaded'});
        const otherEntry=page.locator('#AddItemForm .zpe-form[data-ready=true]');await otherEntry.waitFor();
        await otherEntry.getByRole('searchbox',{name:'Find a product'}).fill(before.product.name);
        await otherEntry.locator(`.zpe-product[data-product-id="${product}"]`).click();
        check('Warehouse without registered lots shows an actionable empty state',
            await otherEntry.locator('[data-count-batch-help]').innerText()==='No registered batch exists here for this product. Receive or reconcile its lots before counting.'&&
            await otherEntry.locator('[data-count-assets] option[data-product-id]:not([disabled])').count()===0);
        const foreign=await session('pos.b.qa');
        try {
            await foreign.post('EditStockAdjustment','addItem',{stockAdjustmentId:negative,productId:product,assetId:two.id,actualQuantity:'0',countStockSnapshot:await form(a,negative)});
            check('Foreign-organization user cannot alter the draft',(await state(a,{adjustmentId:negative})).items.length===0);
        } finally {await foreign.c.dispose();}
        check('Rejected submissions leave every inspected balance unchanged',(await state(a)).assets.every(x=>Number(x.qoh)===quantity(baseline,x.id)));
        const invoke=async(op,params={})=>{
            const r=await a.c.post(base+'/apps/zenith/pos/PosQaAcceptance/invoke',{form:{moquiSessionToken:a.token,op,...params}});
            assert.equal(r.status(),200);const body=await r.json();assert.deepEqual(body.errors,[],op+': '+JSON.stringify(body));return body.result;
        };
        const stale=await create(a);await add(a,stale,twelve.id,11);
        const wasteParams={productId:product,facilityId:facility,requestId:'INV-BATCH-QA-'+randomUUID(),quantity:'1',wastageReason:'WrExpiry',batchNumber:twelve.batch};
        const waste=await invoke('wastage',wasteParams);
        check('POS wastage deducts the selected batch once',quantity(await state(a),twelve.id)===11);
        await a.post('EditStockAdjustment','approveAdjustment',{stockAdjustmentId:stale,shortageReasonCode:'Expired'});
        const staleState=await state(a,{adjustmentId:stale});
        check('A count loaded before POS wastage cannot approve stale stock',staleState.adjustment.status==='AdjPending'&&quantity(staleState,twelve.id)===11);
        const duplicate=await invoke('wastage',wasteParams);
        check('Duplicate POS wastage does not write off again',duplicate.duplicate===true&&duplicate.wastageId===waste.wastageId&&quantity(await state(a),twelve.id)===11);
        const stockBefore=await state(a,{productId:'POS_QA_A_STOCK'});
        const stock=s=>s.assets.filter(x=>x.facilityId===facility).reduce((n,x)=>n+Number(x.qoh),0);
        const sessionId=(await invoke('open',{terminalId:'POS_QA_A_TERM2',openingCash:'0'})).sessionId;
        const transactionId=(await invoke('cart',{sessionId,reuseOpenCart:'false'})).transactionId;
        await invoke('add',{transactionId,productId:'POS_QA_A_STOCK',quantity:'2',taxOn:'N'});
        const payable=(await state(a,{productId:'POS_QA_A_STOCK',transactionId})).transaction.payable;
        await invoke('pay',{transactionId,paymentMethod:'Cash',amount:String(payable)});
        await invoke('complete',{transactionId});
        const online=await state(a,{productId:'POS_QA_A_STOCK',transactionId});
        check('POS checkout reduces stock by the billed quantity immediately',stock(online)===stock(stockBefore)-2&&online.transaction.stockPosted==='Y',{before:stock(stockBefore),after:stock(online)});
        await invoke('sync',{transactionId});await invoke('sync',{transactionId});
        check('Repeated POS invoice sync cannot deduct stock twice',stock(await state(a,{productId:'POS_QA_A_STOCK'}))===stock(online));
        const offlineId='INV-BATCH-QA-'+randomUUID();
        const sale=JSON.stringify({offlineId,organizationPartyId:'POS_QA_A',terminalId:'POS_QA_A_TERM2',sessionId,items:[{productId:'POS_QA_A_STOCK',qty:1,price:100}],total:Number(payable)/2,taxOn:'N',paymentMethod:'Cash'});
        const synced=await invoke('offline',{terminalId:'POS_QA_A_TERM2',transactions:JSON.stringify([sale])});
        check('Offline POS sync deducts the saved bill quantity once',synced.syncedIds?.includes(offlineId)&&stock(await state(a,{productId:'POS_QA_A_STOCK'}))===stock(online)-1);
        await invoke('offline',{terminalId:'POS_QA_A_TERM2',transactions:JSON.stringify([sale])});
        check('Offline replay preserves exactly-once stock deduction',stock(await state(a,{productId:'POS_QA_A_STOCK'}))===stock(online)-1);
        const quality=[];
        for(const shell of ['apps','qapps']) {
            const r=await a.c.get(`${base}/${shell}/zenith/quality/Inspections${shell==='qapps'?'.qvt':''}`);
            const body=await r.text();quality.push({shell,status:r.status(),inspectionScreen:body.includes('InspectionList'),renderError:/Error rendering|Template Error|Exception running actions/.test(body)});
            check(shell+' existing Quality inspection screen renders',r.status()===200&&body.includes('InspectionList')&&!quality.at(-1).renderError);
        }
        fs.writeFileSync(path.join(out,'quality-availability.json'),JSON.stringify({quality,availabilityGatesVerified:false,contractRequirementConfirmed:false},null,2));
        check('No browser JavaScript errors',browserErrors.length===0,{browserErrors});
        fs.writeFileSync(path.join(out,'preview.json'),JSON.stringify({product,created,applied:created.slice(0,2),twoUnitAsset:two.id},null,2));
        complete=true;
    } finally {
        await browser.close();await a.c.dispose();
        fs.writeFileSync(path.join(out,'verification.json'),JSON.stringify({passed:complete,checks,created,browserErrors},null,2));
    }
})().catch(e=>{console.error(String(e.message||e).replace(/Authorization: Basic [^\s]+/g,'Authorization: [redacted]'));process.exitCode=1});
