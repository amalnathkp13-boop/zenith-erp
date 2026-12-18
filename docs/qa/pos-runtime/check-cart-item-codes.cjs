// Production checkout CSS, server-rendered product cell and complete cart engine.
// Controlled loopback responses isolate the reported rendering regression; no ERP writes.
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'../../..'),assets=path.join(root,'component/zenith-erp-app/screen/zenithstatic');
const css=fs.readFileSync(process.env.POS_QA_CHECKOUT_CSS||path.join(assets,'css/pos-checkout.css'),'utf8');
const source=fs.readFileSync(path.join(assets,'js/pos-terminal.js'),'utf8');
const till=fs.readFileSync(path.join(assets,'js/pos-till-dialogs.js'),'utf8');
const terminal=fs.readFileSync(path.join(root,'component/zenith-erp-pos/screen/zenith/pos/Pos/Terminal.xml'),'utf8');
const cellStart=terminal.indexOf('<td style="padding:2px 10px">',terminal.indexOf('<#list cartItems as item>'));
assert(cellStart>=0,'Initial product cell exists');
const productCell=terminal.slice(cellStart,terminal.indexOf('</td>',cellStart)+5);
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const modes=[{id:'RETAIL',name:'Retail'},{id:'WHOLESALE',name:'Wholesale'},{id:'CUSTOM',name:'Custom'}];
const products=[{productId:'106733',productName:'Sample silver spoon',barcode:'SPOON',listPrice:250},
 {productId:'106480',productName:'Sample long size note',barcode:'NOTE',listPrice:40},
 {productId:'107040',productName:'<b>QA</b> "Test" & தமிழ்',barcode:'LITERAL',listPrice:100}];
