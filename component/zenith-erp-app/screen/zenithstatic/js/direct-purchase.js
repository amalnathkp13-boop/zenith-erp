/* Native HTML form in both renderers; all inventory validation and posting remain on the server. */
(function () {
 'use strict';
 function boot() {
  var form=document.getElementById('DirectPurchaseForm');if(!form||form.dataset.ready)return;form.dataset.ready='1';
  var lines=form.querySelector('.dp-lines'),status=form.querySelector('.dp-status'),save=form.querySelector('.dp-save'),seq=0;
  function element(tag,cls,text){var e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;}
  function field(label,input){var wrapper=element('label',null,label);wrapper.appendChild(input);return wrapper;}
  function input(type,cls,placeholder){var e=element('input',cls);e.type=type;e.required=true;if(placeholder)e.placeholder=placeholder;return e;}
  function total(){
   var rows=Array.from(lines.children),amount=rows.reduce(function(sum,row){return sum+(Number(row.querySelector('.dp-qty').value)||0)*(Number(row.querySelector('.dp-cost').value)||0);},0),quantity=rows.reduce(function(sum,row){return sum+(Number(row.querySelector('.dp-qty').value)||0);},0);
   var extra=(Number(form.elements.freightAmount.value)||0)+(Number(form.elements.otherChargesAmount.value)||0),discount=Number(form.elements.discountAmount.value)||0,net=Math.max(0,amount+extra-discount);
   function money(value){return value.toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2});}
   form.querySelector('.dp-subtotal').textContent=money(amount);form.querySelector('.dp-extra').textContent=money(extra);form.querySelector('.dp-discount').textContent=money(discount);form.querySelector('.dp-total').textContent=money(net);
   form.elements.discountAmount.setCustomValidity(discount>amount?'Discount cannot be more than the products’ total.':'');
   rows.forEach(function(row){var qty=Number(row.querySelector('.dp-qty').value)||0,price=Number(row.querySelector('.dp-cost').value)||0,weight=amount>0?qty*price:qty,basis=amount>0?amount:quantity;row.querySelector('.dp-line-cost').textContent='Stock cost / unit: '+money(qty&&basis?net*weight/basis/qty:0);});
  }
  form.addEventListener('input',function(event){if(['freightAmount','otherChargesAmount','discountAmount'].includes(event.target.name))total();});
  function picker(search,list,url,vendor,selected) {
   var timer,controller,options=[];
   search.addEventListener('input',function(){search.setCustomValidity('');var match=options.find(function(o){return o.label===search.value;});selected(match||null);clearTimeout(timer);
    if(match)return;if(controller)controller.abort();if(search.value.trim().length<1){list.replaceChildren();return;}
    timer=setTimeout(async function(){controller=new AbortController();var term=search.value;try{var target=new URL(url,location.origin);target.searchParams.set('term',term);if(vendor)target.searchParams.set('roleTypeId','Vendor,Supplier');var r=await fetch(target,{credentials:'same-origin',signal:controller.signal,headers:{Accept:'application/json'}});if(!r.ok)throw new Error();var data=await r.json();if(search.value!==term)return;options=data.map(function(o){return Object.assign({},o,{label:o.label+' ['+o.value+']'});});list.replaceChildren();options.forEach(function(o){var item=element('option');item.value=o.label;list.appendChild(item);});}catch(error){if(error.name!=='AbortError'){options=[];list.replaceChildren();status.textContent='Search is unavailable. Check the connection and try again.';}}},200);
   });
   search.addEventListener('change',function(){selected(options.find(function(o){return o.label===search.value;})||null);});
  }
  picker(form.querySelector('.dp-vendor'),form.querySelector('#dp-vendors'),form.dataset.vendorsUrl,true,function(o){form.elements.vendorPartyId.value=o?o.value:'';});
  function addRow(){if(lines.children.length>=100)return;var row=element('div','dp-line'),search=input('search','dp-product','Search and select a product'),list=element('datalist');list.id='dp-products-'+(++seq);search.setAttribute('list',list.id);search.autocomplete='off';var product=field('Product',search);product.appendChild(list);row.appendChild(product);
   var qty=input('number','dp-qty');qty.min='0.000001';qty.step='0.000001';qty.value='1';row.appendChild(field('Quantity',qty));var cost=input('number','dp-cost','0.00');cost.min='0';cost.step='0.000001';var costField=field('Buying price / unit',cost);costField.appendChild(element('small','dp-line-cost','Stock cost / unit: 0.00'));row.appendChild(costField);
   var remove=element('button','dp-remove','Remove');remove.type='button';remove.setAttribute('aria-label','Remove product');remove.addEventListener('click',function(){if(lines.children.length>1){row.remove();total();}else search.focus();});row.appendChild(remove);
   var more=element('details','dp-tracking'),summary=element('summary',null,'Batch / expiry (optional)');more.appendChild(summary);var batch=input('text','dp-batch');batch.required=false;batch.maxLength=60;more.appendChild(field('Batch / lot',batch));['manufacturing','expiry'].forEach(function(name){var date=input('date','dp-'+name);date.required=false;more.appendChild(field(name==='expiry'?'Expiry date':'Manufacturing date',date));});row.appendChild(more);
   picker(search,list,form.dataset.productsUrl,false,function(o){row.dataset.productId=o?o.value:'';batch.required=!!(o&&o.batchRequired);summary.textContent=batch.required?'Batch / lot required':'Batch / expiry (optional)';if(batch.required)more.open=true;});row.addEventListener('input',total);lines.appendChild(row);return search;
  }
  form.querySelector('.dp-add').addEventListener('click',function(){var search=addRow();if(search)search.focus();});addRow();status.textContent=form.dataset.noLocation?'Set up a stock location to receive this purchase.':'';save.disabled=!!form.dataset.noLocation;
  form.addEventListener('submit',async function(event){event.preventDefault();if(save.disabled)return;
   var vendor=form.querySelector('.dp-vendor');vendor.setCustomValidity(form.elements.vendorPartyId.value?'':'Select a vendor from the search results.');Array.from(lines.children).forEach(function(row){row.querySelector('.dp-product').setCustomValidity(row.dataset.productId?'':'Select a product from the search results.');});if(!form.reportValidity())return;
   var payload=Array.from(lines.children).map(function(row){return {productId:row.dataset.productId,quantity:row.querySelector('.dp-qty').value,unitCost:row.querySelector('.dp-cost').value,batchNumber:row.querySelector('.dp-batch').value,manufacturingDate:row.querySelector('.dp-manufacturing').value,expiryDate:row.querySelector('.dp-expiry').value};});
   if(window.moqui&&window.moqui.webrootVue&&window.moqui.webrootVue.moquiSessionToken)form.elements.moquiSessionToken.value=window.moqui.webrootVue.moquiSessionToken;var data=new FormData(form);data.set('linesJson',JSON.stringify(payload));var controls=Array.from(form.querySelectorAll('input,select,textarea,button'));controls.forEach(function(control){control.disabled=true;});var controller=new AbortController(),timeout=setTimeout(function(){controller.abort();},30000);save.textContent='Receiving…';status.classList.remove('is-success');status.textContent='Receiving your stock…';
   try{var response=await fetch(form.action,{method:'POST',body:data,credentials:'same-origin',signal:controller.signal,headers:{Accept:'application/json'}});if(response.status===401||(response.redirected&&new URL(response.url).pathname.startsWith('/Login'))){status.textContent='Please sign in, then retry this entry.';if(window.moqui&&window.moqui.webrootVue)window.moqui.webrootVue.reLoginCheckShow();return;}var result=await response.json();if(!response.ok||!result.ok){var errors=result.errors||['Stock was not received. Check this entry and retry.'];status.textContent=(Array.isArray(errors)?errors:[String(errors)]).join(' ');return;}
    status.textContent=(result.duplicate?'Already received':'Stock received')+' · Entry #'+result.directPurchaseId+'.';status.classList.add('is-success');form.elements.requestId.value=result.nextRequestId;form.elements.vendorInvoiceNumber.value='';form.elements.notes.value='';['freightAmount','otherChargesAmount','discountAmount'].forEach(function(name){form.elements[name].value='0';});if(result.nextDefaultDate){form.elements.invoiceDate.value=result.nextDefaultDate;form.elements.deliveryDate.value=result.nextDefaultDate;form.elements.deliveryDate.max=result.nextDefaultDate;}lines.replaceChildren();addRow();total();form.querySelector('.dp-product').focus();
   }catch(error){status.textContent='Receipt not confirmed. Keep this entry and retry; the same entry will not add stock twice.';}
   finally{clearTimeout(timeout);controls.forEach(function(control){control.disabled=false;});save.textContent='Receive stock';}
  });
 }
 var pending=false;function schedule(){if(!pending){pending=true;requestAnimationFrame(function(){pending=false;boot();});}}
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',schedule);else schedule();new MutationObserver(schedule).observe(document.documentElement,{childList:true,subtree:true});
})();
