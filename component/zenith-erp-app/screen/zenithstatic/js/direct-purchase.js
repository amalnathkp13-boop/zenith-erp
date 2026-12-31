/* Direct Purchase entry. The server repeats every check; totals here are a preview. */
(function () {
 'use strict';
 var BIN='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/></svg>';
 function make(tag,cls,text){var e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;}
 function read(input){var v=input.value.trim().replace(/,/g,'');return /^(\d+\.?\d{0,6}|\.\d{1,6})$/.test(v)?Number(v):NaN;}
 function money(v){return v.toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});}
 function boot() {
  // On /apps the form can be on screen before the rest of it has arrived.
  if(document.readyState==='loading')return;
  var form=document.getElementById('DirectPurchaseForm');if(!form||form.dataset.ready)return;form.dataset.ready='1';
  var page=form.closest('.dp-page'),$=function(s){return form.querySelector(s);},f=form.elements,lines=$('.dp-lines'),say=$('.dp-say'),status=$('.dp-status'),save=$('.dp-save'),vendor=$('.dp-vendor'),add=$('.dp-product'),side=$('.dp-side'),sideButton=page.querySelector('.dp-more'),recentButton=page.querySelector('.dp-quiet'),done=page.querySelector('.dp-done'),serial=0,busy=false,billCheck=0,gstChosen=false,charges=[f.freightAmount,f.otherChargesAmount,f.discountAmount];
  var rows=function(){return Array.from(lines.children);},part=function(row,name){return row.querySelector('.dp-'+name);};
  function charge(i){return i.value.trim()?read(i):0;}
  // Y: prices include GST. N: GST is extra on the bill. X: the price typed is all that was paid. A: GST is extra and goes into the cost.
  function bill(){if(added)return added.checked?'A':'X';var i=form.querySelector('[name=pricesIncludeGst]:checked');return i?i.value:'X';}
  function gst(){return bill()==='Y';}
  // One question on screen: No is X, Yes is Y. The rare bill that adds GST below its items is N, a tick in Bill details that is off for every new entry.
  // A shop whose own bills have no GST sees one tick instead: off is X, on is A.
  var added=$('.dp-added-box'),below=$('.dp-below-box'),yes=below&&form.querySelector('[name=pricesIncludeGst]:not([value=X])');
  function setBill(v){if(added){added.checked=v==='A'||v==='N';f.pricesIncludeGst.value=bill();}else if(below){below.checked=v==='N';yes.value=v==='N'?'N':'Y';(v==='X'?form.querySelector('[name=pricesIncludeGst][value=X]'):yes).checked=true;}else return;rows().forEach(function(r){clear(part(r,'cost'));});total();}
  // The stock cost never includes GST. The rate is the product's own; the server works it out again.
  function price(row){var p=read(part(row,'cost'))||0;return gst()&&row.dataset.gst!==''?p*100/(100+Number(row.dataset.gst)):p;}
  function dirty(){return !!(vendor.value||add.value||lines.children.length||f.vendorInvoiceNumber.value||f.notes.value||charges.some(function(i){return i.value.trim();}));}

  // Mistakes are written next to the box they belong to.
  function clear(input){var id=input.getAttribute('data-error');if(!id)return;var e=document.getElementById(id);if(e)e.remove();input.removeAttribute('data-error');input.removeAttribute('aria-invalid');input.removeAttribute('aria-describedby');}
  function fail(input,text,link){clear(input);var e=make('p','dp-error',text),box=input.closest('.dp-line')||input.closest('.dp-field')||input.closest('.dp-add');if(side.contains(input))showSide(true);e.id='dp-error-'+(++serial);if(link){e.append(' ',link);}box.appendChild(e);input.setAttribute('data-error',e.id);input.setAttribute('aria-invalid','true');input.setAttribute('aria-describedby',e.id);return input;}
  form.addEventListener('input',function(e){clear(e.target);done.hidden=true;if(!form.querySelector('[aria-invalid]'))status.textContent='';total();});
  form.addEventListener('change',function(e){clear(e.target);if(e.target===added){gstChosen=true;setBill(added.checked?'A':'X');}else if(e.target===below){gstChosen=true;setBill(below.checked?'N':'Y');}else if(e.target.name==='pricesIncludeGst'){gstChosen=true;setBill(e.target.value==='X'?'X':'Y');}else if(e.target.name==='paidNow')setPaid(e.target.value==='Y');else if(e.target===account)total();});

  // What this entry leaves owed to the vendor. A bill in rupees is rounded to the rupee.
  var account=$('.dp-account');
  function paysNow(){return !!account&&form.querySelector('[name=paidNow]:checked').value==='Y';}
  function setPaid(on){var note=$('.dp-pay-note');if(note){note.hidden=!on;on=false;}form.querySelector('[name=paidNow][value='+(on?'Y':'N')+']').checked=true;total();}
  function sign(v){return (form.dataset.inr?'₹':form.dataset.currency+' ')+money(v);}
  function total(){
   var all=rows(),typed=0,sum=0,extra=0,way=bill()==='A'?'N':bill();
   all.forEach(function(r,i){part(r,'number').textContent=i+1;var q=read(part(r,'qty'))||0,amount=q*(read(part(r,'cost'))||0);typed+=amount;sum+=q*price(r);extra+=amount*(Number(r.dataset.gst)||0)/100;part(r,'amount').textContent=money(amount);
    // What one piece really costs with its GST, whichever way the bill prints it.
    var paid=read(part(r,'cost'))||0;part(r,'gross').textContent=!paid||r.dataset.gst===''?'\u2013':money(way==='N'?paid*(100+Number(r.dataset.gst))/100:paid);});
   // The total is what the supplier's bill says. Stock cost leaves the GST out; the server works that out.
   var off=charge(charges[2])||0;if(way!=='N')extra=0;else if(typed)extra*=Math.max(0,typed-off)/typed;
   var due=Math.max(0,typed+extra+(charge(charges[0])||0)+(charge(charges[1])||0)-off);$('.dp-total').textContent=money(due);
   if(form.dataset.inr)due=Math.round(Math.round(due*100)/100);if(account)account.hidden=!paysNow();
   $('.dp-owe').textContent=!due?'Saves the stock and the vendor’s bill.':paysNow()?sign(due)+' will be saved as paid from '+account.selectedOptions[0].textContent+'.':'You will owe '+(f.vendorPartyId.value?vendor.value:'the vendor')+' '+sign(due)+'.';
   var tax=way==='Y'?typed-sum:extra,unset=way==='X'?0:all.filter(function(r){return r.dataset.gst==='';}).length,note=$('.dp-gst-note');
   note.textContent=(tax<0.005?'':'Includes GST ₹'+money(tax)+'. ')+(unset?'GST is not set for '+unset+(unset===1?' product.':' products.'):all.length&&way!=='X'?'Match this with the bill.':'');note.hidden=!note.textContent;$('.dp-items').classList.toggle('no-gst',way==='X');
   // The heading says which price to type. With GST already in it, a second price column would only repeat it.
   var asked=below&&{Y:'Price with GST',N:'Price before GST'}[way]||'Price';$('.dp-price-head').textContent=asked;all.forEach(function(r){part(r,'cost').previousSibling.textContent=asked;});
   $('.dp-items').classList.toggle('with-gst',way==='Y');if(below)$('.dp-below').hidden=way==='X';
   // With "Bill details" closed, what was typed there still shows.
   var told=[['Bill',f.vendorInvoiceNumber],['Freight',charges[0]],['Other charges',charges[1]],['Discount',charges[2]]].filter(function(x){return x[1].value.trim();}).map(function(x){return x[0]+' '+x[1].value.trim();});
   if(below&&way==='N')told.push('Prices without GST');
   if(f.notes.value.trim())told.push('Note');
   [['Bill date',f.invoiceDate],['Received',f.deliveryDate]].forEach(function(x){if(x[1].value&&x[1].value!==form.dataset.today)told.push(x[0]+' '+x[1].value.split('-').reverse().join('/'));});
   $('.dp-filled').textContent=told.join(', ');$('.dp-count').textContent=all.length||'';lines.parentNode.classList.toggle('is-empty',!all.length);
   save.disabled=busy||!all.length||!!form.dataset.noLocation;
  }

  function get(path,query){var u=new URL(form.dataset.base+'/'+path,location.origin);Object.keys(query||{}).forEach(function(k){u.searchParams.set(k,query[k]);});return fetch(u,{credentials:'same-origin',headers:{Accept:'application/json'}}).then(function(r){if(!r.ok||(r.redirected&&/\/Login/.test(r.url)))throw new Error();return r;});}

  // One picker for vendors and products. It remembers the chosen record, so the box shows only the name.
  function picker(input,o){
   var list=input.closest('.dp-combo').querySelector('.dp-list'),box=list.querySelector('.dp-options'),found=list.querySelector('.dp-found'),items=[],active=-1,loaded=null,timer,turn=0;
   input.setAttribute('role','combobox');input.setAttribute('aria-autocomplete','list');input.setAttribute('aria-controls',box.id);input.setAttribute('aria-expanded','false');
   function close(){list.hidden=true;input.setAttribute('aria-expanded','false');input.removeAttribute('aria-activedescendant');}
   function mark(n){active=n;Array.from(box.children).forEach(function(e,i){e.setAttribute('aria-selected',String(i===n));if(i===n){input.setAttribute('aria-activedescendant',e.id);e.scrollIntoView({block:'nearest'});}});}
   function name(text,term){var strong=make('strong'),at=text.toLowerCase().indexOf(term.toLowerCase());if(at<0||!term)strong.textContent=text;else strong.append(text.slice(0,at),make('mark',null,text.slice(at,at+term.length)),text.slice(at+term.length));return strong;}
   function open(term){box.replaceChildren();items.forEach(function(item,i){var e=make('div','dp-option'),left=make('div'),view=o.view(item);e.id=box.id+'-'+i;e.setAttribute('role','option');left.append(name(item.name,term),make('small',null,view.under));e.append(left,make('div','dp-meta'));(view.side||[]).forEach(function(t){e.lastChild.appendChild(make('span',null,t));});e.addEventListener('mousedown',function(x){x.preventDefault();});e.addEventListener('click',function(){choose(item);});box.appendChild(e);});
    found.textContent=items.length?(items.length===25?'First 25 matches. Type more to narrow.':items.length+(items.length===1?' match':' matches')):o.none(term);list.hidden=false;input.setAttribute('aria-expanded','true');if(items.length)mark(0);}
   function choose(item,quiet){clearTimeout(timer);turn++;close();o.pick(item,quiet);loaded=null;}
   function search(term){var mine=++turn;return get(o.path,{term:term}).then(function(r){return r.json();}).then(function(data){return mine===turn?(items=data,loaded=term,data):null;});}
   function broken(){items=[];box.replaceChildren();found.textContent='Search is not working. Check the connection and try again.';list.hidden=false;}
   input.addEventListener('input',function(){clearTimeout(timer);turn++;loaded=null;if(o.typed)o.typed();var term=input.value.trim();if(!term){close();return;}
    timer=setTimeout(function(){search(term).then(function(d){if(d&&document.activeElement===input)open(term);}).catch(broken);},200);});
   input.addEventListener('keydown',function(e){if(e.isComposing)return;var term=input.value.trim();
    if(e.key==='Escape'){if(!list.hidden){e.stopPropagation();close();}}
    else if(e.key==='ArrowDown'||e.key==='ArrowUp'){if(!list.hidden&&items.length){e.preventDefault();mark((active+(e.key==='ArrowDown'?1:-1)+items.length)%items.length);}else if(term){e.preventDefault();search(term).then(function(d){if(d)open(term);}).catch(broken);}}
    else if(e.key==='Enter'&&term&&!o.chosen()){e.preventDefault();e.stopPropagation();clearTimeout(timer);if(loaded===term&&!list.hidden&&items[active])choose(items[active]);else o.enter(term,{search:search,open:open,choose:choose,broken:broken});}});
   input.addEventListener('focus',function(){if(!o.chosen()&&loaded&&loaded===input.value.trim())open(loaded);});
   input.addEventListener('blur',function(){close();var term=input.value.trim();if(o.left&&term&&!o.chosen()){clearTimeout(timer);(loaded===term?Promise.resolve(items):search(term)).then(function(d){if(d)o.left(term,d,choose);}).catch(function(){});}});
  }
  function same(term){return function(item){return item.name.toLowerCase()===term.replace(/\s+/g,' ').toLowerCase();};}

  function pickVendor(v,quiet){
    vendor.value=v.name;f.vendorPartyId.value=v.value;clear(vendor);
    // The same vendor writes bills the same way, so start from the last choice until one is made here.
    if(v.lastGst&&!gstChosen)setBill(added||v.lastGst==='X'?v.lastGst:'Y');
    checkBill();total();
    if(!quiet)add.focus();
  }
  picker(vendor,{path:'vendors',chosen:function(){return !!f.vendorPartyId.value;},
   view:function(v){return {under:v.detail,side:[v.lastDate?'Last entry '+v.lastDate:'No entries yet']};},none:function(t){return 'No vendor matches “'+t+'”.';},
   typed:function(){f.vendorPartyId.value='';clear(f.vendorInvoiceNumber);total();},
   pick:pickVendor,
   enter:function(term,p){p.search(term).then(function(d){if(!d)return;var hit=d.filter(same(term));if(hit.length===1)p.choose(hit[0]);else p.open(term);}).catch(p.broken);},
   left:function(term,d,choose){var hit=d.filter(same(term));if(hit.length===1)choose(hit[0],true);else if(!f.vendorPartyId.value)fail(vendor,d.length?'Pick the vendor from the list.':'No vendor matches this name.');}});

  // Scans are looked up one after another, so fast scanning never mixes two barcodes.
  var scans=Promise.resolve();
  picker(add,{path:'products',chosen:function(){return false;},
   view:function(p){return {under:p.code,side:[p.lastPrice?'Last entered at '+p.lastPrice:'',p.stock==='0'?'None in stock':p.stock+' in stock']};},none:function(t){return 'No stock-tracked product matches “'+t+'”.';},
   pick:function(p){add.value='';var row=addLine(p);if(row)part(row,'qty').select();},
   enter:function(term,p){add.value='';scans=scans.then(function(){return get('products',{term:term}).then(function(r){return r.json();}).then(function(d){
     var hit=d.filter(function(i){return i.exact;});
     if(hit.length===1){var row=hit[0].scan&&!hit[0].batchRequired&&rows().find(function(r){return r.dataset.productId===hit[0].value;}),qty=row&&read(part(row,'qty'));
      if(row&&qty>=0){part(row,'qty').value=String(Math.round((qty+1)*1e6)/1e6);clear(part(row,'qty'));total();tell(hit[0].name+': quantity is now '+part(row,'qty').value+'.');}
      else{row=addLine(hit[0]);if(row){tell(hit[0].name+' added.');if(!hit[0].scan)part(row,'qty').select();}}return;}
     if(add.value){tell('Nothing matches “'+term+'”.');return;}
     add.value=term;add.focus();return p.search(term).then(function(x){if(x)p.open(term);});
    }).catch(function(){if(!add.value)add.value=term;p.broken();});});}});

  function tell(text,action,run){say.textContent=text;if(action){var b=make('button',null,action);b.type='button';b.addEventListener('click',run);say.append(' ',b);}}
  function box(row,cls,label,type,holder){var w=make('label'),i=make('input','dp-'+cls);w.appendChild(make('span','dp-cap',label));i.type=type;w.appendChild(i);holder.appendChild(w);return i;}
  // HSN and GST are saved once on the product and filled in here every time it is bought again.
  function tax(row,p){var cell=part(row,'tax'),none=p.gstRate==null,rate=make('span',none?'dp-unset':null,none?'':p.gstRate+'%');row.dataset.gst=none?'':p.gstRate;
   if(none){var a=make('a',null,'Set GST');a.href=form.dataset.product+'?productId='+encodeURIComponent(p.value);a.target='_blank';a.rel='noopener';a.title='Save the HSN and GST on this product once. It fills in here from then on.';a.setAttribute('aria-label','Set HSN and GST for '+p.name);rate.appendChild(a);}
   cell.replaceChildren(make('span','dp-hsn',p.hsn||'\u2013'),rate);}
  // Coming back from the product page: pick up the GST that was just saved.
  function refresh(){if(!form.isConnected){window.removeEventListener('focus',refresh);return;}rows().filter(function(r){return r.dataset.gst==='';}).forEach(function(r){get('products',{term:r.dataset.code}).then(function(x){return x.json();}).then(function(d){var p=d.find(function(i){return i.value===r.dataset.productId;});if(p&&p.gstRate!=null){tax(r,p);clear(part(r,'cost'));total();}}).catch(function(){});});}
  if(form.dataset.inr)window.addEventListener('focus',refresh);
  function addLine(p){
   if(lines.children.length>=100){tell('One entry can have 100 items. Receive these, then start another.');return null;}
   var row=make('div','dp-line'),what=make('div','dp-what'),sum=make('div','dp-money'),track=make('div','dp-track'),remove=make('button','dp-remove');row.dataset.productId=p.value;row.setAttribute('role','group');row.setAttribute('aria-label',p.name);
   what.append(make('strong',null,p.name),make('small','dp-code',p.code));what.title=p.name;row.append(make('span','dp-number'),what,make('span','dp-tax'));row.dataset.code=p.code;tax(row,p);
   var qty=box(row,'qty','Quantity','text',row),cost=box(row,'cost','Price','text',row);qty.inputMode=cost.inputMode='decimal';qty.value='1';cost.placeholder='0.00';
   row.append(make('span','dp-gross'));sum.append(make('span','dp-cap','Amount'),make('b','dp-amount','0.00'));remove.type='button';remove.innerHTML=BIN;remove.setAttribute('aria-label','Remove '+p.name);remove.title='Remove';row.append(sum,remove,track);
   var batch=box(row,'batch','Batch number','text',track),dates=['Made on','Expires on'].map(function(t,i){var d=box(row,i?'expiry':'manufacturing',t,'date',track);d.min='2000-01-01';d.max='2199-12-31';return d;});batch.maxLength=60;
   if(p.batchRequired)row.dataset.batch='1';else track.hidden=true;
   remove.addEventListener('click',function(){var next=row.nextSibling,near=next||row.previousSibling;row.remove();total();tell(p.name+' removed.','Undo',function(){lines.insertBefore(row,next&&next.parentNode===lines?next:null);say.textContent='';total();go(qty);});go(near?part(near,'qty'):add);});
   lines.appendChild(row);say.textContent='';clear(add);total();return row;
  }

  const voice = $('.dp-voice-trigger');
  if (voice) {
   voice.addEventListener('click',async function(){
    if(!document.getElementById('z-voice-billing-css')){
     const style=document.createElement('link');
     style.id='z-voice-billing-css';
     style.rel='stylesheet';
     style.href='/zenithstatic/css/voice-billing.css?v=4';
     document.head.append(style);
    }
    voice.disabled=true;
    try {
     if(!window.ZenithVoiceBilling?.open){
      await new Promise((resolve,reject) => {
       const script=document.createElement('script');
       script.src='/zenithstatic/js/voice-billing.js?v=11';
       script.onload=resolve;
       script.onerror=() => {script.remove();reject(new Error());};
       document.head.append(script);
      });
     }
     voice.dataset.token=window.moqui?.webrootVue?.moquiSessionToken || f.moquiSessionToken.value;
     if(voice.isConnected)window.ZenithVoiceBilling.open(voice);
    } catch {
     tell('Voice entry is unavailable. Type or scan the products instead.');
    } finally {
     voice.disabled=false;
    }
   });
   add.addEventListener('zenith:voice-purchase-add',function(event){
    const detail=event.detail, selected=detail.vendor;
    if(busy || !selected || !detail.lines.length || rows().length + detail.lines.length > 100){
     detail.completion=Promise.resolve({success:false,error:'Add no more than 100 products to one purchase.'});
     return;
    }
    if(f.vendorPartyId.value && f.vendorPartyId.value!==selected.value && rows().length){
     detail.completion=Promise.resolve({success:false,error:'This entry already has items for another vendor. Choose the current vendor, or start a separate entry.'});
     return;
    }
    if(f.vendorPartyId.value!==selected.value)pickVendor(selected,true);
    for(const line of detail.lines){
     const row=addLine(line.product);
     part(row,'qty').value=String(line.quantity);
     part(row,'cost').value=String(line.unitPrice);
    }
    total();
    tell('Voice items added. Review the purchase, then press Receive stock.');
    detail.completion=Promise.resolve({success:true});
   });
  }

  function checkBill(){var mine=++billCheck,number=f.vendorInvoiceNumber.value.trim();if(!number||!f.vendorPartyId.value||!f.invoiceDate.value)return;
   get('bill',{vendorPartyId:f.vendorPartyId.value,vendorInvoiceNumber:number,invoiceDate:f.invoiceDate.value}).then(function(r){return r.json();}).then(function(d){if(mine!==billCheck)return;clear(f.vendorInvoiceNumber);if(d.directPurchaseId)fail(f.vendorInvoiceNumber,'This bill is already entered.',entryLink(d.directPurchaseId,'See entry '+d.directPurchaseId));}).catch(function(){});}
  [f.vendorInvoiceNumber,f.invoiceDate].forEach(function(i){i.addEventListener('change',checkBill);});
  function entryLink(id,text){var find=function(){return document.querySelector('#dp-recent details[data-entry="'+id+'"]');};if(!find())return make('b',null,'It is entry '+id+'.');var b=make('button',null,text);b.type='button';b.addEventListener('click',function(){var e=find();if(e){showRecent(true);e.open=true;e.scrollIntoView({block:'center'});e.querySelector('summary').focus({preventScroll:true});}});return b;}
  function go(input){input.focus();if(input.select&&input.type==='text')input.select();input.scrollIntoView({block:'nearest'});}
  function showSide(on){side.hidden=!on;sideButton.setAttribute('aria-expanded',String(on));}
  sideButton.addEventListener('click',function(){showSide(side.hidden);go(side.hidden?add:f.vendorInvoiceNumber);});
  side.querySelector('.dp-hide').addEventListener('click',function(){showSide(false);go(add);});
  // The list slides over the entry; the entry behind it cannot be reached until it closes.
  var before=null;
  function recentOpen(){return recentButton.getAttribute('aria-expanded')==='true';}
  function showRecent(on){var list=document.getElementById('dp-recent');if(on&&!recentOpen())before=document.activeElement;list.classList.toggle('is-open',on);page.inert=on;recentButton.setAttribute('aria-expanded',String(on));
   if(on)(list.querySelector('summary')||list.querySelector('.dp-hide')).focus();else (before&&before.isConnected&&before!==document.body?before:add).focus();return list;}
  recentButton.addEventListener('click',function(){showRecent(true);});
  page.parentNode.addEventListener('click',function(e){if(e.target.closest('#dp-recent .dp-hide')||(recentOpen()&&!page.contains(e.target)&&!e.target.closest('#dp-recent')))showRecent(false);});
  // An entry whose bill could not be saved at the time gets it here.
  page.parentNode.addEventListener('click',async function(e){var b=e.target.closest('[data-bill]');if(!b||b.disabled)return;b.disabled=true;var data=new FormData(),holder=b.parentNode,reason='The bill is not saved. Try again.';
   data.set('directPurchaseId',b.dataset.bill);data.set('moquiSessionToken',window.moqui?.webrootVue?.moquiSessionToken||f.moquiSessionToken.value);
   try{var r=await (await fetch(form.dataset.base+'/saveBill',{method:'POST',body:data,credentials:'same-origin',headers:{Accept:'application/json'}})).json();if(r.ok){holder.textContent=[].concat(r.due>0?'Bill saved. You owe '+sign(r.due)+'.':'Bill saved.',r.notes||[]).join(' ');return;}reason=[].concat(r.errors||reason).join(' ');}catch(ignored){}
   b.disabled=false;var old=holder.querySelector('.dp-error');if(old)old.remove();holder.appendChild(make('span','dp-error',' '+reason));});
  var fullButton=page.querySelector('.dp-full'),root=document.documentElement;
  if(!root.requestFullscreen)fullButton.hidden=true;
  fullButton.addEventListener('click',function(){Promise.resolve(document.fullscreenElement?document.exitFullscreen():root.requestFullscreen()).catch(function(){tell('This browser did not allow full screen.');}).then(function(){go(add);});});
  document.addEventListener('fullscreenchange',function(){var on=!!document.fullscreenElement;fullButton.setAttribute('aria-pressed',String(on));fullButton.title=on?'Leave full screen':'Fill the whole screen';fullButton.setAttribute('aria-label',fullButton.title);});

  // Every step works from the keyboard. Keys match the invoice and billing pages: / product, F3 vendor, F6 details, F8 finish.
  function shown(i){return !i.disabled&&!!i.getClientRects().length;}
  function edge(i,left){return i.type!=='text'||(i.selectionStart===0&&i.selectionEnd===i.value.length)||(i.selectionStart===i.selectionEnd&&i.selectionStart===(left?0:i.value.length));}
  form.addEventListener('keydown',function(e){
   var i=e.target,row=i.closest('.dp-line'),k=e.key,to=null;if(e.isComposing||e.defaultPrevented||e.ctrlKey||e.metaKey)return;
   if(e.altKey){if(row&&(k==='Delete'||k==='Backspace')){e.preventDefault();part(row,'remove').click();}return;}
   if(e.shiftKey||i.tagName==='BUTTON'&&i!==save)return;
   if(row){var boxes=Array.from(row.querySelectorAll('input')).filter(shown),at=boxes.indexOf(i),all=rows(),r=all.indexOf(row);
    if(k==='Enter')to=boxes[at+1]||add;
    else if(k==='Escape')to=add;
    else if(i.type!=='date'&&(k==='ArrowUp'||k==='ArrowDown')){var next=all[r+(k==='ArrowUp'?-1:1)],same=next&&next.querySelector('.'+i.className);to=next?(same&&shown(same)?same:part(next,'qty')):k==='ArrowDown'?add:vendor;}
    else if(i.type!=='date'&&(k==='ArrowLeft'||k==='ArrowRight')&&edge(i,k==='ArrowLeft'))to=boxes[at+(k==='ArrowLeft'?-1:1)];
   }else if(i===add){if(add.value.trim())return;if(k==='ArrowUp')to=rows().length?part(rows().pop(),'qty'):vendor;else if((k==='Enter'||k==='ArrowDown')&&!save.disabled)to=save;}
   else if(i===save){if(k==='ArrowUp'||k==='Escape')to=add;}
   else if(side.contains(i)){var fields=Array.from(side.querySelectorAll('input')).filter(shown);if(k==='Escape'){showSide(false);to=add;}else if(k==='Enter')to=fields[fields.indexOf(i)+1]||add;}
   else if(k==='Enter'&&i.tagName==='INPUT'||k==='Enter'&&i.tagName==='SELECT'||k==='Escape')to=add;
   if(k==='Enter'&&i!==save)e.preventDefault();
   if(to){e.preventDefault();if(!e.repeat||k!=='Enter')go(to);}
  });
  function keys(e){
   if(!form.isConnected){document.removeEventListener('keydown',keys,true);return;}
   if(e.isComposing||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey)return;
   var k=e.key,i=e.target;
   if(recentOpen()){var list=Array.from(document.querySelectorAll('#dp-recent summary')),at=list.indexOf(document.activeElement);
    if(k==='Escape'||k==='F10'){e.preventDefault();e.stopPropagation();showRecent(false);}
    else if((k==='ArrowDown'||k==='ArrowUp')&&list.length){e.preventDefault();list[Math.max(0,Math.min(list.length-1,at+(k==='ArrowDown'?1:-1)))].focus();}
    else if(/^F([2346789])$/.test(k))e.preventDefault();return;}
   var act={F2:function(){if(added)added.click();else if(below){gstChosen=true;setBill(bill()==='X'?'Y':'X');}},F3:function(){go(vendor);},F4:function(){if(f.facilityId.tagName==='SELECT')go(f.facilityId);},
    F6:function(){sideButton.click();},F7:function(){setPaid(!paysNow());},F8:function(){if(save.disabled&&!form.dataset.noLocation){tell('Add a product first.');go(add);}else save.click();},F10:function(){showRecent(true);}}[k];
   // A slash can be part of a name, bill or batch number, so there it is typed as usual.
   if(k==='/'&&((i===add&&!add.value)||!(i.matches&&i.matches('input:not(.dp-qty,.dp-cost,[type=radio],[type=checkbox],[type=date]),textarea'))))act=function(){go(add);};
   if(act){e.preventDefault();e.stopPropagation();if(!e.repeat&&!busy)act();}
  }
  document.addEventListener('keydown',keys,true);

  function check(){
   var bad=[],today=form.dataset.today;function no(i,t){bad.push(fail(i,t));}
   if(!f.vendorPartyId.value)no(vendor,vendor.value.trim()?'Pick the vendor from the list.':'Choose the vendor.');
   if(f.vendorInvoiceNumber.hasAttribute('aria-invalid'))bad.push(f.vendorInvoiceNumber);
   [[f.invoiceDate,'bill date'],[f.deliveryDate,'received date']].forEach(function(d){var v=d[0].value;if(!v)no(d[0],'Enter the '+d[1]+'.');else if(v>today)no(d[0],'This date is in the future.');else if(v<'2000-01-01')no(d[0],'Check the year.');});
   rows().forEach(function(r){var q=read(part(r,'qty')),b=part(r,'batch'),m=part(r,'manufacturing').value,x=part(r,'expiry');
    if(!(q>0))no(part(r,'qty'),'Enter a quantity above 0.');else if(q>9999999)no(part(r,'qty'),'Check the quantity. It is too large.');
    if(!part(r,'cost').value.trim())no(part(r,'cost'),'Enter the buying price. Use 0 if it was free.');else if(isNaN(read(part(r,'cost'))))no(part(r,'cost'),'Enter the price as a number.');
    else if(gst()&&r.dataset.gst==='')no(part(r,'cost'),'This product has no GST rate. Press Set GST, or open Bill details and tick Prices on this bill are without GST, then type the price without GST.');
    else if(bill()==='A'&&r.dataset.gst==='')no(part(r,'cost'),'This product has no GST rate. Press Set GST, or untick GST added on bill and type the price with GST.');
    if(r.dataset.batch&&!b.value.trim())no(b,'This product needs a batch number. It is printed on the pack.');if(m&&x.value&&x.value<m)no(x,'Expiry is before the made-on date.');});
   if(add.value.trim())no(add,'Pick this product from the list, or clear the box.');
   charges.forEach(function(i){if(isNaN(charge(i)))no(i,'Enter an amount, like 250.00.');});
   var sum=rows().reduce(function(a,r){return a+(read(part(r,'qty'))||0)*(read(part(r,'cost'))||0);},0);if(charge(f.discountAmount)>sum+1e-6)no(f.discountAmount,'Discount is more than the products total.');
   if(!f.facilityId.value)no(f.facilityId,'Choose where the stock goes.');
   return bad;
  }
  form.addEventListener('submit',async function(event){event.preventDefault();if(busy||save.disabled)return;
   var bad=check();if(bad.length){status.textContent=bad.length===1?'1 box needs fixing. It is marked in red.':bad.length+' boxes need fixing. They are marked in red.';bad[0].focus();bad[0].scrollIntoView({block:'center'});return;}
   if(window.moqui&&window.moqui.webrootVue&&window.moqui.webrootVue.moquiSessionToken)f.moquiSessionToken.value=window.moqui.webrootVue.moquiSessionToken;
   var data=new FormData(form),plain=function(i){return i.value.trim().replace(/,/g,'');};['freightAmount','otherChargesAmount','discountAmount'].forEach(function(n){data.set(n,plain(f[n])||'0');});
   data.set('linesJson',JSON.stringify(rows().map(function(r){return {productId:r.dataset.productId,quantity:plain(part(r,'qty')),unitCost:plain(part(r,'cost')),batchNumber:part(r,'batch').value,manufacturingDate:part(r,'manufacturing').value,expiryDate:part(r,'expiry').value};})));
   var count=rows().length,from=vendor.value,where=f.facilityId.tagName==='SELECT'?f.facilityId.selectedOptions[0].textContent:f.facilityId.dataset.name,controls=Array.from(form.querySelectorAll('input,select,textarea,button')),controller=new AbortController(),timeout=setTimeout(function(){controller.abort();},30000);
   busy=true;controls.forEach(function(c){c.disabled=true;});save.firstChild.textContent='Receiving…';status.textContent='';done.hidden=true;var ok=null;
   try{var response=await fetch(form.action,{method:'POST',body:data,credentials:'same-origin',signal:controller.signal,headers:{Accept:'application/json'}});
    if(response.status===401||(response.redirected&&new URL(response.url).pathname.startsWith('/Login'))){status.textContent='Please sign in, then press Receive stock again.';if(window.moqui&&window.moqui.webrootVue)window.moqui.webrootVue.reLoginCheckShow();return;}
    var result=await response.json();if(!response.ok||!result.ok)status.textContent=[].concat(result.errors||'Stock was not received. Check this entry and try again.').join(' ');else ok=result;
   }catch(error){status.textContent='We could not confirm this receipt. Keep this page and press Receive stock again. The same entry never adds stock twice.';}
   finally{clearTimeout(timeout);busy=false;controls.forEach(function(c){c.disabled=false;});save.firstChild.textContent='Receive stock';total();}
   if(ok)await finish(ok,count,from,where);
  });
  async function finish(result,count,from,where){
   f.requestId.value=result.nextRequestId;[vendor,f.vendorPartyId,f.vendorInvoiceNumber,f.notes,add].forEach(function(i){i.value='';});say.textContent='';showSide(false);gstChosen=false;charges.forEach(function(i){i.value='';});
   if(result.nextDefaultDate){form.dataset.today=result.nextDefaultDate;[f.invoiceDate,f.deliveryDate].forEach(function(i){i.max=i.value=result.nextDefaultDate;});}
   setBill('X');setPaid(false);
   lines.replaceChildren();total();
   try{var holder=make('div');holder.innerHTML=await (await get('recent')).text();var fresh=holder.querySelector('#dp-recent'),old=document.getElementById('dp-recent');if(fresh&&old){fresh.classList.toggle('is-open',old.classList.contains('is-open'));old.replaceWith(fresh);}}catch(ignored){}
   var entry=document.querySelector('#dp-recent details[data-entry="'+result.directPurchaseId+'"]');if(entry){entry.classList.add('is-new');entry.querySelector('.dp-e-id').after(make('em','dp-new','New'));}
   var text=make('div');text.append(make('strong',null,result.duplicate?'Already received':'Stock received'),make('span',null,count+(count===1?' product':' products')+' from '+from+' into '+where+'. Saved as entry '+result.directPurchaseId+'.'));
   var owing=result.paid>0?'Paid '+sign(result.paid)+' from '+result.paidFrom+'.':result.due>0?'You owe '+from+' '+sign(result.due)+'.':'';if(owing)text.append(' ',make('b',null,owing));
   (result.notes||[]).forEach(function(n){text.append(make('p',null,n));});done.classList.toggle('is-part',!!result.failed);done.replaceChildren(text);
   if(result.invoiceId){var open=make('a',null,'See the bill');open.href=form.dataset.base.replace(/DirectPurchase$/,'EditPurchaseInvoice')+'?invoiceId='+encodeURIComponent(result.invoiceId);done.appendChild(open);}
   if(entry)done.appendChild(entryLink(result.directPurchaseId,'See the entry'));done.hidden=false;
   vendor.focus();
  }

  // Ask before a half-filled entry is lost.
  function guard(e){if(!form.isConnected){document.removeEventListener('click',guard,true);window.removeEventListener('beforeunload',leaving);return;}var a=e.target.closest&&e.target.closest('a[href]');if(!a||a.target==='_blank'||(a.closest('.dp-page')&&!a.matches('.dp-back'))||e.button||e.metaKey||e.ctrlKey||e.shiftKey||/^(#|javascript:)/.test(a.getAttribute('href'))||!dirty())return;
   if(window.confirm('Leave this page? The items you entered are not saved.'))window.removeEventListener('beforeunload',leaving);else{e.preventDefault();e.stopImmediatePropagation();}}
  function leaving(e){if(form.isConnected&&dirty()){e.preventDefault();e.returnValue='';}}
  document.addEventListener('click',guard,true);window.addEventListener('beforeunload',leaving);
  total();
  // With a real keyboard, start typing at once. On a phone this would only pop up the keypad.
  // On /qapps the screen can still be hidden here, and a hidden box cannot take the cursor: try again for up to 3 seconds.
  var tries=0;function start(){if(!form.isConnected||page.contains(document.activeElement))return;vendor.focus();if(document.activeElement!==vendor&&++tries<60)setTimeout(start,50);}
  if(matchMedia('(pointer:fine)').matches)start();
 }
 var pending=false;function schedule(){if(!pending){pending=true;requestAnimationFrame(function(){pending=false;boot();});}}
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',schedule);else schedule();new MutationObserver(schedule).observe(document.documentElement,{childList:true,subtree:true});
})();