const carts=new Map();let releaseAdd,addSeen;
function line(product,seq,mode){return {pid:product.productId,name:product.productName,seq:String(seq),price:product.listPrice,qty:1,total:product.listPrice,tax:0,disc:0,mode,uom:'Nos'};}
function result(cart){const sub=cart.items.reduce((sum,item)=>sum+item.total,0);return {success:true,transactionId:'QA_CART',sourceRevision:'QA_REVISION',originState:'33',destinationState:'33',paid:0,items:cart.items,modes,mode:cart.mode,modeLabel:cart.mode,taxOn:'N',sub,tax:0,disc:0,grand:sub,pay:sub,tQty:cart.items.reduce((sum,item)=>sum+item.qty,0),canOverride:true};}
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1'),cart=carts.get(req.headers['x-qa-cart']);
 const json=data=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify(data));};
 if(url.pathname==='/checkout.css'){res.setHeader('Content-Type','text/css');res.end(css);return;}
 if(url.pathname==='/cart-engine.js'){res.setHeader('Content-Type','application/javascript');res.end(till+'\n'+source);return;}
 if(url.pathname.endsWith('/posAssetVersion')){json({ver:1});return;}
 if(url.pathname.endsWith('/exportPosCatalog')){json({version:2,userId:'QA_USER',organizationPartyId:'QA_ORG',terminalId:'QA_TERM',canOverride:true,state:'33',modes,products:products.map(p=>({...p,prices:Object.fromEntries(modes.map(m=>[m.id,{price:p.listPrice,disc:0}])),uom:'Nos'}))});return;}
 if(url.pathname.endsWith('/ajaxCart')){
  let body='';for await(const chunk of req)body+=chunk;const params=new URLSearchParams(body),action=params.get('action');
  if(action==='addItem'){
   const p=products.find(p=>p.productId===params.get('productId'));assert(p);
   const existing=cart.items.find(item=>item.pid===p.productId);
   if(existing){existing.qty++;existing.total=existing.qty*existing.price;}else cart.items.push(line(p,cart.items.length+1,cart.mode));
   if(addSeen){const seen=addSeen;addSeen=null;seen();await new Promise(resolve=>{releaseAdd=resolve;});}
  }
  const item=cart.items.find(item=>item.seq===params.get('itemSeqId'));
  if(action==='updateQty'&&item){item.qty=Number(params.get('newQty'));item.total=item.price*item.qty;}
  if(action==='updatePrice'&&item){item.price=Number(params.get('newPrice'));item.total=item.price*item.qty;}
  if(action==='setItemMode'&&item)item.mode=params.get('itemMode');
  if(action==='removeItem')cart.items=cart.items.filter(item=>item!==item);
  json({...result(cart),addedItemSeqId:cart.items.at(-1)?.seq});return;
 }
 if(req.method==='POST'){json({success:true});return;}
 const rows=cart.items.map((item,index)=>'<tr><td>'+(index+1)+'</td>'+productCell.replace(/\$\{[^}]+\}/g,expr=>escape(expr.includes('cartDisplayNames')?item.name:item.pid))+'<td>'+escape(item.mode)+'</td><td><input class="aj-p" data-seq="'+item.seq+'" value="'+item.price+'"></td><td><input class="aj-qi" data-seq="'+item.seq+'" value="'+item.qty+'"></td><td>0</td><td>'+item.total+'</td><td></td></tr>').join('');
 res.setHeader('Content-Type','text/html');res.end(`<!doctype html><meta charset="utf-8"><title>POS item-code regression</title><link rel="stylesheet" href="/checkout.css"><body class="Terminal pos-mode-${cart.layout}"><div class="z-pos-page"><main id="pos-terminal-root" class="pos-checkout-reference"><header class="nb-hrow">POS item-code regression · ${cart.mode}</header><nav class="nb-actionbar">Bill items</nav><section class="pos-left-panel"></section><div class="pos-cart-heading">Bill items</div><div id="cartScroll" class="pos-cart"><table><thead><tr>${['#','Product','Mode','Rate','Qty','Tax','Total','Action'].map(t=>'<th>'+t+'</th>').join('')}</tr></thead><tbody>${rows}</tbody></table></div><aside class="nb-side"></aside><div class="pos-summary"></div><form id="cartInlineAddForm" hidden><input name="posOrganizationPartyId" value="QA_ORG"><input name="posTerminalId" value="QA_TERM"><input name="sessionId" value="QA_SESSION"><input name="salesModeId" value="${cart.mode}"><input name="transactionId" value="QA_CART"><input name="taxOn" value="N"><input name="moquiSessionToken" value="qa"><input id="pos-offline-user" value="QA_USER"></form><div class="pos-cart-search"><input id="cartInlineSearch"></div></main></div><script src="/cart-engine.js"></script></body>`);
});
(async()=>{
 server.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
 const base='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({headless:true,executablePath:process.env.POS_QA_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 let checks=0;
 async function codes(page,expected,label){
  const codeLines=page.locator('.pos-cart-item-code');assert.deepEqual((await codeLines.allTextContents()).map(s=>s.trim()),expected,label+' values');
  for(const code of await codeLines.all())assert(await code.isVisible(),label+' code is visible');
  checks++;
 }
 try{
  for(const layout of ['normal','advanced'])for(const mode of modes)for(const width of [1600,1024,390]){
   const key=layout+'-'+mode.id+'-'+width;
   carts.set(key,{layout,mode:mode.id,items:[line(products[0],1,mode.id)]});
   const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block',extraHTTPHeaders:{'X-QA-Cart':key}});
   try{
    const page=await context.newPage();
    // Hold only the cart engine so the actual initial product-cell markup is checked first.
    let releaseEngine;const engineGate=new Promise(resolve=>{releaseEngine=resolve;});
    await page.route('**/cart-engine.js',async route=>{await engineGate;await route.continue();});
    await page.goto(base+'/apps/zenith/pos/Terminal',{waitUntil:'commit'});await page.locator('.pos-cart-item-code').waitFor({state:'attached'});await page.waitForFunction(()=>!!document.querySelector('link[rel=stylesheet]')?.sheet);
    await codes(page,['106733'],key+' initial render');releaseEngine();
    await page.waitForFunction(()=>window._posRefreshCart&&window._posOffline?.lookup('106733'));
    await page.evaluate(()=>window._posRefreshCart());await codes(page,['106733'],key+' live refresh');
    for(const p of products.slice(1)){
     const seen=new Promise(resolve=>{addSeen=resolve;});const saved=page.waitForResponse(r=>r.url().endsWith('/ajaxCart')&&new URLSearchParams(r.request().postData()).get('action')==='addItem');
     await page.evaluate(p=>window._posAjax(p.productId,p.listPrice,p.productName),p);await seen;
     const expected=products.slice(0,products.indexOf(p)+1).map(p=>p.productId);
     await page.waitForFunction(n=>document.querySelectorAll('.pos-cart-item-code').length===n,expected.length);await codes(page,expected,key+' optimistic add');releaseAdd();releaseAdd=null;
     await saved;await page.waitForFunction(()=>![...document.querySelectorAll('[data-pos-line-key]')].some(row=>row.dataset.posLineKey.startsWith('t#')));await codes(page,expected,key+' confirmed add');
    }
    assert.equal(await page.locator('.pos-cart tbody b').count(),0,'Literal product names remain text');
    const qtySaved=page.waitForResponse(r=>r.url().endsWith('/ajaxCart')&&new URLSearchParams(r.request().postData()).get('action')==='updateQty');await page.locator('.aj-qi').first().fill('2');await page.locator('.aj-qi').first().press('Enter');await qtySaved;await page.evaluate(()=>new Promise(requestAnimationFrame));await codes(page,products.map(p=>p.productId),key+' quantity edit');
    const modeSaved=page.waitForResponse(r=>r.url().endsWith('/ajaxCart')&&new URLSearchParams(r.request().postData()).get('action')==='setItemMode');await page.locator('.aj-mode').first().selectOption(mode.id==='WHOLESALE'?'CUSTOM':'WHOLESALE');await modeSaved;await page.evaluate(()=>new Promise(requestAnimationFrame));await codes(page,products.map(p=>p.productId),key+' line mode change');
    await context.setOffline(true);await page.waitForFunction(()=>window._posOffline.active());
    await page.evaluate(()=>window._posOffline.add('106480'));await page.waitForFunction(()=>document.querySelector('[data-pos-product="106480"] .aj-qi')?.value==='2');await codes(page,products.map(p=>p.productId),key+' offline update');
    if(process.env.POS_QA_OUT&&layout==='normal'&&mode.id==='WHOLESALE'&&width===1600){fs.mkdirSync(process.env.POS_QA_OUT,{recursive:true});await page.screenshot({path:path.join(process.env.POS_QA_OUT,'cart-codes-after-offline-update.png'),fullPage:true});}
    await context.setOffline(false);
    await page.reload({waitUntil:'domcontentloaded'});await codes(page,products.map(p=>p.productId),key+' reload');
   }finally{if(releaseAdd)releaseAdd();await context.close();}
  }
  console.log('PASS POS item codes: '+checks+' browser checks across both layouts, all three sale modes, desktop/tablet/mobile, initial/live/optimistic/confirmed/offline/reloaded carts');
 }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);if(releaseAdd)releaseAdd();server.close();process.exitCode=1;});
