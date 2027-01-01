/* Purchase invoice reference UI. Business records are always read/saved through the guarded services. */
(function () {
  'use strict';
  var icons = {
    doc:'<svg viewBox="0 0 24 24"><path d="M6 2h8l4 5v15H6zM14 2v6h5M9 12h6M9 16h6"/></svg>',
    search:'<svg viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg>',
    open: '<svg viewBox="0 0 24 24"><path d="M3 12s3-6 9-6 9 6 9 6-3 6-9 6-9-6-9-6Z"/><circle cx="12" cy="12" r="3"/></svg>',
    edit: '<svg viewBox="0 0 24 24"><path d="m4 16 12-12 4 4L8 20H4v-4ZM14 6l4 4"/></svg>',
    print: '<svg viewBox="0 0 24 24"><path d="M7 8V3h10v5M7 17H4V9h16v8h-3M7 14h10v7H7v-7Z"/></svg>',
    remove: '<svg viewBox="0 0 24 24"><path d="M4 6h16M9 6V3h6v3M7 6l1 15h8l1-15M10 10v7m4-7v7"/></svg>',
    cancel: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="m9 9 6 6m0-6-6 6"/></svg>'
  };
  var esc = function (value) { return window.ZenithReportTools.escapeHtml(value); };
  var round = function (n) { return Math.round((n + Number.EPSILON) * 100) / 100; };
  function init(root) {
    if (root.dataset.initialized) return;
    root.dataset.initialized = 'true';
    root.querySelectorAll('.piw-icon,.piw-empty-icon').forEach(function(el){el.innerHTML=icons.doc;});root.querySelectorAll('.piw-search>span').forEach(function(el){el.innerHTML=icons.search;});
    var $ = function (s) { return root.querySelector(s); };
    var $$ = function (s) { return Array.from(root.querySelectorAll(s)); };
    var base = new URL(root.dataset.base,location.href).pathname.replace(/\/$/, '');
    // Quasar renders fragments through /apps internally; keep links and requests in the visible shell.
    if(location.pathname.indexOf('/qapps/')===0)base=base.replace(/^\/apps\//,'/qapps/');
    var parent = base.slice(0, base.lastIndexOf('/'));
    var state = {view:root.dataset.mode, id:root.dataset.invoice || '', meta:null, invoice:null, lines:[], dirty:false, busy:false,
      query:{mode:'register', search:'', page:0, pageSize:10, sort:'date', direction:'desc'}, count:0, suppliers:[], supplierIndex:0, products:[], listSeq:0, productSeq:0, supplierSeq:0, finder:{categoryId:'',facilityId:'',stock:''}, productIndex:0, catalog:null, details:{}};
    var initial=new URLSearchParams(location.search);
    if(state.view==='register'){state.query.search=initial.get('search') || initial.get('searchText') || initial.get('invoiceId') || '';state.query.reference=initial.get('vendorInvoiceNumber') || '';state.query.status=initial.get('statusId') || '';state.query.supplierId=initial.get('fromPartyId') || initial.get('vendorPartyId') || '';state.query.fromDate=(initial.get('invoiceDate_from') || initial.get('fromDate') || '').slice(0,10);state.query.toDate=(initial.get('invoiceDate_thru') || initial.get('thruDate') || '').slice(0,10);}
    var dialog = $('.piw-dialog'), dialogAction = null, timers = {}, messageTimer, clockTimer;
    var href = function (route, params) { var u = new URL(parent + '/' + route, location.origin); Object.keys(params || {}).forEach(function (k) { if (params[k]) u.searchParams.set(k, params[k]); }); return u.pathname + u.search; };
    var format = function (amount, currency) {
      var code=arguments.length>1 ? currency : (state.invoice ? state.invoice.currencyUomId : state.meta && state.meta.currencyUomId);
      try {if(code)return new Intl.NumberFormat('en-IN',{style:'currency',currency:code,maximumFractionDigits:2}).format(Number(amount)||0);}catch(ignored){}
      return new Intl.NumberFormat('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(amount)||0)+(code ? ' '+code:' (currency not set)');
    };
    var formatDate=function(date){try{return new Intl.DateTimeFormat('en-GB',{day:'2-digit',month:'short',year:'numeric'}).format(new Date(date+'T12:00:00'));}catch(ignored){return 'Not set';}};
    function message(text, type) { clearTimeout(messageTimer); var el=$('.piw-message'); el.textContent=text || ''; el.className='piw-message' + (type ? ' ' + type : ''); }
    function debounce(key, fn) { clearTimeout(timers[key]); timers[key]=setTimeout(fn,250); }
    async function api(query) {
      var url = new URL(base + '/workspace', location.origin);
      if ((query.invoiceId || state.id) && query.mode !== 'register') url.searchParams.set('invoiceId',query.invoiceId || state.id);
      url.searchParams.set('queryJson',JSON.stringify(query));
      var response=await fetch(url,{credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'}});
      var body; try {body=await response.json();} catch(e) {throw new Error('Your session may have expired. Reload the page to sign in.');}
      if (!response.ok || body.error || body.errors) throw new Error(body.error || body.errors || 'The invoice could not be loaded.');
      return body;
    }
    async function write(action, payload) {
      if(state.busy) return null;
      state.busy=true; root.setAttribute('aria-busy','true'); controls();
      try {
        var form=new URLSearchParams({moquiSessionToken:root.dataset.token,workspaceAction:action,payloadJson:JSON.stringify(payload)});
        var response=await fetch(base+'/updateWorkspace',{method:'POST',credentials:'same-origin',headers:{Accept:'application/json'},body:form});
        var body; try {body=await response.json();} catch(e) {throw new Error('The server response was interrupted. Reload and check the invoice before trying again.');}
        if(!response.ok || body.error || body.errors) throw new Error(body.error || body.errors || 'The invoice could not be saved.');
        return body;
      } finally {state.busy=false;root.removeAttribute('aria-busy');controls();}
    }
    function links() {
      $$('[data-link]').forEach(function (a) {
        var type=a.dataset.link;
        a.href= type==='create' ? href('CreatePurchaseInvoice') : type==='list' ? base : type==='legacy' ? href('EditPurchaseInvoice',{invoiceId:state.id,legacy:'Y'}) : href('../Contacts/EditContact',{partyId:header().vendorPartyId});
        if(type==='legacy') a.hidden=!state.id || !state.invoice;
        if(type==='contact') a.hidden=!header().vendorPartyId;
      });
    }
    function header() {
      var h={}; $$('[data-header]').forEach(function(el){h[el.dataset.header]=el.value;});
      h.notes=state.notes || ''; h.itcEligible=state.itc || (state.invoice ? state.invoice.itcEligible:'Y'); h.currencyUomId=state.invoice ? state.invoice.currencyUomId : (state.meta && state.meta.currencyUomId) || '';
      h.purchaseOrderNumber=state.invoice ? state.invoice.purchaseOrderNumber : state.order || root.dataset.order || '';h.pricesIncludeGst=gst();
      return h;
    }
    function editable() {return !!(state.meta && state.meta.canWrite && (!state.invoice || state.invoice.editable));}
    // A saved line keeps its own rate in the list, also after that rate is retired.
    function rateOptions(l) {
      var own=Number(l.taxPercentage) || 0, rates=state.meta.gstRates.map(Number);
      if(!rates.includes(own)) rates=rates.concat(own).sort(function(a,b){return a-b;});
      return rates.map(function(n){return '<option '+(own===n?'selected':'')+'>'+n+'</option>';}).join('');
    }
    // How this bill shows GST, with the Direct Purchase answers. X: no GST. N: added on top. Y: inside the price. Empty: a bill saved before the choice existed.
    function gstShown() {return $('[data-header=supplyNature]').value==='REGULAR' && (state.invoice ? state.invoice.currencyUomId : state.meta && state.meta.currencyUomId)==='INR' && (!!state.gst || editable());}
    function gst() {return gstShown() ? state.gst : '';}
    // A shop whose own bills have no GST gets one tick, as in Direct Purchase. A bill already saved as "Price includes GST" keeps the full question.
    function oneTick() {return !(state.meta && state.meta.salesWithGst) && state.gst!=='Y';}
    // One price per item is typed; the page works out the other.
    function locked(key) {return {N:'amountWithTax',Y:'amount',X:'taxPercentage'}[gst()]===key;}
    function hiddenKeys() {return {N:['amountWithTax'],Y:['amount'],X:['amountWithTax','taxPercentage']}[gst()] || [];}
    // The product keeps its buying rate without GST. A bill with GST inside the price needs the price with it.
    function suggest(l) {
      var inside=gst()==='Y';
      l.priceBasis=inside?'inclusive':'exclusive';l[inside?'amountWithTax':'amount']=inside?Number((l.suggested.exact*taxFactor(l)).toFixed(2)):l.suggested.rate;syncRate(l);
    }
    function applyGst() {
      var was=state.way, now=gst();state.way=now;
      state.lines.forEach(function(l){
        if(was===now){syncRate(l);return;}
        var price=l.priceBasis==='inclusive'?l.amountWithTax:l.amount;
        if(now==='X'){l.gstRate=l.taxPercentage;l.taxPercentage=0;}else if(was==='X')l.taxPercentage=l.gstRate || 0;
        // A price typed from the bill stays as typed. Only a price the page filled in is worked out again.
        if(l.suggested)suggest(l);else{l[now==='Y'?'amountWithTax':'amount']=price;l.priceBasis=now==='Y'?'inclusive':'exclusive';syncRate(l);}
      });
      dirty();renderLines();
    }
    function setGst(value) {if(!editable() || value===gst())return;state.gst=value;applyGst();}
    function directFlow() {return !header().purchaseOrderNumber && (!state.invoice || state.invoice.receiptFlow==='DIRECT');}
    function controls() {
      var edit=editable() && !state.busy, saved=!!state.id;
      $$('[data-header]').forEach(function(el){el.disabled=!edit || (saved && ['invoiceDate','vendorPartyId','supplyNature'].includes(el.dataset.header));});
      $$('[data-line-field]').forEach(function(el){el.disabled=!edit || locked(el.dataset.lineField);});
      var way=gst(),gstBox=$('[data-gst-box]');gstBox.hidden=!gstShown();gstBox.dataset.gstBox=$('.piw-lines').dataset.gst=way;gstBox.dataset.mode=oneTick()?'tick':'ask';$('[data-gst-title]').textContent=oneTick()?'GST':'GST bill?';$('[data-price-label]').textContent=way==='X'?'Price':'Price before GST';
      $$('[name=piw-gst]').forEach(function(el){el.checked=el.value===(way==='Y'?'N':way);el.disabled=!edit;});$('[data-gst-inside]').checked=way==='Y';$('[data-gst-inside]').disabled=!edit;$('[data-gst-added]').checked=way==='N';$('[data-gst-added]').indeterminate=way==='';$('[data-gst-added]').disabled=!edit;
      ['save','clear','custom','find','groups'].forEach(function(name){var el=$('[data-action="'+name+'"]');if(el)el.disabled=!edit;});
      ['productSearch','supplierSearch'].forEach(function(name){$('[data-field="'+name+'"]').disabled=!edit || (saved && name==='supplierSearch');});
      $$('[data-item-action]').forEach(function(el){el.disabled=state.busy || (!edit && el.dataset.itemAction==='remove');});
      var allowed=(state.invoice && state.invoice.allowed) || [];
      var direct=edit && directFlow() && (!state.invoice || ['InvoiceIncoming','InvoiceInProcess'].includes(state.invoice.statusId));
      $('[data-receipt-flow]').textContent=directFlow() ? 'Direct purchase':state.invoice && state.invoice.receiptFlow==='EXTERNAL' ? 'Invoice only':'PO / GRN purchase';
      $('[data-action="advance"]').disabled=state.busy || (direct ? !state.lines.length : !saved || state.dirty || !allowed.some(function(s){return ['InvoiceReceived','InvoiceApproved'].includes(s);}));
      $('[data-action="advance"]').innerHTML=direct ? '✓ Create invoice & receive <kbd>F10</kbd>' : allowed.includes('InvoiceApproved') ? '✓ Approve invoice <kbd>F10</kbd>' : '✓ Submit for approval <kbd>F10</kbd>';
      $('[data-action="cancel"]').disabled=!allowed.includes('InvoiceCancelled') || state.dirty || state.busy;
      $('[data-action="print"]').disabled=!saved || state.dirty || state.busy;
      $$('[data-action=share]').forEach(function(el){el.disabled=!saved || state.dirty || state.busy;});
      var itc=$('[data-action=itc]'), eligible=header().supplyNature!=='COMPOSITION' && !(state.meta && state.meta.buyerComposition);
      itc.disabled=!edit || !eligible;itc.setAttribute('aria-checked',String(eligible && header().itcEligible==='Y'));$('[data-itc-label]').textContent=eligible && header().itcEligible==='Y'?'On':'Off';
      var inv=state.invoice, canPromise=inv && state.meta.canWrite && ['InvoiceReceived','InvoiceApproved','InvoiceFinalized','InvoiceSent','InvoiceAcked','InvoiceWriteOff'].includes(inv.statusId) && Number(inv.totals.balance)-Number(inv.totals.promised)>0;
      $('[data-action="promise"]').disabled=!canPromise || state.dirty || state.busy;
      if($('.piw-register [data-link="create"]')) $('.piw-register [data-link="create"]').hidden=!(state.meta && state.meta.canWrite);
      $('[data-dialog-submit]').disabled=state.busy;
    }
    function dirty() {state.dirty=true; $('[data-editor-status]').textContent='Unsaved changes';$('[data-editor-status]').className='piw-badge amber'; totals();controls();}
    function taxFactor(l) {var cess=l.cessGstRate==null || Number(l.taxPercentage)===Number(l.cessGstRate) ? Number(l.cessRate || 0):0;return header().supplyNature==='REGULAR' ? 1+(Number(l.taxPercentage)+cess)/100 : 1;}
    function syncRate(l, key) {
      if(l.cessGstRate==null)l.cessGstRate=l.taxPercentage;
      if(key==='amount' || key==='amountWithTax')l.priceBasis=key==='amountWithTax'?'inclusive':'exclusive';
      var inclusive=l.priceBasis==='inclusive', value=l[inclusive?'amountWithTax':'amount'];
      l[inclusive?'amount':'amountWithTax']=value==='' || value==null ? '' : inclusive ? Math.round(Number(value)/taxFactor(l)*1e6)/1e6 : round(Number(value)*taxFactor(l));
    }
    function lineTotal(l) {return round((Number(l.quantity)||0)*(1-(Number(l.discountPercent)||0)/100)*(gst()==='Y' ? Number(l.amountWithTax)||0 : (Number(l.amount)||0)*taxFactor(l)));}
    function estimated() {
      var sub=0,tax=0,gross=0;
      state.lines.forEach(function(l){gross+=round((Number(l.amount)||0)*(Number(l.quantity)||0));var net=round((Number(l.amount)||0)*(Number(l.quantity)||0)*(1-(Number(l.discountPercent)||0)/100));sub+=net; tax+=gst()==='Y' ? lineTotal(l)-net : round(net*(taxFactor(l)-1));});
      sub=round(sub);tax=round(tax);var total=round(sub+tax), off=header().currencyUomId==='INR' ? round(Math.round(total)-total) : 0;
      return {subtotal:sub,grossSubtotal:round(gross),discount:round(gross-sub),cgst:0,sgst:0,igst:tax,cess:0,roundOff:off,total:round(total+off),paid:state.invoice ? state.invoice.totals.paid : 0,balance:round(total+off-(state.invoice ? state.invoice.totals.paid : 0))};
    }
    function totals() {
      var provisional=state.dirty || !state.invoice, t=provisional ? estimated() : state.invoice.totals;
      $$('[data-total]').forEach(function(el){var key=el.dataset.total;el.textContent=format(key==='discount' || key==='returnCredit' ? -Number(t[key] || 0):t[key]);});
      $('[data-discount-row]').hidden=!Number(t.discount);
      $('[data-return-credit-row]').hidden=!Number(t.returnCredit);
      $('[data-subtotal-label]').textContent='Subtotal ('+state.lines.length+' items)'; $('[data-item-count]').textContent=state.lines.length;
      $('[data-cess-row]').hidden=!t.cess;
      $('[data-total="igst"]').previousElementSibling.textContent=provisional ? 'GST (estimate)' : 'IGST';
      ['cgst','sgst'].forEach(function(k){$('[data-total="'+k+'"]').parentElement.hidden=provisional;});
      $('[data-total-hint]').textContent=provisional ? 'Estimate · Save to confirm GST and totals.' : state.invoice.supplyNature==='RCM' ? 'Reverse-charge liability follows the saved GST calculation.' : 'Saved invoice totals';
    }
    function lineInfo(l) {
      var cess=header().supplyNature==='REGULAR' && Number(l.cessRate) && Number(l.taxPercentage)===Number(l.cessGstRate);
      return '<span title="Unit: '+esc(l.unit || 'Not set')+'">'+esc(l.unit || 'Unit not set')+'</span><span title="HSN/SAC: '+esc(l.hsnSacCode || 'Not set')+'">'+esc(l.hsnSacCode?'HSN '+l.hsnSacCode:'HSN optional')+'</span>'+(cess?'<span title="Additional cess rate">Cess '+esc(l.cessRate)+'%</span>':'');
    }
    function renderLines() {
      var canEdit=editable();
      $('[data-lines]').innerHTML=state.lines.map(function(l,i){
        syncRate(l);
        var total=state.dirty || !state.invoice ? lineTotal(l) : l.total;
        function input(key,label,min,max){return '<input type="number" step="any" min="'+min+'" '+(max!=null ? 'max="'+max+'"' : '')+' value="'+esc(l[key])+'" data-line-field="'+key+'" data-index="'+i+'" aria-label="'+label+' for item '+(i+1)+'" '+(!canEdit || locked(key)?'disabled':'')+'>';}
        return '<tr><td>'+(i+1)+'</td><td><button class="piw-product-title" data-item-action="details" data-index="'+i+'">'+esc(l.description)+'</button><div class="piw-line-info" data-line-info="'+i+'">'+lineInfo(l)+'</div></td><td>'+input('amount','Price before GST',0)+'</td><td>'+input('amountWithTax','Price including GST',0)+'</td><td>'+input('quantity','Quantity',0.000001)+'</td><td>'+input('discountPercent','Discount percent',0,100)+'</td><td><select data-line-field="taxPercentage" data-index="'+i+'" aria-label="GST percent for item '+(i+1)+'" '+(!canEdit || locked('taxPercentage')?'disabled':'')+'>'+rateOptions(l)+'</select></td><td class="piw-number"><strong data-line-total="'+i+'">'+esc(format(total))+'</strong></td><td><div class="piw-row-actions"><button class="piw-icon-button" data-item-action="details" data-index="'+i+'" title="Item details" aria-label="Details for item '+(i+1)+'">'+icons.edit+'</button><button class="piw-icon-button piw-danger" data-item-action="remove" data-index="'+i+'" title="Remove item" aria-label="Remove item '+(i+1)+'" '+(!canEdit?'disabled':'')+'>'+icons.remove+'</button></div></td></tr>';
      }).join('');
      $('[data-empty]').hidden=!!state.lines.length; totals();controls();
    }
    function updateLineTotals() {
      state.lines.forEach(function(l,i){var info=$('[data-line-info="'+i+'"]');if(info)info.innerHTML=lineInfo(l);var el=$('[data-line-total="'+i+'"]'); if(el) el.textContent=format(lineTotal(l));});
    }
    function closeSuppliers(){state.supplierSeq++;clearTimeout(timers.suppliers);var box=$('#piw-supplier-options');box.hidden=true;$('[data-field=supplierSearch]').setAttribute('aria-expanded','false');$('[data-field=supplierSearch]').removeAttribute('aria-activedescendant');}
    function supplierHighlight(){
      $$('#piw-supplier-options [data-supplier]').forEach(function(el,i){el.setAttribute('aria-selected',String(i===state.supplierIndex));});
      var active=$('#piw-supplier-choice-'+state.supplierIndex);if(active){active.scrollIntoView({block:'nearest'});$('[data-field=supplierSearch]').setAttribute('aria-activedescendant',active.id);}
    }
    async function suppliers(search) {
      if(!editable() || state.invoice)return;var seq=++state.supplierSeq,data=await api({mode:'suppliers',search:search || ''});if(seq!==state.supplierSeq)return;
      state.suppliers=data.options;state.supplierIndex=0;
      $('#piw-supplier-options').innerHTML=data.options.map(function(p,i){return '<button type="button" role="option" id="piw-supplier-choice-'+i+'" data-supplier="'+i+'" aria-selected="false">'+esc(p.name)+'</button>';}).join('') || '<p>No matching suppliers.</p>';
      $('#piw-supplier-options').hidden=false;$('[data-field=supplierSearch]').setAttribute('aria-expanded','true');supplierHighlight();
    }
    function fillSupplier(info){
      $('[data-field=supplierName]').value=info.name || '';
      $$('[data-supplier-detail]').forEach(function(el){el.value=info[el.dataset.supplierDetail] || '';});
    }
    async function supplierChanged() {
      var id=$('[data-header=vendorPartyId]').value;
      if(!id){fillSupplier({});$('[data-header=supplierGstin]').value='';links();dirty();return;}
      var data=await api({mode:'supplier',supplierId:id});if($('[data-header=vendorPartyId]').value!==id)return;
      fillSupplier(data.supplier);$('[data-field=supplierSearch]').value=data.supplier.name || '';
      $('[data-header=supplierGstin]').value=data.supplier.gstin || '';links();dirty();
    }
    async function chooseSupplier(i){var chosen=state.suppliers[i];if(!chosen)return;state.supplierSeq++;closeSuppliers();$('[data-header=vendorPartyId]').value=chosen.id;await supplierChanged();}
    async function loadInvoice() {
      var data=await api({mode:'invoice'});state.details={};state.meta=data;state.invoice=data.invoice;state.lines=data.invoice ? data.invoice.lines : [];state.notes=data.invoice ? data.invoice.notes : '';state.itc=data.invoice ? data.invoice.itcEligible:'Y';state.gst=data.invoice ? data.invoice.pricesIncludeGst:data.salesWithGst?'N':'X';state.dirty=false;
      var inv=data.invoice, values=inv ? {invoiceDate:inv.invoiceDate,dueDate:inv.dueDate,vendorInvoiceNumber:inv.vendorInvoiceNumber,supplyNature:inv.supplyNature,vendorPartyId:inv.supplierId,supplierGstin:inv.supplierGstin} : {invoiceDate:data.today,dueDate:'',vendorInvoiceNumber:'',supplyNature:'REGULAR',vendorPartyId:root.dataset.supplier || '',supplierGstin:''};
      fillSupplier(data.supplier || {});$('[data-field=supplierSearch]').value=inv ? inv.supplierName : '';closeSuppliers();
      Object.keys(values).forEach(function(k){$('[data-header="'+k+'"]').value=values[k];});
      if(!inv && values.vendorPartyId){await supplierChanged();state.dirty=false;}
      state.way=gst();
      if(state.way==='Y')state.lines.forEach(function(l){syncRate(l);l.amountWithTax=Math.round(Number(l.amount)*taxFactor(l)*1e4)/1e4;l.priceBasis='inclusive';});
      $('[data-editor-title]').textContent=inv ? 'Purchase Invoice · '+inv.vendorInvoiceNumber : 'New Purchase Invoice';
      $('[data-editor-status]').textContent=inv ? inv.status : 'Unsaved draft';$('[data-editor-status]').className='piw-badge '+(inv?badge(inv.statusId):'');$('[data-organization]').textContent=data.organizationName;
      $$('[data-currency]').forEach(function(el){el.textContent=(inv ? inv.currencyUomId:data.currencyUomId)==='INR'?'₹':inv ? inv.currencyUomId:data.currencyUomId;});
      var notice=$('[data-readonly]'); notice.hidden=!(inv && inv.editReason) && data.canWrite;
      notice.textContent=inv && inv.editReason ? inv.editReason : 'You have view-only access to Purchase.';
      links();renderLines();updateClock();if(!clockTimer)clockTimer=setInterval(function(){if(!root.isConnected){clearInterval(clockTimer);return;}updateClock();},1000);
      if(inv && inv.statusId==='InvoiceCancelled'){notice.hidden=false;notice.classList.add('cancelled');notice.textContent='Cancelled invoice · '+(inv.notes.split('Cancellation reason:')[1] || 'Read-only').trim();}else notice.classList.remove('cancelled');
      message('');
    }
    function badge(id){return ['InvoiceCancelled'].includes(id)?'red':['InvoiceApproved','InvoicePmtSent','InvoiceFinalized'].includes(id)?'green':['InvoiceReceived'].includes(id)?'amber':'';}
    async function loadList() {
      var seq=++state.listSeq; root.setAttribute('aria-busy','true');
      try {
        var data=await api(state.query); if(seq!==state.listSeq)return;
        state.meta=data;state.count=data.count;state.query.page=data.page;
        $('[data-register-rows]').innerHTML=data.rows.map(function(r){var closed=!['InvoiceIncoming','InvoiceInProcess','InvoiceReceived'].includes(r.statusId);
          return '<tr><td><a class="piw-invoice-link" href="'+esc(href('EditPurchaseInvoice',{invoiceId:r.id}))+'">'+esc(r.number)+'</a><small>Purchase · '+(r.rcm==='Y'?'Reverse charge':'Supplier invoice')+'</small></td><td>'+esc(formatDate(r.date))+'</td><td>'+esc(r.supplier)+'</td><td class="piw-muted">'+esc(r.gstin || 'Not set')+'</td><td class="piw-number"><strong>'+esc(format(r.total,r.currency))+'</strong></td><td><span class="piw-badge '+badge(r.statusId)+'">'+esc(r.status)+'</span></td><td><div class="piw-row-actions"><a class="piw-icon-button" href="'+esc(href('EditPurchaseInvoice',{invoiceId:r.id}))+'" title="'+(closed?'View':'Open')+' invoice" aria-label="'+(closed?'View':'Open')+' invoice '+esc(r.number)+'">'+icons[closed?'open':'edit']+'</a><button class="piw-icon-button" data-row-print="'+esc(r.id)+'" aria-label="Print invoice '+esc(r.number)+'" title="Print invoice">'+icons.print+'</button><button class="piw-icon-button piw-danger" data-row-cancel="'+esc(r.id)+'" '+(closed || !data.canWrite?'disabled':'')+' aria-label="Cancel invoice '+esc(r.number)+'" title="Cancel invoice">'+icons.cancel+'</button></div></td></tr>';}).join('') || '<tr><td colspan="7"><div class="piw-empty"><strong>No purchase invoices found</strong><p>Try a different search or create an invoice.</p></div></td></tr>';
        var first=data.count ? data.page*data.pageSize+1:0,last=Math.min((data.page+1)*data.pageSize,data.count);
        $('[data-count]').textContent='Showing '+first+'–'+last+' of '+data.count+' invoices';$('[data-page]').textContent=(data.page+1)+' / '+Math.max(1,Math.ceil(data.count/data.pageSize));
        $('[data-action="previous"]').disabled=data.page===0;$('[data-action="next"]').disabled=last>=data.count;
        var filters=['reference','supplierId','status','fromDate','toDate','supplyNature','itc'].filter(function(k){return !!state.query[k];}).length; $('[data-filter-count]').textContent=filters ? '('+filters+')':'';
        controls();message('');
      } finally {if(seq===state.listSeq) root.removeAttribute('aria-busy');}
    }
    function showDialog(title, html, submitText, fn) {
      if(dialog.open)dialog.close();dialog.dataset.kind='';dialog.classList.remove('piw-preview-dialog');
      $('#piw-dialog-title').textContent=title;$('.piw-dialog-body').innerHTML=html;
      var submit=$('[data-dialog-submit]');submit.hidden=!fn;submit.textContent=submitText || 'Apply';dialogAction=fn || null;dialog.showModal();
    }
    function field(label,name,value,type,attrs) {return '<label>'+label+'<input data-modal="'+name+'" type="'+(type || 'text')+'" value="'+esc(value)+'" '+(attrs || '')+'></label>';}
    function modalVal(name) {return $('.piw-dialog [data-modal="'+name+'"]').value;}
    function dialogError(e) {var box=$('.piw-dialog-body .piw-error');if(!box){box=document.createElement('p');box.className='piw-error';box.setAttribute('role','alert');$('.piw-dialog-body').prepend(box);}box.textContent=e.message || String(e);}
    function updateClock(){var el=$('[data-clock]');if(!el || !state.meta)return;el.dateTime=new Date().toISOString();el.textContent=new Intl.DateTimeFormat('en-GB',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:true,timeZone:state.meta.timeZone || undefined}).format(new Date());}
    function hideFinder(){state.productSeq++;$('.piw-product-results').hidden=true;}
    async function catalog(){
      if(state.catalog)return state.catalog;
      state.catalog=await api({mode:'catalog'});
      $('[data-groups]').innerHTML=[{id:'',name:'All products'}].concat(state.catalog.groups).map(function(g){return '<button type="button" data-category="'+esc(g.id)+'" class="'+(g.id===state.finder.categoryId?'active':'')+'">'+esc(g.name)+'</button>';}).join('');
      $('[data-finder=facilityId]').innerHTML='<option value="">All warehouses</option>'+state.catalog.facilities.map(function(f){return '<option value="'+esc(f.id)+'">'+esc(f.name)+'</option>';}).join('');
      return state.catalog;
    }
    function stockCaption(p){return p.service ? 'Service · No stock' : Number(p.available)<=0 ? 'Out of stock' : (Number(p.available)<=Number(p.reorderPoint)?'Low stock · ':'Available ')+Number(p.available)+' '+p.unit;}
    function highlightProduct(){Array.from($('[data-product-list]').querySelectorAll('[data-product]')).forEach(function(el,i){el.classList.toggle('selected',i===state.productIndex);el.setAttribute('aria-selected',String(i===state.productIndex));});var selected=$('[data-product-list] [data-product="'+state.productIndex+'"]');if(selected)selected.scrollIntoView({block:'nearest'});}
    async function products() {
      if(!editable())return;var seq=++state.productSeq, search=$('[data-field="productSearch"]').value;
      await catalog();var data=await api(Object.assign({mode:'products',search:search},state.finder));if(seq!==state.productSeq)return;
      state.products=data.options;state.productIndex=0;var results=$('.piw-product-results');results.hidden=false;
      $('[data-product-list]').innerHTML=data.options.map(function(p,i){return '<button type="button" role="option" data-product="'+i+'"><span class="piw-product-name"><strong>'+esc(p.name)+'</strong><small>'+esc([p.code,p.group].filter(Boolean).join(' · '))+'</small></span><span class="piw-stock '+(p.service || Number(p.available)>Number(p.reorderPoint)?'available':Number(p.available)>0?'low':'out')+'">'+esc(stockCaption(p))+'</span><span class="piw-buying-rate"><strong>'+esc(p.amount==null?'Enter rate':format(p.amount))+'</strong><small>/ '+esc(p.unit || 'Unit')+' · GST '+esc(p.taxPercentage)+'%</small></span><span class="piw-add" aria-hidden="true">+</span></button>';}).join('') || '<p class="piw-no-products">No matching products. Change the search or filters, or add a custom item.</p>';
      $('[data-product-count]').textContent=(data.moreProducts?'First 30 matching products':data.options.length+' products')+' · Purchase rates';
      $('[data-groups]').querySelectorAll('[data-category]').forEach(function(el){el.classList.toggle('active',el.dataset.category===state.finder.categoryId);});highlightProduct();
    }
    async function addProduct(i) {
      var p=state.products[i];if(!p || !editable())return;
      var data=await api({mode:'product',productId:p.id}), product=data.options[0];if(!product)return;state.details[p.id]=product;
      var index=state.lines.findIndex(function(l){return l.productId===p.id;});
      if(index>=0)state.lines[index].quantity=Number(state.lines[index].quantity)+1;
      else {var added={productId:p.id,description:p.name,hsnSacCode:p.hsnSacCode,quantity:1,amount:product.amount==null ? '':product.amount,discountPercent:0,taxPercentage:p.taxPercentage || 0,cessRate:p.cessRate || 0,unit:p.unit,stockProduct:product.stockProduct,batchTracking:product.batchTracking,serialTracking:product.serialTracking,cessGstRate:p.taxPercentage || 0};if(gst()==='X'){added.gstRate=added.taxPercentage;added.taxPercentage=0;}if(product.amount!=null){added.suggested={rate:product.amount,exact:Number(product.buyingRate)};suggest(added);}state.lines.push(added);index=state.lines.length-1;}
      hideFinder();$('[data-field="productSearch"]').value='';dirty();renderLines();
      $('[data-line-field="'+(state.lines[index].amount===''?(gst()==='Y'?'amountWithTax':'amount'):'quantity')+'"][data-index="'+index+'"]').focus();
    }
    function modalRates(key){var l={amount:modalVal('amount'),amountWithTax:modalVal('amountWithTax'),priceBasis:dialog.dataset.priceBasis,taxPercentage:modalVal('taxPercentage'),cessRate:Number($('[data-item-estimate]').dataset.cess || 0),cessGstRate:Number(dialog.dataset.cessGstRate)};syncRate(l,key);dialog.dataset.priceBasis=l.priceBasis || 'exclusive';dialog.querySelector('[data-modal="'+(l.priceBasis==='inclusive'?'amount':'amountWithTax')+'"]').value=l.priceBasis==='inclusive'?l.amount:l.amountWithTax;}
    function itemEstimate(){var el=$('[data-item-estimate]');if(!el)return;var n=function(k){return Number(modalVal(k));};var total=lineTotal({amount:n('amount'),amountWithTax:n('amountWithTax'),quantity:n('quantity'),discountPercent:n('discountPercent'),taxPercentage:n('taxPercentage'),cessRate:Number(el.dataset.cess || 0),cessGstRate:Number(dialog.dataset.cessGstRate)});el.textContent=Number.isFinite(total)?format(round(total)):'Check item';}
    async function itemDialog(i, custom) {
      var l=custom ? {description:'',hsnSacCode:'',amount:'',quantity:1,discountPercent:0,taxPercentage:0}:state.lines[i];if(!l)return;
      syncRate(l);var edit=editable(), p=null;
      if(l.productId){p=state.details[l.productId];if(!p){var info=await api({mode:'product',productId:l.productId});p=info.options[0];if(p)state.details[l.productId]=p;}}
      var form='<div class="piw-form-grid">'+field('Item / description *','description',l.description,'text','maxlength="255" required')+field('Purchase unit','unit',l.unit || 'Unit','text','readonly')+field('Quantity *','quantity',l.quantity,'number','min="0.000001" step="any" required')+field('Purchase rate · before GST *','amount',l.amount,'number','min="0" step="any" required')+field('Purchase rate · including GST *','amountWithTax',l.amountWithTax,'number','min="0" step="any" required')+field('Discount %','discountPercent',l.discountPercent,'number','min="0" max="100" step="any"')+'<label>GST %<select data-modal="taxPercentage">'+rateOptions(l)+'</select></label>'+field('HSN / SAC (optional)','hsnSacCode',l.hsnSacCode,'text','maxlength="60" placeholder="Optional"')+'</div><p class="piw-rate-note">'+(p && p.amount!=null?'Configured buying rate: '+esc(format(p.amount)):'Enter the actual supplier rate.')+'</p><div class="piw-item-estimate"><span>Estimated item total</span><strong data-item-estimate data-cess="'+esc(l.cessRate || 0)+'"></strong></div>';
      var facts=p ? [['Item code',p.code],['Barcode / identification',(p.barcodes || []).join(', ') || 'Not set'],['Product group',p.group || 'Not set'],['Type',p.service?'Service':'Stock product'],['Base unit',p.unit || 'Not set'],['HSN / SAC',p.hsnSacCode || 'Not set'],['GST',p.taxPercentage+'%'],['Reorder point',p.reorderPoint+' '+p.unit],['Configured buying rate',p.amount==null?'Not configured':format(p.amount)]] : [['Type','Custom purchase item']];
      var product='<dl class="piw-product-facts">'+facts.map(function(f){return '<div><dt>'+esc(f[0])+'</dt><dd>'+esc(f[1])+'</dd></div>';}).join('')+'</dl>'+(p && p.description?'<p>'+esc(p.description)+'</p>':'');
      var stock=p ? '<div class="piw-table-scroll"><table><thead><tr><th>Warehouse</th><th>On hand</th><th>Available</th></tr></thead><tbody>'+((p.stock || []).map(function(x){return '<tr><td>'+esc(x.warehouse)+'</td><td>'+esc(x.onHand)+' '+esc(p.unit)+'</td><td>'+esc(x.available)+' '+esc(p.unit)+'</td></tr>';}).join('') || '<tr><td colspan="3">No recorded stock.</td></tr>')+'</tbody></table></div><p class="piw-tracking"><span>Batch tracking: '+(p.batchTracking?'On':'Off')+'</span><span>Serial tracking: '+(p.serialTracking?'On':'Off')+'</span></p><h3>Batch availability</h3>'+((p.batches || []).map(function(x){return '<p>'+esc(x.number)+' · '+esc(x.available)+' '+esc(p.unit)+(x.expiry?' · Expires '+esc(x.expiry):'')+'</p>';}).join('') || '<p>No recorded batches.</p>')+'<h3>Serial numbers in stock</h3><div class="piw-serials">'+((p.serials || []).map(function(x){return '<span>'+esc(x)+'</span>';}).join('') || '<p>No recorded serial numbers.</p>')+'</div><small>Showing up to 30 batches and serial numbers.</small>' : '<p>Custom items have no inventory record.</p>';
      stock+='<p class="piw-stock-note">Direct invoices receive stock on Create invoice &amp; receive. PO-linked deliveries use Goods Receipt (GRN).</p>';
      showDialog(custom?'Custom purchase item':l.description,'<div class="piw-item-tabs" role="tablist" aria-label="Item details"><button type="button" role="tab" aria-selected="true" data-item-tab="invoice">Purchase invoice</button><button type="button" role="tab" aria-selected="false" data-item-tab="product">Product</button><button type="button" role="tab" aria-selected="false" data-item-tab="stock">Stock &amp; tracking</button></div><section data-item-panel="invoice">'+form+'</section><section data-item-panel="product" hidden>'+product+'</section><section data-item-panel="stock" hidden>'+stock+'</section>',custom?'Add item':'Apply item',edit ? async function(){
        var updated=Object.assign({},l); ['description','hsnSacCode','amount','amountWithTax','quantity','discountPercent','taxPercentage'].forEach(function(k){updated[k]=modalVal(k);});if(!l.suggested || Number(updated.amount)!==Number(l.amount))delete updated.suggested;
        if(!updated.description.trim() || updated.amount==='' || !['amount','quantity','discountPercent','taxPercentage'].every(function(k){return Number.isFinite(Number(updated[k]));}) || Number(updated.amount)<0 || Number(updated.quantity)<=0 || Number(updated.discountPercent)<0 || Number(updated.discountPercent)>100)throw new Error('Check the description, rate, quantity and discount.');
        updated.priceBasis=dialog.dataset.priceBasis;syncRate(updated);if(custom)state.lines.push(updated);else state.lines[i]=updated;dirty();renderLines();dialog.close();
      }:null);
      dialog.dataset.kind='item';dialog.dataset.cessGstRate=l.cessGstRate;dialog.dataset.priceBasis=gst()==='Y'?'inclusive':l.priceBasis || 'exclusive';itemEstimate();
      Array.from(dialog.querySelectorAll('input,select')).forEach(function(el){if(!edit || locked(el.dataset.modal))el.disabled=true;if(hiddenKeys().includes(el.dataset.modal))el.closest('label').hidden=true;});
    }
    function detailsDialog(notesOnly) {
      var h=header(), inv=state.invoice, disabled=editable()?'':'disabled', note=state.notes || '', payment='', freight='';
      note=note.replace(/^Payment terms: ([^\n]*)\n?/m,function(_,v){payment=v;return '';}).replace(/^Freight \/ trade terms: ([^\n]*)\n?/m,function(_,v){freight=v;return '';}).trim();
      var body=notesOnly ? field('Payment terms','payment',payment,'text','maxlength="500" '+disabled)+'<label>Status<input value="'+esc(inv?inv.status:'Draft')+'" readonly></label>'+field('Freight / trade terms','freight',freight,'text','maxlength="500" '+disabled)+'<label class="wide">Invoice note<textarea data-modal="notes" maxlength="3000" '+disabled+'>'+esc(note)+'</textarea></label>' : field('Supplier invoice number','ref',h.vendorInvoiceNumber,'text','readonly')+field('Purchase order reference','po',h.purchaseOrderNumber,'text',(inv?'readonly':'maxlength="60"'))+'<label>Claim input tax credit?<select data-modal="itc" '+disabled+'><option value="Y" '+(h.itcEligible==='Y'?'selected':'')+'>Yes — eligible</option><option value="N" '+(h.itcEligible!=='Y'?'selected':'')+'>No — ineligible</option></select></label><label>Currency<input value="'+esc(h.currencyUomId)+'" readonly></label>';
      showDialog(notesOnly?'Terms & notes':'Invoice details','<div class="piw-form-grid">'+body+'</div>','Apply details',editable()?async function(){
        if(notesOnly){state.notes=[modalVal('payment').trim()?'Payment terms: '+modalVal('payment').trim():'',modalVal('freight').trim()?'Freight / trade terms: '+modalVal('freight').trim():'',modalVal('notes').trim()].filter(Boolean).join('\n');}else{state.itc=modalVal('itc');state.order=modalVal('po');}dirty();dialog.close();
      }:null);
    }
    async function filterDialog() {
      var q=state.query, data=await api({mode:'suppliers'});
      showDialog('Filter purchase invoices','<div class="piw-form-grid">'+field('Supplier invoice number','reference',q.reference,'text','maxlength="60"')+'<label>Supplier<select data-modal="supplierId"><option value="">All suppliers</option>'+data.options.map(function(p){return '<option value="'+esc(p.id)+'" '+(q.supplierId===p.id?'selected':'')+'>'+esc(p.name)+'</option>';}).join('')+'</select></label><label>Status<select data-modal="status"><option value="">All statuses</option>'+state.meta.statuses.map(function(s){return '<option value="'+esc(s.id)+'" '+(q.status===s.id?'selected':'')+'>'+esc(s.name)+'</option>';}).join('')+'</select></label><label>Document<select data-modal="supplyNature"><option value="">All documents</option>'+[['REGULAR','Tax Invoice'],['COMPOSITION','Bill of Supply'],['RCM','Reverse charge']].map(function(t){return '<option value="'+t[0]+'" '+(q.supplyNature===t[0]?'selected':'')+'>'+t[1]+'</option>';}).join('')+'</select></label>'+field('From date','fromDate',q.fromDate,'date')+field('To date','toDate',q.toDate,'date')+'<label>Input tax credit<select data-modal="itc"><option value="">All</option><option value="Y" '+(q.itc==='Y'?'selected':'')+'>Eligible</option><option value="N" '+(q.itc==='N'?'selected':'')+'>Ineligible</option></select></label></div><button type="button" data-action="clear-filters" class="piw-clear-filters">Clear parameters</button>','Apply filters',async function(){
        var from=modalVal('fromDate'),to=modalVal('toDate');if(from && to && from>to)throw new Error('The end date must be on or after the start date.');
        ['reference','supplierId','supplyNature','fromDate','toDate','status','itc'].forEach(function(k){state.query[k]=modalVal(k);});state.query.page=0;await loadList();dialog.close();
      });
    }
    function savedDialog() {
      var key='purchase-invoice-finds:'+state.meta.organizationPartyId+':'+state.meta.userId, finds=[];
      try{finds=JSON.parse(localStorage.getItem(key)||'[]');if(!Array.isArray(finds))finds=[];}catch(e){finds=[];}
      function store(){try{localStorage.setItem(key,JSON.stringify(finds));}catch(e){throw new Error('This browser cannot save finds. Check its storage settings.');}}
      showDialog('Saved Finds','<p>Save the current search and filters for this browser.</p><div data-finds></div>'+field('Find name','findName','','text','maxlength="50"'),'Save current find',async function(){var name=modalVal('findName').trim();if(!name)throw new Error('Enter a name for this find.');if(finds.length>=20)throw new Error('Remove an old find before adding another.');finds.push({name:name,query:Object.assign({},state.query,{page:0})});store();dialog.close();message('Find saved.','success');});
      function rows(){var el=$('[data-finds]');el.innerHTML=finds.map(function(f,i){return '<div class="piw-saved-row"><button type="button" data-load-find="'+i+'">'+esc(f.name)+'</button><button type="button" data-delete-find="'+i+'" aria-label="Delete '+esc(f.name)+'">×</button></div>';}).join('') || '<p>No saved finds yet.</p>';}
      rows();$('[data-finds]').onclick=async function(e){var load=e.target.closest('[data-load-find]'),remove=e.target.closest('[data-delete-find]');try{if(load){state.query=Object.assign({mode:'register',page:0,pageSize:10},finds[Number(load.dataset.loadFind)].query);$('[data-field="search"]').value=state.query.search || '';$('[data-field="pageSize"]').value=state.query.pageSize;await loadList();dialog.close();}if(remove){finds.splice(Number(remove.dataset.deleteFind),1);store();rows();}}catch(error){dialogError(error);}};
    }
    async function csv() {var data=await api(Object.assign({},state.query,{export:true}));window.ZenithReportTools.downloadCsv('purchase-invoices.csv',[['Invoice No.','Date','Supplier','GSTIN','Currency','Total','Status','ITC']].concat(data.rows.map(function(r){return [r.number,r.date,r.supplier,r.gstin,r.currency,r.total,r.status,r.itc];})));}
    function itemCsv(){window.ZenithReportTools.downloadCsv('purchase-invoice-items.csv',[['Product','HSN/SAC','Rate','Quantity','Discount %','GST %']].concat(state.lines.map(function(l){return [l.description,l.hsnSacCode,l.amount,l.quantity,l.discountPercent,l.taxPercentage];})));}
    async function save(receipt) {
      if(!editable() || state.busy)return;
      var h=header();h.itcEligible=h.supplyNature==='COMPOSITION' || state.meta.buyerComposition ? 'N':(state.itc || (state.invoice ? state.invoice.itcEligible:'Y'));
      if(!h.vendorPartyId || !h.vendorInvoiceNumber.trim() || !h.invoiceDate)throw new Error('Select a supplier and enter the supplier invoice number and date.');
      if(!state.meta.currencyUomId && !state.invoice)throw new Error('Configure the buying organization’s currency first.');
      if(state.lines.some(function(l){return !String(l.description||'').trim() || l.amount==='' || l.amount==null || !Number.isFinite(Number(l.amount)) || Number(l.amount)<0 || !Number.isFinite(Number(l.quantity)) || Number(l.quantity)<=0;}))throw new Error('Check all item rates and quantities before saving.');
      var wasNew=!state.id, result=await write(receipt?'create':'save',Object.assign({invoiceId:state.id,version:state.invoice && state.invoice.version,header:h,lines:state.lines},receipt || {}));if(!result)return;
      state.dirty=false;
      if(wasNew){location.assign(href('EditPurchaseInvoice',{invoiceId:result.invoiceId}));return;}
      await loadInvoice();if(receipt)dialog.close();message(receipt?'Purchase invoice created. Stock and purchase prices updated.':'Purchase invoice saved.','success');
    }
    function receiptDialog() {
      if(!editable() || !state.lines.length)return;
      var physical=state.lines.filter(function(l){return l.stockProduct;});
      if(physical.length && !state.meta.canReceive)throw new Error('Receiving goods requires Inventory write access.');
      if(state.lines.some(function(l){return l.productId;}) && !state.meta.canUpdatePurchasePrices)throw new Error('Receiving products and updating purchase prices requires Inventory and Pricing write access.');
      var body='<p>Receive the delivered quantities and update purchase prices from this invoice. The invoice becomes read-only after receipt.</p>';
      if(physical.length)body+='<label>Receiving warehouse *<select data-modal="facilityId" required><option value="">Choose a warehouse</option>'+state.meta.receivingFacilities.map(function(f){return '<option value="'+esc(f.id)+'">'+esc(f.name)+'</option>';}).join('')+'</select></label>';
      state.lines.forEach(function(l,i){if(!l.stockProduct)return;body+='<section class="piw-receipt-line" data-receipt="'+i+'"><h3>'+esc(l.description)+' <small>'+esc(l.quantity)+' '+esc(l.unit)+'</small></h3><div class="piw-form-grid">'+(l.batchTracking?field('Batch / lot number *','batch-'+i,'','text','maxlength="60" required'):'')+(l.serialTracking?'<label class="wide">Serial numbers *<textarea data-modal="serial-'+i+'" placeholder="One serial number per received unit" required></textarea></label>':'')+field('Manufacturing date (optional)','mfg-'+i,'','date')+field('Expiry date (optional)','expiry-'+i,'','date')+'</div></section>';});
      if(!physical.length)body+='<p>Service and custom lines have no stock record.</p>';
      showDialog('Create purchase invoice & receive',body,'Create invoice & receive',async function(){
        var details={}, facility=physical.length?modalVal('facilityId'):'';
        if(physical.length && !facility)throw new Error('Choose a receiving warehouse.');
        state.lines.forEach(function(l,i){if(l.stockProduct)details[i]={batchNumber:l.batchTracking?modalVal('batch-'+i):'',serialNumbers:l.serialTracking?modalVal('serial-'+i):'',manufacturingDate:modalVal('mfg-'+i),expiryDate:modalVal('expiry-'+i)};});
        await save({facilityId:facility,receiptDetails:details});
      });
    }
    async function workflow(action, rowId) {
      var inv=state.invoice;
      if(rowId){var data=await api({mode:'invoice',invoiceId:rowId});inv=data.invoice;}
      if(!inv)return;
      var target=action==='cancel'?'InvoiceCancelled':inv.allowed.includes('InvoiceApproved')?'InvoiceApproved':'InvoiceReceived';
      if(!inv.allowed.includes(target))throw new Error('This action is not available for the current invoice.');
      var title=action==='cancel'?'Cancel purchase invoice':target==='InvoiceApproved'?'Approve purchase invoice':'Submit for approval';
      showDialog(title,'<p>'+esc(action==='cancel'?'The invoice and its amounts will be retained. This action cancels the draft; it does not refund or reverse a payment.':target==='InvoiceApproved'?'Approving this invoice posts it to the accounting workflow and closes it for editing.':'Mark the completed supplier invoice as received, ready for approval.')+'</p>'+(action==='cancel'?'<label>Cancellation reason *<textarea data-modal="reason" maxlength="1000" required></textarea></label>':''),title,async function(){
        var reason=action==='cancel'?modalVal('reason').trim():'';if(action==='cancel'&&!reason)throw new Error('Enter a cancellation reason.');
        var result=await write(action==='cancel'?'cancel':target==='InvoiceApproved'?'approve':'receive',{invoiceId:inv.invoiceId,version:inv.version,reason:reason});if(!result)return;
        dialog.close();if(state.view==='register')await loadList();else await loadInvoice();message(title+' completed.','success');
      });
    }
    function paymentsDialog(promise) {
      var inv=state.invoice;
      if(!inv){message('Save the invoice before viewing payment promises.');return;}
      var remaining=round(Number(inv.totals.balance)-Number(inv.totals.promised)), may=promise && !$('[data-action="promise"]').disabled;
      var rows=inv.payments.map(function(p){return '<tr><td>'+esc(p.id)+'</td><td>'+esc(p.date)+'</td><td>'+esc(p.status.replace(/^Pmnt/,''))+'</td><td class="piw-number">'+esc(format(p.amount))+'</td></tr>';}).join('');
      showDialog(may?'Record payment promise':'Payment promises','<p>A promise reserves an amount for payment. It does not transfer money or mark this invoice paid.</p><p>Applied: <strong>'+esc(format(inv.totals.paid))+'</strong> · Pending promises: <strong>'+esc(format(inv.totals.promised))+'</strong></p>'+(may?'<div class="piw-form-grid">'+field('Amount','amount',remaining,'number','min="0.01" max="'+remaining+'" step="0.01"')+'<label>Payment method<select data-modal="method">'+state.meta.paymentMethods.map(function(m){return '<option value="'+esc(m.id)+'">'+esc(m.name)+'</option>';}).join('')+'</select></label></div>':'')+'<div class="piw-table-scroll"><table><thead><tr><th>Payment</th><th>Date</th><th>Status</th><th>Amount</th></tr></thead><tbody>'+ (rows || '<tr><td colspan="4">No payment promises recorded.</td></tr>')+'</tbody></table></div>'+(inv.morePayments?'<p>Showing the latest 50 promises.</p>':''),'Record promise',may?async function(){
        var amount=Number(modalVal('amount'));if(!Number.isFinite(amount)||amount<=0||amount>remaining)throw new Error('Enter an amount within the available balance.');
        var result=await write('promise',{invoiceId:state.id,version:inv.version,amount:amount,method:modalVal('method')});if(!result)return;dialog.close();await loadInvoice();message('Payment promise recorded. No payment has been sent.','success');
      }:null);
    }
    function printDocument(inv){return '<header class="piw-paper-head"><div><h1>PURCHASE INVOICE</h1><p>'+esc(state.meta.organizationName)+'</p></div><div><strong>'+esc(inv.vendorInvoiceNumber)+'</strong><p>'+esc(inv.status)+'</p></div></header><section class="piw-paper-parties"><div><small>Supplier</small><h2>'+esc(inv.supplierName)+'</h2><p>GSTIN: '+esc(inv.supplierGstin || 'Unregistered / not set')+'</p></div><div><p>Invoice date: '+esc(formatDate(inv.invoiceDate))+'<br>Due date: '+esc(inv.dueDate?formatDate(inv.dueDate):'Not set')+'<br>Document: '+esc(inv.supplyNature==='RCM'?'Reverse charge':inv.supplyNature==='COMPOSITION'?'Bill of Supply':'Tax Invoice')+'<br>ITC: '+(inv.itcEligible==='Y'?'Eligible':'Ineligible')+'</p></div></section><table class="piw-a4-lines"><thead><tr><th>Item / description</th><th>HSN/SAC</th><th>Qty / unit</th><th class="right">Rate</th><th>Disc.</th><th>GST</th><th class="right">Total</th></tr></thead><tbody>'+inv.lines.map(function(l){return '<tr><td>'+esc(l.description)+'</td><td>'+esc(l.hsnSacCode)+'</td><td>'+esc(l.quantity)+' '+esc(l.unit)+'</td><td class="right">'+esc(format(l.amount,inv.currencyUomId))+'</td><td>'+esc(l.discountPercent)+'%</td><td>'+esc(l.taxPercentage)+'%</td><td class="right">'+esc(format(l.total,inv.currencyUomId))+'</td></tr>';}).join('')+'</tbody></table><div class="piw-thermal-lines">'+inv.lines.map(function(l){return '<div class="piw-thermal-line"><strong>'+esc(l.description)+'</strong><div><span>'+esc(l.quantity)+' '+esc(l.unit)+' @ '+esc(format(l.amount,inv.currencyUomId))+'</span><strong>'+esc(format(l.total,inv.currencyUomId))+'</strong></div><small>HSN '+esc(l.hsnSacCode)+' · GST '+esc(l.taxPercentage)+'% · Disc. '+esc(l.discountPercent)+'%</small></div>';}).join('')+'</div><div class="piw-print-totals">'+[['Subtotal','grossSubtotal'],['Item discount','discount'],['CGST','cgst'],['SGST','sgst'],['IGST','igst'],['Cess','cess'],['Round off','roundOff'],['Invoice total','total'],['Payments applied','paid'],['Posted returns','returnCredit'],['Balance due','balance']].filter(function(x){return x[1]!=='returnCredit' || inv.totals.returnCredit;}).map(function(x){return '<div class="'+(x[1]==='total'?'piw-print-grand':'')+'"><span>'+x[0]+'</span><strong>'+esc(format(x[1]==='discount' || x[1]==='returnCredit' ? -Number(inv.totals[x[1]] || 0):inv.totals[x[1]],inv.currencyUomId))+'</strong></div>';}).join('')+'</div>'+(inv.notes?'<section class="piw-paper-notes"><strong>Terms &amp; notes</strong><p>'+esc(inv.notes).replace(/\n/g,'<br>')+'</p></section>':'')+'<footer>Purchase invoice record · IdeaERP</footer>';}
    async function printInvoice(rowId) {
      var inv=state.invoice;if(rowId){var data=await api({mode:'invoice',invoiceId:rowId});inv=data.invoice;}
      if(!inv)return;if(!rowId && state.dirty)throw new Error('Save the invoice before printing.');
      hideFinder();showDialog('Purchase invoice preview','<label class="piw-print-format">Print format<select data-print-format><option value="a4">PDF / A4</option><option value="thermal">3-inch printer</option></select></label><article class="piw-paper">'+printDocument(inv)+'</article><p data-print-help>Choose Save as PDF or your A4 printer in the print dialog.</p>','Print / Save PDF',async function(){
        var old=document.querySelector('.piw-print');if(old)old.remove();var page=document.createElement('div');page.className='piw-print'+($('[data-print-format]').value==='thermal'?' piw-thermal':'');page.innerHTML=printDocument(inv);var printStyle=document.createElement('style');printStyle.textContent='@page{size:'+($('[data-print-format]').value==='thermal'?'auto':'A4')+';margin:'+($('[data-print-format]').value==='thermal'?'3mm':'12mm')+'}';page.appendChild(printStyle);document.body.appendChild(page);window.print();page.remove();
      });dialog.classList.add('piw-preview-dialog');
    }
    function shareInvoice(){
      var inv=state.invoice;if(!inv || state.dirty)throw new Error('Save the invoice before sharing.');
      var text=['Purchase invoice record',state.meta.organizationName,'Supplier: '+inv.supplierName,'Supplier invoice: '+inv.vendorInvoiceNumber,'Date: '+formatDate(inv.invoiceDate),'Status: '+inv.status,'',inv.lines.map(function(l){return l.description+' · '+l.quantity+' '+l.unit+' · '+format(l.total,inv.currencyUomId);}).join('\n'),'','Invoice total: '+format(inv.totals.total,inv.currencyUomId),'Balance due: '+format(inv.totals.balance,inv.currencyUomId)].join('\n');
      showDialog('Share via WhatsApp','<p>Review the recorded purchase invoice before opening WhatsApp.</p><textarea data-share-text readonly rows="11">'+esc(text)+'</textarea><div class="piw-share-actions"><button type="button" data-action="copy-share">Copy text</button><a class="piw-primary" data-share-link href="https://wa.me/?text='+encodeURIComponent(text)+'" target="_blank" rel="noopener">Open WhatsApp</a></div>');
    }
    function keys() {showDialog('Keyboard shortcuts','<dl><dt>/</dt><dd>Find a product</dd><dt>F2</dt><dd>Change how the bill shows GST</dd><dt>F3</dt><dd>Choose a supplier on a new invoice</dd><dt>F4</dt><dd>Terms & notes</dd><dt>F6</dt><dd>Invoice details and ITC</dd><dt>F8</dt><dd>Save draft</dd><dt>F9</dt><dd>Print the saved invoice</dd><dt>F10</dt><dd>Submit for approval / approve, when available</dd><dt>Escape</dt><dd>Close a dialog or menu</dd></dl>');}
    root.addEventListener('click',async function(e){
      var action=e.target.closest('[data-action]'), item=e.target.closest('[data-item-action]'), product=e.target.closest('[data-product]'), sort=e.target.closest('[data-sort]'), print=e.target.closest('[data-row-print]'), cancel=e.target.closest('[data-row-cancel]');
      try{
        var tab=e.target.closest('[data-item-tab]'), category=e.target.closest('[data-category]'), supplier=e.target.closest('button[data-supplier]');
        if(supplier){await chooseSupplier(Number(supplier.dataset.supplier));return;}
        if(tab){dialog.querySelectorAll('[data-item-panel]').forEach(function(el){el.hidden=el.dataset.itemPanel!==tab.dataset.itemTab;});dialog.querySelectorAll('[data-item-tab]').forEach(function(el){el.setAttribute('aria-selected',String(el===tab));});return;}
        if(category){state.finder.categoryId=category.dataset.category;await products();return;}
        if(item){if(item.dataset.itemAction==='remove'){state.lines.splice(Number(item.dataset.index),1);dirty();renderLines();}else await itemDialog(Number(item.dataset.index));return;}
        if(product){await addProduct(Number(product.dataset.product));return;}
        if(sort){state.query.direction=state.query.sort===sort.dataset.sort && state.query.direction==='asc'?'desc':'asc';state.query.sort=sort.dataset.sort;state.query.page=0;await loadList();return;}
        if(print){await printInvoice(print.dataset.rowPrint);return;}if(cancel){await workflow('cancel',cancel.dataset.rowCancel);return;}
        if(!action || action.disabled)return;
        var name=action.dataset.action;
        if(name==='more'){$('.piw-menu').hidden=!$('.piw-menu').hidden;action.setAttribute('aria-expanded',String(!$('.piw-menu').hidden));return;}
        $('.piw-menu').hidden=true;$('[data-action="more"]').setAttribute('aria-expanded','false');
        if(name==='save')await save();
        else if(name==='find'){$('[data-field="productSearch"]').focus();await products();}
        else if(name==='custom'){hideFinder();await itemDialog(null,true);}
        else if(name==='groups'){$('[data-field=productSearch]').focus();await products();}
        else if(name==='close-finder')hideFinder();
        else if(name==='itc'){state.itc=header().itcEligible==='Y'?'N':'Y';dirty();}
        else if(name==='share')shareInvoice();
        else if(name==='copy-share'){await navigator.clipboard.writeText($('[data-share-text]').value);action.textContent='Copied';}
        else if(name==='clear'){if(!state.lines.length)return;showDialog('Clear invoice items','<p>Remove all items from this draft? Save the invoice to store the change.</p>','Clear items',async function(){state.lines=[];dirty();renderLines();dialog.close();});}
        else if(name==='notes')detailsDialog(true);
        else if(name==='details')detailsDialog(false);
        else if(name==='history'){
          var history=await api({mode:'history'});
          showDialog('Change history','<p>Latest 100 recorded invoice and item field changes.</p><div class="piw-table-scroll"><table><thead><tr><th>Date</th><th>Field</th><th>Before</th><th>After</th></tr></thead><tbody>'+history.changes.map(function(h){return '<tr><td>'+esc(h.date)+'</td><td>'+esc(h.field)+'</td><td>'+esc(h.old)+'</td><td>'+esc(h.value)+'</td></tr>';}).join('')+'</tbody></table></div>'+(history.changes.length?'':'<p>No recorded field changes yet.</p>'));
        }
        else if(name==='filters')await filterDialog();
        else if(name==='clear-filters')dialog.querySelectorAll('[data-modal]').forEach(function(el){el.value='';});
        else if(name==='saved')savedDialog();
        else if(name==='csv')await csv();
        else if(name==='items-csv')itemCsv();
        else if(name==='reset'){state.query={mode:'register',search:'',page:0,pageSize:10,sort:'date',direction:'desc'};$('[data-field="search"]').value='';$('[data-field="pageSize"]').value='10';await loadList();}
        else if(name==='previous'||name==='next'){state.query.page+=name==='next'?1:-1;await loadList();}
        else if(name==='keys')keys();
        else if(name==='advance' && editable() && directFlow() && (!state.invoice || ['InvoiceIncoming','InvoiceInProcess'].includes(state.invoice.statusId)))receiptDialog();
        else if(name==='advance'||name==='cancel')await workflow(name);
        else if(name==='promise'||name==='payments')paymentsDialog(name==='promise');
        else if(name==='print')await printInvoice();
      }catch(error){message(error.message,'error');}
    });
    $('[data-dialog-submit]').addEventListener('click',async function(){try{if(dialogAction)await dialogAction();}catch(error){dialogError(error);}});
    root.addEventListener('input',function(e){var el=e.target;
      if(el.dataset.field==='search'){state.query.search=el.value;state.query.page=0;debounce('list',function(){loadList().catch(function(error){message(error.message,'error');});});}
      else if(el.dataset.field==='supplierSearch'){state.supplierSeq++;state.suppliers=[];$('#piw-supplier-options').innerHTML='<p>Searching suppliers…</p>';$('[data-header=vendorPartyId]').value='';fillSupplier({});$('[data-header=supplierGstin]').value='';links();dirty();debounce('suppliers',function(){suppliers(el.value).catch(function(error){message(error.message,'error');});});}
      else if(el.dataset.field==='productSearch')debounce('products',function(){products().catch(function(error){message(error.message,'error');});});
      else if(el.dataset.lineField){var l=state.lines[Number(el.dataset.index)], key=el.dataset.lineField;l[key]=el.value;if(key==='amount' || key==='amountWithTax')delete l.suggested;syncRate(l,key);['amount','amountWithTax'].forEach(function(k){if(k!==key)$('[data-line-field="'+k+'"][data-index="'+el.dataset.index+'"]').value=l[k];});dirty();updateLineTotals();}
      else if(el.dataset.header && el.dataset.header!=='vendorPartyId')dirty();
      else if(el.dataset.modal && dialog.dataset.kind==='item'){modalRates(el.dataset.modal);itemEstimate();}
    });
    root.addEventListener('change',async function(e){try{if(e.target.dataset.finder){state.finder[e.target.dataset.finder]=e.target.value;await products();}if(e.target.hasAttribute('data-print-format')){var thermal=e.target.value==='thermal';$('.piw-paper').classList.toggle('piw-thermal',thermal);$('[data-print-help]').textContent=thermal?'Choose your 76 mm / 3-inch printer in the print dialog.':'Choose Save as PDF or your A4 printer in the print dialog.';$('[data-dialog-submit]').textContent=thermal?'Print 3-inch':'Print / Save PDF';}if(e.target.dataset.header==='vendorPartyId')await supplierChanged();if(e.target.dataset.field==='pageSize'){state.query.pageSize=Number(e.target.value);state.query.page=0;await loadList();}if(e.target.name==='piw-gst')setGst(e.target.value);if(e.target.hasAttribute('data-gst-inside'))setGst(e.target.checked?'Y':'N');if(e.target.hasAttribute('data-gst-added'))setGst(e.target.checked?'N':'X');if(e.target.dataset.header==='supplyNature')applyGst();}catch(error){message(error.message,'error');}});
    function outside(e){if(!root.isConnected){document.removeEventListener('click',outside);return;}if(!e.target.closest('.piw-more')){$('.piw-menu').hidden=true;$('[data-action="more"]').setAttribute('aria-expanded','false');}if(!e.target.closest('.piw-entry'))hideFinder();if(!e.target.closest('.piw-supplier-picker')){state.supplierSeq++;closeSuppliers();}}
    document.addEventListener('click',outside);
    root.addEventListener('focusin',function(e){if(e.target.dataset.field==='supplierSearch' && !state.invoice)suppliers($('[data-header=vendorPartyId]').value?'':e.target.value).catch(function(error){message(error.message,'error');});});
    function keyboard(e){
      if(!root.isConnected){document.removeEventListener('keydown',keyboard);return;}
      if(e.key==='Escape'){$('.piw-menu').hidden=true;hideFinder();closeSuppliers();}
      if(state.view==='register' || dialog.open)return;
      if(e.target.dataset.field==='supplierSearch' && ['ArrowDown','ArrowUp','Enter'].includes(e.key)){e.preventDefault();if($('#piw-supplier-options').hidden){suppliers(e.target.value).catch(function(error){message(error.message,'error');});}else if(e.key==='Enter')chooseSupplier(state.supplierIndex).catch(function(error){message(error.message,'error');});else{state.supplierIndex=(state.supplierIndex+(e.key==='ArrowDown'?1:-1)+state.suppliers.length)%Math.max(1,state.suppliers.length);supplierHighlight();}return;}
      var editing=/INPUT|TEXTAREA|SELECT/.test(e.target.tagName), map={F4:'notes',F6:'details',F8:'save',F9:'print',F10:'advance'};
      if((e.ctrlKey || e.metaKey) && ['s','p'].includes(e.key.toLowerCase())){e.preventDefault();$('[data-action="'+(e.key.toLowerCase()==='s'?'save':'print')+'"]').click();return;}
      if(e.altKey && e.key.toLowerCase()==='g'){e.preventDefault();$('[data-action=groups]').click();return;}
      if(e.target.dataset.field==='productSearch' && ['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();if(!$('.piw-product-results').hidden){state.productIndex=(state.productIndex+(e.key==='ArrowDown'?1:-1)+state.products.length)%Math.max(1,state.products.length);highlightProduct();}else products().catch(function(error){message(error.message,'error');});return;}
      if(map[e.key]){e.preventDefault();$('[data-action="'+map[e.key]+'"]').click();}
      else if(e.key==='F2'){e.preventDefault();if(gstShown())setGst((oneTick()?{X:'N',N:'X'}:{X:'N',N:'Y',Y:'X'})[gst()] || 'N');}
      else if(e.key==='F3'){e.preventDefault();$('[data-field=supplierSearch]').focus();}
      else if(e.key==='/'&&!editing){e.preventDefault();$('[data-action="find"]').click();}
      else if(e.key==='Enter'&&e.target.dataset.lineField){e.preventDefault();$('[data-action="find"]').click();}
      else if(e.key==='Enter'&&e.target.dataset.field==='productSearch'){e.preventDefault();if(state.products.length && !$('.piw-product-results').hidden)addProduct(state.productIndex).catch(function(error){message(error.message,'error');});}
    }
    document.addEventListener('keydown',keyboard);
    function beforeUnload(e){if(!root.isConnected){window.removeEventListener('beforeunload',beforeUnload);return;}if(state.dirty){e.preventDefault();e.returnValue='';}}
    window.addEventListener('beforeunload',beforeUnload);
    root.addEventListener('click',function(e){var a=e.target.closest('a');if(a && state.dirty && !window.confirm('Leave this invoice with unsaved changes?'))e.preventDefault();});
    dialog.addEventListener('click',function(e){if(e.target===dialog){var r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();}});
    $('.piw-register').hidden=state.view!=='register';$('.piw-editor').hidden=state.view==='register';
    $('[data-field=search]').value=state.query.search;links();controls();(state.view==='register'?loadList():loadInvoice()).catch(function(error){message(error.message,'error');});
  }
  function scan(){document.querySelectorAll('.piw[data-mode]').forEach(init);}
  window.zenithPurchaseInvoices=scan;
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',scan);else scan();
  new MutationObserver(scan).observe(document.body,{childList:true,subtree:true});
})();
