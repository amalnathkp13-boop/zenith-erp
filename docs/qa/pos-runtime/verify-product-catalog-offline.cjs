// Run the real terminal script against disposable catalog responses and device storage.
const assert = require('node:assert/strict'), fs = require('node:fs'), http = require('node:http'), path = require('node:path');
const {chromium} = require('playwright');
const source = fs.readFileSync(process.env.POS_QA_SOURCE || path.resolve(__dirname, '../../../component/zenith-erp-app/screen/zenithstatic/js/pos-terminal.js'), 'utf8');
const products = Array.from({length:131}, (_, i) => ({productId:'QA_P'+i, productName:'Product '+String(i).padStart(3,'0'),
    printName:'Receipt label '+i, barcode:'CODE'+i, listPrice:10+i, prices:{RETAIL:{price:10+i}}, taxRates:[], interstateRates:[],
    requiresVariant:i===129}));
const workspace = {version:2, organizationPartyId:'QA_ORG', terminalId:'QA_TERM', userId:'QA_USER', canOverride:true,
    modes:[{id:'RETAIL',name:'Retail'}], products, gridStockTracking:Object.fromEntries(products.map(p => [p.productId,false])),
    gridCategories:{QA_CATEGORY:products.slice(100).map(p => p.productId)}};
let exportKind = 'valid';
const server = http.createServer(async (req,res) => {
    const url = new URL(req.url,'http://localhost');
    const json = value => {res.setHeader('Content-Type','application/json');res.end(JSON.stringify(value));};
    if(url.pathname==='/terminal.js'){res.setHeader('Content-Type','application/javascript');res.end(source);return;}
    if(url.pathname.endsWith('/exportPosCatalog')){
        json(exportKind==='malformed'?{...workspace,products:null}:exportKind==='foreign'?{...workspace,userId:'OTHER_USER'}:workspace);return;
    }
    if(url.pathname.endsWith('/posAssetVersion')){json({ver:1});return;}
    if(url.pathname.endsWith('/catalogRevision')){json({success:true,revision:'r1',modes:workspace.modes});return;}
    if(url.pathname.endsWith('/productGrid')){json({success:true,products:products.slice(0,60).map(p=>({productId:p.productId,name:p.productName,pseudoId:p.barcode,price:p.listPrice,priceText:'₹'+p.listPrice,stockText:'Stock: not tracked'})),hasMore:true,nextOffset:60});return;}
    if(url.pathname.endsWith('/lookupProducts')){json(products.slice(0,10));return;}
    if(url.pathname.endsWith('/restoreOfflineDraft')){json({rejected:true,error:'Disposable fixture retains the local draft.'});return;}
    if(url.pathname.endsWith('/ajaxCart')){json({success:true,transactionId:'',items:[],held:[],pay:0,tQty:0,modes:workspace.modes});return;}
    res.setHeader('Content-Type','text/html');res.end(`<!doctype html><meta charset="utf-8"><title>Catalog regression fixture</title>
      <div id="pos-terminal-root" class="pos-checkout-reference"><form id="cartInlineAddForm" data-catalog-revision="r1">
      <input name="posOrganizationPartyId" value="QA_ORG"><input name="posTerminalId" value="QA_TERM"><input name="sessionId" value="QA_SESSION">
      <input name="transactionId" value=""><input name="salesModeId" value="RETAIL"><input name="taxOn" value="N"><input name="catId" value="">
      <input name="moquiSessionToken" value="fixture"><input id="pos-offline-user" value="QA_USER"></form>
      <div class="pos-product-grid"></div><div class="pos-cart" id="cartScroll"><table><tbody></tbody></table></div><div class="pos-summary"></div>
      <input id="cartInlineSearch"><div id="cartSearchDropdown"></div></div><script>window._posCurrentTax=()=> 'N';</script><script src="/terminal.js"></script>`);
});
const passed = [];
function check(name,actual,expected){assert.deepEqual(actual,expected,name);passed.push(name);console.log('PASS '+name);}
(async()=>{
    server.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
    const base='http://127.0.0.1:'+server.address().port;
    const browser=await chromium.launch({executablePath:process.env.POS_QA_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe'});
    const context=await browser.newContext({serviceWorkers:'block'}), errors=[];
    try{
        let page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
        await page.goto(base+'/apps/zenith/pos/Terminal');
        await page.waitForFunction(()=>window._posOffline?.catalogSize()===131 && window._gridSearch);
        check('full catalog includes products beyond the first visible page',await page.evaluate(()=>{
            const all=[];for(let offset=0;offset<131;offset+=60)all.push(..._posOffline.gridPage({productOffset:offset}).products.map(p=>p.name));return all;
        }),products.map(p=>p.productName));
        // The request is already on the wire when the browser loses its connection.
        let release;const gate=new Promise(r=>release=r);
        await page.route('**/Terminal/productGrid',async route=>{await gate;await route.fulfill({contentType:'application/json',body:JSON.stringify({success:true,products:[{productId:'STALE',name:'Receipt label stale'}]})}).catch(()=>{});});
        const started=page.waitForRequest('**/Terminal/productGrid');
        await page.evaluate(()=>{window._gridSearch('Product');});await started;
        await context.setOffline(true);release();
        await page.waitForFunction(()=>document.querySelectorAll('.pos-product-grid form').length===60);
        check('connection loss replaces interrupted network results with cached product names',await page.locator('.pos-product-grid button div:first-child').allTextContents(),products.slice(0,60).map(p=>p.productName));
        await page.locator('.pos-load-more').click();
        await page.waitForFunction(()=>document.querySelectorAll('.pos-product-grid form').length===120);
        await page.locator('.pos-load-more').click();
        await page.waitForFunction(()=>document.querySelectorAll('.pos-product-grid form').length===131);
        check('offline Load more reaches every cached product',await page.locator('.pos-product-grid form').count(),131);
        check('offline categories include later-page products',await page.evaluate(()=>_posOffline.gridPage({catId:'QA_CATEGORY'}).products.map(p=>p.productId)),products.slice(100).map(p=>p.productId));
        await page.locator('#cartInlineSearch').fill('Product 130');
        await page.waitForFunction(()=>document.querySelectorAll('.cart-dd-item').length===1);
        check('offline search finds products outside the online first page',await page.locator('.dd-name').allTextContents(),['Product 130']);
        await page.locator('#cartInlineSearch').fill('');
        for(let i=0;i<3;i++){
            await context.setOffline(false);await page.waitForFunction(()=>_posOffline.connectionState()==='Online');
            await context.setOffline(true);await page.waitForFunction(()=>_posOffline.connectionState()==='Offline');
            check('connection cycle '+(i+1)+' retains the entire catalog',await page.evaluate(()=>_posOffline.catalogSize()),131);
        }
        await page.unroute('**/Terminal/productGrid');
        await context.setOffline(false);await page.waitForFunction(()=>_posOffline.connectionState()==='Online');
        for(const kind of ['malformed','foreign']){
            exportKind=kind;await page.evaluate(()=>_posOffline.cacheCatalog());
            check(kind+' export cannot erase the valid device catalog',await page.evaluate(()=>_posOffline.catalogSize()),131);
        }
        exportKind='valid';await context.setOffline(true);
        await page.locator('#cartInlineSearch').fill('Product 129');
        await page.locator('.cart-dd-item').filter({hasText:'Choose variant SKU'}).click();
        check('offline selection never adds a variant parent to the cart',await page.locator('.pos-cart .aj-p').count(),0);
        check('offline grid identifies a variant parent instead of quoting its price',await page.evaluate(()=>
            _posOffline.gridPage({searchTerm:'Product 129'}).products[0].priceText),'Choose variant SKU');
        await page.evaluate(()=>_posOffline.add('QA_P130'));await page.locator('.aj-p').waitFor();
        check('new offline cart displays the product master name',(await page.locator('.pos-cart tbody').innerText()).includes('Product 130'),true);
        // Reproduce a cache/draft written by an older build, with receipt labels in UI name fields.
        await page.evaluate(()=>new Promise((resolve,reject)=>{
            const request=indexedDB.open('ZenithPosOffline-QA_ORG');request.onerror=reject;request.onsuccess=()=>{
                const db=request.result,tx=db.transaction('state','readwrite'),store=tx.objectStore('state'),all=store.getAll();
                all.onsuccess=()=>all.result.forEach(row=>{
                    if(row.key.startsWith('config:')) row.value.products.forEach(p=>p.name=p.printName);
                    if(row.key.startsWith('draft:') && row.value) row.value.items.forEach(p=>p.name=p.printName);
                    store.put(row);
                });tx.oncomplete=()=>{db.close();resolve();};tx.onerror=reject;
            };
        }));
        await context.setOffline(false);await page.close();
        page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
        await page.route('**/exportPosCatalog',route=>route.abort());
        await page.goto(base+'/apps/zenith/pos/Terminal');
        await page.waitForFunction(()=>_posOffline?.catalogSize()===131);
        await context.setOffline(true);await page.locator('.aj-p').waitFor();
        check('legacy cached tile names are repaired without a network export',await page.evaluate(()=>_posOffline.lookup('QA_P130').name),'Product 130');
        check('restored draft uses the original name rather than its receipt label',(await page.locator('.pos-cart tbody').innerText()).includes('Product 130'),true);
        check('receipt label is retained independently on the saved line',await page.evaluate(()=>new Promise(resolve=>{
            const request=indexedDB.open('ZenithPosOffline-QA_ORG');request.onsuccess=()=>{
                const db=request.result,tx=db.transaction('state'),all=tx.objectStore('state').getAll();all.onsuccess=()=>resolve(all.result.find(r=>r.key.startsWith('draft:')).value.items[0].printName);tx.oncomplete=()=>db.close();
            };
        })),'Receipt label 130');
        const cold=await browser.newContext({serviceWorkers:'block'});
        try{
            const tab=await cold.newPage();let finish;const download=new Promise(r=>finish=r);
            await tab.route('**/exportPosCatalog',async route=>{await download;await route.fulfill({contentType:'application/json',body:JSON.stringify(workspace)}).catch(()=>{});});
            const started=tab.waitForRequest('**/exportPosCatalog');
            await tab.goto(base+'/apps/zenith/pos/Terminal');await started;
            await cold.setOffline(true);await tab.waitForFunction(()=>_posOffline.paused());
            finish();await tab.waitForFunction(()=>_posOffline.catalogSize()===131 && !_posOffline.paused());
            await tab.evaluate(()=>_posOffline.add('QA_P130'));await tab.locator('.aj-p').waitFor();
            check('first download completing during a disconnect unblocks the cached workspace',(await tab.locator('.pos-cart tbody').innerText()).includes('Product 130'),true);
        }finally{await cold.close();}
        const gateway=await browser.newContext({serviceWorkers:'block'});
        try{
            const tab=await gateway.newPage();
            await tab.goto(base+'/apps/zenith/pos/Terminal');await tab.waitForFunction(()=>_posOffline?.catalogSize()===131 && window._gridSearch);
            await tab.route('**/Terminal/productGrid',route=>route.fulfill({status:503,body:'gateway unavailable'}));
            await tab.route('**/Terminal/posAssetVersion',route=>route.fulfill({status:503,body:'gateway unavailable'}));
            await tab.evaluate(()=>{document.getElementById('cartInlineSearch').value='Product 130';return _gridSearch('Product 130');});
            await tab.waitForFunction(()=>_posOffline.connectionState()==='Offline' && document.querySelectorAll('.pos-product-grid form').length===1);
            check('server outage falls back even when navigator reports online',await tab.locator('.pos-product-grid button div:first-child').allTextContents(),['Product 130']);
        }finally{await gateway.close();}
        check('no browser script errors',errors,[]);
        console.log('PASS '+passed.length+' product catalog regression checks');
    }finally{await context.close();await browser.close();server.close();}
})().catch(error=>{console.error(error);server.close();process.exitCode=1;});
