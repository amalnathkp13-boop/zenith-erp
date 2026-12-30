/* KOT entry uses the POS catalogue, checkout services and kitchen print pipeline. */
(function () {
  'use strict';
  const root=document.getElementById('kb-wrap');
  if (!root || root.dataset.ready) return;
  root.querySelector('#kb-send')?.remove();
  root.dataset.ready='true';
  const $=id=>root.querySelector('#kb-'+id);
  const search=$('search'), suggestions=$('suggestions'), cart=new Map();
  const stats=$('stats'), summaryStack=stats.parentElement, checkout=root.querySelector('.kb-bottom');
  const modesMenu=root.querySelector('.kg-modes');
  const waiterMenu=$('waiter-menu'), waiter=$('waiter'), waiterTrigger=$('waiter-trigger');
  const modeOptions=modesMenu.querySelectorAll('[data-kb-view]');
  const salesModeSection='[aria-label="Sales mode"]';
  const paymentButtons=Array.from(root.querySelectorAll('[data-kb-payment]'));
  const cartRows=$('cart'), editError=$('edit-error');
  const cfg=$('data').dataset;
  const tableLabels=JSON.parse($('table').dataset.labels||'{}');
  const deviceDrafts=cfg.kotModule==='kot'&&window.KotOfflineDrafts?.createStore(cfg.org,cfg.terminal,cfg.user);
  const device=deviceDrafts&&window.KotOffline?.createWorkspace(cfg.org,cfg.terminal,cfg.user);
  let workspace, catalogue, warming, syncing, localReceipt, offlineQuote, workspaceError, pendingSales=false;
  let billVersion=0, refreshBillSummary=false;
  const pendingBillNotice='Bill saved on this device and queued to sync.';
  let localOrderId='', draftRevision=cfg.draftrevision||'';
  let claimingOrder, releaseOrder, lockRetry, catalogRead;
  const lockName='zenith-kot-cart:'+JSON.stringify([cfg.org,cfg.terminal,cfg.user,cfg.session]);
  const syncingHeld=new Set();
  const needsLocalOrder=()=>disconnected()||!!localOrderId;
  let transportDown=false, transportProbe, reconnectTimer;
  const disconnected=()=>cfg.kotModule==='kot'&&(!navigator.onLine||transportDown);
  const shell=location.pathname.startsWith('/qapps/')?'/qapps':'/apps';
  const billingPath='/zenith'+(cfg.kotModule==='kot'?'/kot':'/pos/Kitchen')+'/KotBilling';
  const base=shell+billingPath;
  const backLink=root.querySelector('.kg-back');
  const backCartKey='zenith-kot-back-terminal:'+JSON.stringify([cfg.org,cfg.user,cfg.terminal]);
  const legacyBackCartKey='zenith-kot-back:'+JSON.stringify([cfg.org,cfg.user,cfg.session]);
  const money=new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'});
  const cardMoney=new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',minimumFractionDigits:0});
  const esc=s=>window.ZenithReportTools.escapeHtml(s);
  const token=()=>$('token').value||window.moqui?.webrootVue?.moquiSessionToken;
  const taxPreferenceKey='zenith-kot-tax:'+JSON.stringify([cfg.org,cfg.user]);
  let savedTax=$('tax-toggle').dataset.preference, pendingTax, savingTax=false;
  try { pendingTax=localStorage.getItem(taxPreferenceKey); } catch {}
  if(pendingTax!=='Y'&&pendingTax!=='N')pendingTax=null;
  let orderType='Dine In', taxOn=pendingTax||savedTax, draftId='';
  let salesModeId=$('mode').value, quoteVersion=0, quoteTimer, total=null, busy=false, savedFingerprint='';
  let searchVersion=0, searchTimer, searchAbort, results=[], selected=0, exactId, ambiguous=false, hasMore=false, offset=0;
  let browsePage, pendingLookup, searchMessage='';
  let historyVersion=0, loadedHistoryVersion=$('history-rows').hasAttribute('data-kb-history-loaded')?0:-1, historyLoading=false;
  const heldMenu=$('held-menu'), heldCount=$('held-count');
  let serverHeldCount=Number(heldCount?.textContent||0);
  const heldOpen=()=>!!heldMenu?.matches(':popover-open');
  let grid=false, pickedMatch=false, categoryId='';
  let customer={}, custVersion=0, custTimer, custAbort;
  let invalidEdit, pendingTender, sessionLost=false, completedKotId='', historyPrintRow=null;
  let historyTender, paymentAmount;
  let unconfirmedOrder=false;
  const signInMessage='Sign in again to continue billing.';
  const unconfirmedMessage='The last order submission could not be confirmed. Check Order History after reconnecting before saving it again.';
  function paintSalesMode() {
    for(const option of modesMenu.querySelectorAll('[data-kb-sales-mode]'))option.setAttribute('aria-pressed',String(option.dataset.kbSalesMode===salesModeId));
  }

  async function postRequest(action,data,controller=new AbortController(),timeout=15000) {
    const deadline=setTimeout(()=>controller.abort(new DOMException('The network request timed out. Try again.', 'TimeoutError')),timeout);
    try {
      const response=await fetch(base+'/'+action,{method:'POST',credentials:'same-origin',signal:controller.signal,
        body:new URLSearchParams({...data,sessionId:cfg.session,moquiSessionToken:token()})});
      const result=await response.json().catch(error=>{
        if(controller.signal.aborted)throw controller.signal.reason||error;
        return null;
      });
      return {response,result};
    } finally {
      clearTimeout(deadline);
    }
  }
  const transportError=error=>error.name==='TypeError'||error.name==='TimeoutError';
  function probeConnection() {
    if(!transportProbe)transportProbe=postRequest('touchSession',{},undefined,2500)
      .then(()=>true,()=>false).finally(()=>{transportProbe=null;});
    return transportProbe;
  }
  async function request(action,data,timeout,controller) {
    if(sessionLost)throw Error(signInMessage);
    const changesOrder=deviceDrafts&&(action==='checkoutKot'||action==='createKot'||(action==='saveDraft'&&!data.offlineDraftId));
    let response, result;
    try {
      ({response,result}=await postRequest(action,data,controller,timeout));
    } catch (error) {
      if(changesOrder)unconfirmedOrder=true;
      if(catalogue&&transportError(error)&&!transportDown) {
        const down=!navigator.onLine||action==='touchSession'||!await probeConnection();
        if(down&&!transportDown&&root.isConnected) {
          transportDown=true;
          connectionChanged();
        }
      }
      if(changesOrder)throw Error(unconfirmedMessage);
      throw error;
    }
    if(response.status===401||/\/Login\/?$/i.test(new URL(response.url,location.href).pathname)) {
      if(root.isConnected&&!sessionLost) {
        sessionLost=true;
        $('session-message').textContent='Your sign-in ended. The unsent order is still here.';
        $('session-notice').hidden=false;
        quote(false);
      }
      throw Error(signInMessage);
    }
    // Moqui sends explicit validation rejections as HTTP 500 JSON.
    if(changesOrder&&result?.success!==false&&(response.status>=500||!result)) {
      unconfirmedOrder=true;
      throw Error(unconfirmedMessage);
    }
    if(!response.ok||!result?.success) throw Error(result?.error||'The request could not be completed. Check your connection and try again.');
    return result;
  }
  async function resumeBilling() {
    const button=$('resume');
    button.disabled=true;
    try {
      const response=await fetch('/apps'+billingPath+'?sessionId='+encodeURIComponent(cfg.session),{cache:'no-store'});
      const page=new DOMParser().parseFromString(await response.text(),'text/html');
      const fresh=page.getElementById('kb-data')?.dataset, freshToken=page.getElementById('kb-token')?.value;
      if(!response.ok||!freshToken||fresh?.session!==cfg.session||fresh.user!==cfg.user||fresh.org!==cfg.org||fresh.terminal!==cfg.terminal||
          page.getElementById('kb-search')?.disabled!==search.disabled) {
        $('session-message').textContent='Sign in with the same account and shop, then try Resume billing again.';
        return;
      }
      $('token').value=freshToken;
      cfg.displayEnabled=fresh.displayEnabled;
      sessionLost=false;
      browsePage=null;
      $('session-notice').hidden=true;
      search.focus();lookup();quote();
      warmWorkspace();syncDeviceOrders();
    } catch {
      $('session-message').textContent='Billing could not reconnect. Check your connection and try again.';
    } finally {
      button.disabled=false;
    }
  }
  function post(action,data) {
    if(sessionLost)return;
    const form=document.createElement('form');
    form.method='POST';form.action=base+'/'+action;
    for(const [name,value] of Object.entries({...data,sessionId:cfg.session,moquiSessionToken:token()})) {
      const input=document.createElement('input');input.type='hidden';input.name=name;input.value=value;form.append(input);
    }
    root.append(form);form.submit();
  }
  const feeInput=$('fee');
  const feeValue=()=>feeInput?.valueAsNumber||0;
  const orderData=()=>({orderType,taxOn,salesModeId,additionalFee:feeValue(),tableId:orderType==='Dine In'?$('table').value:'',waiterId:$('waiter').value,notes:$('instr').value,customerPartyId:customer.id||'',
    itemsJson:JSON.stringify(Array.from(cart.values(),it=>({productId:it.id,quantity:it.qty,
      ...(it.manualRate==null?{}:{manualPrice:'Y',unitPrice:it.manualRate})})))});
  function setType(value) {
    orderType=value;
    for(const button of root.querySelectorAll('[data-ot]')) {
      const active=button.dataset.ot===value;button.classList.toggle('is-active',active);button.setAttribute('aria-pressed',active);
    }
    $('list-type').textContent=orderType;
  }
  function paintTax() {
    const on=taxOn==='Y',b=$('tax-toggle');
    $('tax-label').textContent=on?'Tax: On':'Tax: Off';
    b.querySelector('.nb-toggle').classList.toggle('on',on);
    b.setAttribute('aria-checked',on);
  }
  async function saveTaxPreference() {
    if(savingTax||!pendingTax||disconnected()||sessionLost)return;
    savingTax=true;
    try {
      while(pendingTax&&root.isConnected){
        const value=pendingTax;
        await request('saveTaxPreference',{taxOn:value});
        savedTax=value;
        if(pendingTax===value){
          pendingTax=null;
          try { if(localStorage.getItem(taxPreferenceKey)===value)localStorage.removeItem(taxPreferenceKey); } catch {}
        }
      }
    }catch(error){
      if(root.isConnected&&!disconnected()&&!sessionLost)$('order-status').textContent='Tax preference could not be saved. '+error.message;
    }finally{savingTax=false;}
  }
  const hasCartQuote=()=>paymentButtons.length>0&&!busy&&!sessionLost&&!unconfirmedOrder&&
    (!disconnected()||!!catalogue)&&cart.size>0&&total!==null&&editError.hidden;
  const hasPendingPrice=()=>Array.from(cart.values()).some(item=>item.pricePending);
  const canPay=()=>hasCartQuote()&&!hasPendingPrice();
  function controls() {
    const online=!disconnected();
    const available=online||!!catalogue;
    const hasQuote=hasCartQuote(), pendingPrice=hasPendingPrice();
    const readyToPay=hasQuote&&!pendingPrice;
    $('display-message').textContent=cfg.displayEnabled==='true'?'Kitchen Display enabled.':'Kitchen Display disabled. Use printed KOTs.';
    for(const button of paymentButtons) {
      button.disabled=busy||sessionLost||unconfirmedOrder||!available||!cart.size;
      button.setAttribute('aria-disabled',String(!readyToPay));
    }
    $('clear').disabled=busy||!cart.size;
    const closeSession=$('close-session');
    if(closeSession) {
      closeSession.disabled=busy||sessionLost||!online||pendingSales;
      closeSession.title=pendingSales?'Wait for pending KOT orders to sync before closing the session.':'';
    }
    if($('draft')) $('draft').disabled=!hasQuote;
  }
  function resetOrder() {
    unconfirmedOrder=false;
    cart.clear();
    $('table').value=cfg.selectedTable||'';
    browsePage=null;
    setEditError('');
    draftId='';draftRevision='';savedFingerprint='';customer={};
    if(new URLSearchParams(location.search).has('loadDraft'))setDraftUrl('');
    if(localOrderId) {
      try { clearStoredOrder(); }
      catch { $('order-status').textContent='The browser could not clear its recovered order. Check History before resuming it.'; }
      localOrderId='';
    }
    $('badge').textContent='New KOT';$('instr').value='';
    if(feeInput)feeInput.value='0';
    taxOn=pendingTax||savedTax;paintTax();
    renderCustomer();
    quote();
  }
  async function clearCart() {
    if(busy||sessionLost)return;
    if(!draftId){resetOrder();search.focus();return;}
    if(cfg.kotModule!=='kot'){resetOrder();return;}
    const status=$('order-status');
    if(disconnected()){status.textContent='Reconnect to clear this saved held bill.';return;}
    busy=true;controls();
    try {
      await request('deleteDraft',{kotId:draftId,draftRevision,wantJson:'Y'});
      resetOrder();
      refreshOpenHistory(true);
      status.textContent='';
    } catch(error) { status.textContent=error.message; }
    finally {busy=false;controls();search.focus();}
  }
  function updatePendingSales() {
    if(!device)return;
    try { pendingSales=device.queue().some(row=>row.sale.sessionId===cfg.session); }
    catch { pendingSales=true; }
  }
  function applyWorkspace(value) {
    if(value?.sessionId!==cfg.session||value.organizationPartyId!==cfg.org||value.terminalId!==cfg.terminal||
        value.userId!==cfg.user||value.version!==2)return;
    workspace=value;
    catalogue=KotOffline.indexWorkspace(value);
    root.dataset.offlineReady='true';
  }
  let workspaceRefreshAt=0;
  function warmWorkspace(force=false) {
    if(!device||search.disabled||warming||disconnected()||sessionLost||(!force&&Date.now()<workspaceRefreshAt))return;
    workspaceRefreshAt=Date.now()+60000;
    warming=request('exportOfflineWorkspace',{},15000).then(async ({workspace:value})=>{
      if(!root.isConnected)return;
      await device.saveCatalog(value);
      applyWorkspace(value);
      if(disconnected()){quote(false);lookup();}
    }).catch(error=>{
      workspaceError=error.message;
      if(disconnected())quote(false);
    }).finally(()=>{warming=null;});
  }
  function requireOfflineOwner() {
    if(releaseOrder)return;
    throw Error(navigator.locks?'This KOT session is open in another tab. Close it there to continue offline here.'
      :'Offline KOT billing requires a browser that can lock the session to one tab.');
  }
  function clearStoredOrder() {
    if(releaseOrder&&device.readOrder(cfg.session)?.localOrderId===localOrderId)device.removeOrder(cfg.session);
  }
  function rememberOrder() {
    if(!device||!needsLocalOrder()||!cart.size||unconfirmedOrder)return;
    requireOfflineOwner();
    const saved=device.readOrder(cfg.session);
    if(saved&&saved.localOrderId!==localOrderId)throw Error('Another unsent order is saved on this counter. Reload to recover it.');
    localOrderId||=crypto.randomUUID();
    device.saveOrder(cfg.session,{...orderData(),localOrderId,draftId,draftRevision,customer});
  }
  function recoverActiveOrder() {
    if(!releaseOrder||!catalogRead||draftId||cart.size)return false;
    const order=device.readOrder(cfg.session);
    if(!order?.localOrderId)return false;
    if(device.queue().some(row=>row.sale.offlineId===order.localOrderId))device.removeOrder(cfg.session);
    else {restoreOrder(order);return true;}
    return false;
  }
  function releaseOfflineOrder() {
    clearTimeout(lockRetry);
    releaseOrder?.();
    releaseOrder=null;
  }
  function claimOfflineOrder() {
    if(!navigator.locks||claimingOrder||releaseOrder||!root.isConnected)return;
    claimingOrder=true;
    navigator.locks.request(lockName,{ifAvailable:true},lock=>{
      if(!lock||!root.isConnected){
        if(root.isConnected&&disconnected())lockRetry=setTimeout(claimOfflineOrder,1000);
        return;
      }
      return new Promise(resolve=>{
        releaseOrder=resolve;
        try {
          if(!recoverActiveOrder()&&disconnected())quote(false);
          syncDeviceOrders();
        }catch(error){$('order-status').textContent=error.message;}
      });
    }).catch(error=>{$('order-status').textContent=error.message;}).finally(()=>{claimingOrder=false;});
  }
  function restoreOrder(order, backCart) {
    if(!Array.from($('mode').options).some(option=>option.value===order.salesModeId))
      throw Error('The saved sales mode is no longer offered on this counter.');
    setType(order.orderType);
    taxOn=order.taxOn;paintTax();
    $('table').value=order.tableId||'';
    $('waiter').value=order.waiterId||'';
    $('instr').value=order.notes||'';
    salesModeId=$('mode').value=order.salesModeId;
    paintSalesMode();
    draftId=order.draftId||'';
    if(feeInput)feeInput.value=order.additionalFee||0;
    draftRevision=order.draftRevision||'';
    localOrderId=order.localOrderId||(backCart?'':crypto.randomUUID());
    savedFingerprint=backCart?.savedFingerprint||'';
    const cachedCustomer=workspace?.customers.find(person=>person.partyId===order.customerPartyId);
    customer=order.customer||(cachedCustomer?{id:cachedCustomer.partyId,name:cachedCustomer.name,phone:cachedCustomer.phone}
      :order.customerPartyId?{id:order.customerPartyId}:{});
    cart.clear();setEditError('');
    if(backCart) {
      for(const line of backCart.items)cart.set(line.id,line);
    } else {
      for(const line of JSON.parse(order.itemsJson)) {
        const product=catalogue?.products.get(line.productId), manualRate=line.manualPrice==='Y'?Number(line.unitPrice):undefined;
        cart.set(line.productId,{id:line.productId,name:product?.productName||line.productId,code:product?.barcode||line.productId,
          qty:Number(line.quantity),price:manualRate??Number(product?.prices?.[salesModeId]?.price||0),manualRate});
      }
    }
    $('badge').textContent=backCart&&!draftId?'New KOT':'Editing Held Order';
    if(order.billingView)setGridView(order.billingView==='grid');
    renderCustomer();browsePage=null;quote();lookup();
  }
  function showSyncedBill(sale,result) {
    const lastBill=$('list-last-bill');
    if(lastBill.dataset.offlineId===sale.offlineId) {
      delete lastBill.dataset.offlineId;
      lastBill.textContent=result.billNumber;
      const status=$('order-status');
      if(status.textContent.startsWith(pendingBillNotice))status.textContent='';
      const summary=$('print-summary');
      if(summary.textContent.startsWith(pendingBillNotice))
        summary.textContent='Bill '+result.billNumber+' is saved.'+summary.textContent.slice(pendingBillNotice.length);
    }
    if(localReceipt?.sale.offlineId===sale.offlineId) {
      completedKotId=result.kotId;
      localReceipt=null;
    }
    refreshBillSummary=true;
  }
  async function updateBillSummary() {
    if(!refreshBillSummary||disconnected()||sessionLost||!root.isConnected)return;
    const version=billVersion;
    try {
      const {summary}=await request('billSummary',{},8000);
      if(!root.isConnected||version!==billVersion)return;
      $('header-last-bill').textContent=summary.latestIssuedBillNo;
      $('header-today-bills').textContent=summary.todayBillCount;
      const lastBill=$('list-last-bill');
      if(!lastBill.dataset.offlineId&&summary.lastCompleted) {
        lastBill.textContent=summary.lastCompleted.transactionNumber;
        $('list-last-amount').textContent=$('list-last-stat').textContent=money.format(summary.lastCompleted.payableAmount);
      }
      refreshBillSummary=false;
    } catch { /* The sale is confirmed. Retry the display refresh on the next sync. */ }
  }
  async function syncDeviceOrders() {
    if(!device||!releaseOrder||syncing||disconnected()||sessionLost||!root.isConnected)return;
    syncing=true;
    const run=async()=>{
      let confirmed=false;
      try {
        const orders=device.queue().filter(row=>row.sale.sessionId===cfg.session);
        for(const row of orders) {
          if(disconnected()||sessionLost||!root.isConnected)break;
          const {sale}=row;
          try {
            const result=await request('syncOfflineSale',{saleJson:JSON.stringify(sale)},20000);
            const checkout=sale.operation!=='send';
            if(result.offlineId!==sale.offlineId||!result.kotId||(checkout&&!result.billNumber))
              throw Error('The server did not confirm this KOT order.');
            if(sale.operation==='send') {
              if(historyTender?.ticket?.sale.offlineId===sale.offlineId)historyTender.kotId=result.kotId;
              const payment=orders.find(order=>order.sale.sourceOfflineId===sale.offlineId)||
                device.queue().find(order=>order.sale.sourceOfflineId===sale.offlineId);
              if(payment) {
                payment.sale.kotId=result.kotId;
                device.enqueue(payment);
              }
            }
            const order=device.readOrder(cfg.session);
            if(order?.localOrderId===sale.offlineId)device.removeOrder(cfg.session);
            device.removeSale(sale.offlineId);
            if(checkout&&root.isConnected)showSyncedBill(sale,result);
            confirmed=true;
          }catch(error) {
            device.enqueue({...row,error:error.message});
            if(disconnected()||sessionLost||['TypeError','TimeoutError','AbortError'].includes(error.name))break;
          }
        }
        if(!disconnected()&&!sessionLost&&!busy&&root.isConnected) {
          for(const draft of deviceDrafts.list()) {
            if(disconnected()||sessionLost||busy||!root.isConnected)break;
            if(draft.order.draftId||(draft.order.sessionId&&draft.order.sessionId!==cfg.session)||
                draft.order.localOrderId===localOrderId)continue;
            const id=draft.id, identity={offlineDraftId:id,offlineOrganizationId:cfg.org,offlineTerminalId:cfg.terminal,offlineUserId:cfg.user};
            syncingHeld.add(id);
            try {
              const saved=await request('saveDraft',{...draft.order,...identity,wantJson:'Y'},12000);
              const receipt=await request('confirmOfflineDraft',identity,12000);
              if(saved.offlineDraftId!==id||receipt.offlineDraftId!==id||!receipt.kotId||receipt.kotId!==saved.kotId)
                throw Error('The server did not confirm the held order.');
              deviceDrafts.remove(id);
              confirmed=true;
            } catch(error) {
              if(root.isConnected)$('order-status').textContent='Held order remains on this device. '+error.message;
              break;
            } finally {syncingHeld.delete(id);}
          }
        }
      } catch(error) {
        if(root.isConnected)$('order-status').textContent=error.message;
      } finally {
        if(root.isConnected) {
          updatePendingSales();controls();
          if(confirmed)refreshOpenHistory(true);
          await updateBillSummary();
        }
      }
    };
    try {
      if(navigator.locks)await navigator.locks.request('zenith-kot-sync:'+JSON.stringify([cfg.org,cfg.terminal,cfg.user]),run);
      else await run();
    }finally{syncing=false;}
  }
  function renderCustomer() {
    const name=customer.name||'Walk-in Customer';
    $('customer-name').textContent=name;
    const headerName=$('header-customer-name');
    if(headerName)headerName.textContent=name;
    $('list-phone').textContent=customer.phone||'—';
  }
  function openCustomerDialog() {
    const dlg=$('customer-dialog');if(!dlg)return;
    $('customer-error').textContent='';$('customer-search').value='';
    $('customer-tax').checked=taxOn==='Y';
    $('customer-results').replaceChildren();dlg.showModal();
    searchCustomers('');$('customer-search').focus();
  }
  function offlineCustomers(term) {
    const query=KotOffline.normalize(term);
    return (workspace?.customers||[]).filter(c=>
      !query||KotOffline.normalize([c.name,c.phone,c.partyId].join(' ')).includes(query))
      .slice(0,30).map(c=>({...c,id:c.partyId}));
  }
  async function searchCustomers(term) {
    const version=++custVersion;
    custAbort?.abort();custAbort=new AbortController();
    $('customer-error').textContent='';
    try{
      const data=disconnected()?{customers:offlineCustomers(term)}:await request('searchKotCustomers',{term},5000,custAbort);
      if(version!==custVersion||!root.isConnected)return;
      renderCustomerResults(data.customers||[]);
    }catch(e){if(e.name!=='AbortError'&&version===custVersion)$('customer-error').textContent=e.message;}
  }
  function renderCustomerResults(list) {
    const box=$('customer-results');if(!box)return;
    if(!list.length){box.innerHTML='<p class="kb-search-message" role="status">No matching customers.</p>';return;}
    box.innerHTML=list.map(c=>'<button type="button" class="kb-suggestion" data-cust-id="'+esc(c.id)+'" data-cust-name="'+esc(c.name)+'" data-cust-phone="'+esc(c.phone||'')+'" data-cust-credit-days="'+esc(c.creditDays??'')+'"><span><strong>'+esc(c.name)+'</strong><small>'+esc(c.phone||c.id)+'</small></span></button>').join('');
  }
  function selectCustomer(el) {
    customer={id:el.dataset.custId,name:el.dataset.custName,phone:el.dataset.custPhone||''};
    if(grid){
      taxOn=$('customer-tax').checked?'Y':'N';
      paintTax();
    }
    $('customer-dialog')?.close();renderCustomer();quote();
    customer.creditDays=el.dataset.custCreditDays||'';
  }
  function walkInCustomer() {
    customer={};$('customer-dialog')?.close();renderCustomer();quote();
  }
  function editorFor(id, field) {
    return cartRows.querySelector('tr[data-product="'+CSS.escape(id)+'"] [data-kb-edit="'+field+'"]');
  }
  function focusEditor(input) {
    if(!input || input.readOnly)return;
    input.focus();
    input.select();
  }
  function rows() {
    // A quote can finish while a cashier is typing. Keep the uncommitted text and selection.
    const active=document.activeElement;
    const editing=active?.dataset.kbEdit && cartRows.contains(active);
    const cursor=editing && {id:active.closest('tr').dataset.product,field:active.dataset.kbEdit,
      value:active.value,changed:active.value!==active.defaultValue,start:active.selectionStart,end:active.selectionEnd};
    const readOnly=search.disabled?' readonly':'';
    const modeName=$('mode').selectedOptions[0]?.textContent||'—';
    $('list-mode').textContent=modeName;
    const waiterName=waiter.selectedOptions[0]?.textContent;
    waiterTrigger.textContent=waiterName||waiter.options[0].textContent;
    $('list-waiter').textContent=waiter.value?waiterName:'—';
    cartRows.innerHTML=Array.from(cart.values(),(it,i)=>'<tr data-product="'+esc(it.id)+'"><td>'+(i+1)+'</td><td><strong>'+esc(it.name)+'</strong><small>'+esc(it.code)+'</small></td>'
      +'<td class="kg-normal"><span class="kl-line-mode">'+esc(modeName)+'</span></td>'
      +'<td><input type="text" inputmode="decimal" class="kl-line-rate" data-kb-edit="rate" aria-label="Rate for '+esc(it.name)+'" value="'+esc(it.price)+'"'+readOnly+'></td>'
      +'<td><span class="kb-ostep"><button type="button" data-qty="-1" aria-label="Decrease quantity" '+(it.qty<=1||search.disabled?'disabled':'')+'>−</button><input type="text" inputmode="decimal" data-kb-edit="qty" aria-label="Quantity for '+esc(it.name)+'" value="'+esc(it.qty)+'"'+readOnly+'><button type="button" data-qty="1" aria-label="Increase quantity" '+(search.disabled?'disabled':'')+'>+</button></span>'
      +(it.voiceUnit?'<small class="kb-voice-unit">'+esc(it.voiceUnit)+'</small>':'')+'</td>'
      +'<td class="kg-normal">'+(it.tax==null?'—':money.format(it.tax))+'</td>'
      +'<td class="r kb-oamt">'+money.format(it.amount??it.qty*it.price)+'</td>'
      +'<td class="r"><button type="button" class="kb-orm" data-remove="true" aria-label="Remove '+esc(it.name)+'"><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 6h18m-2 0-1 15H6L5 6m4 0V3h6v3m-5 4v7m4-7v7"/></svg></button></td></tr>').join('');
    const next=cursor && editorFor(cursor.id,cursor.field);
    const invalid=invalidEdit && editorFor(invalidEdit.id,invalidEdit.field);
    if(invalid) {
      invalid.value=invalidEdit.value;
      invalid.setAttribute('aria-invalid','true');
    }
    if(next) {
      if(cursor.changed)next.value=cursor.value;
      next.focus({preventScroll:true});
      if(!cursor.changed && cursor.start===0 && cursor.end===cursor.value.length)next.select();
      else next.setSelectionRange(cursor.start,cursor.end);
    }
    $('cartempty').hidden=cart.size>0;
    $('item-count').textContent=cart.size;
    $('grid-count').textContent=cart.size;
    $('list-count').textContent=cart.size;
    $('list-item-count').textContent=cart.size+' '+(cart.size===1?'item':'items');
    $('list-qty').textContent=Array.from(cart.values()).reduce((qty,item)=>qty+item.qty,0);
  }
  function listTotals(summary) {
    const display=value=>summary?money.format(value??0):'—';
    $('list-subtotal').textContent=display(summary?.subtotal);
    $('list-tax').textContent=display(summary?.tax);
    $('list-round').textContent=display(summary?.roundOff);
    $('list-tax-stat').textContent=display(summary?.tax);
  }
  function applyQuote(receipt) {
    for(const line of receipt.items){
      const item=cart.get(line.productId);
      if(item){item.price=Number(line.rate);item.amount=Number(line.total);item.tax=Number(line.tax??0);item.code=line.code;item.name=line.name;item.pricePending=line.pricePending===true;}
    }
    const pending=receipt.items.find(line=>line.pricePending);
    $('quote-error').textContent=pending?'Enter a price above ₹0 for '+pending.name+' before payment.':'';
    rows();total=Number(receipt.summary.total);controls();
    $('subtotal').textContent=money.format(receipt.summary.subtotal);
    $('grand').textContent=money.format(total);
    listTotals(receipt.summary);
    $('tax-rows').innerHTML=(receipt.summary.taxBreakdown||[]).map(t=>'<div class="kb-sum__row"><span>'+esc(t.name)+'</span><span>'+money.format(t.amount)+'</span></div>').join('');
    if(pendingTender&&pendingTender===document.activeElement)openPayment(pendingTender.dataset.kbPayment);
    pendingTender=null;
  }
  let quoteAbort;
  function quote(refreshRows=true) {
    clearTimeout(quoteTimer);
    quoteAbort?.abort();
    const version=++quoteVersion;
    pendingTender=null;offlineQuote=null;
    for(const item of cart.values())item.tax=null;
    total=null;controls();if(refreshRows)rows();
    listTotals(cart.size?null:{});
    $('quote-error').textContent='';
    $('tax-rows').replaceChildren();
    if(feeInput&&!feeInput.validity.valid){$('quote-error').textContent='Enter a valid additional fee.';return;}
    $('grand').textContent=cart.size?(sessionLost?'Sign in to price':'Calculating…'):money.format(0);
    if(!cart.size){
      $('subtotal').textContent=money.format(0);
      if(localOrderId) {
        try { clearStoredOrder();localOrderId=''; }
        catch(error){$('quote-error').textContent=error.message;}
      }
      return;
    }
    $('subtotal').textContent='—';
    if(sessionLost)return;
    const showFailure=error=>{
      pendingTender=null;
      $('grand').textContent='Unavailable';
      $('quote-error').textContent=error.message;
    };
    if(needsLocalOrder()){
      try {
        rememberOrder();
        if(!catalogue)throw Error(workspaceError?'Offline catalogue unavailable. Reconnect to refresh it.':'Reconnect briefly to load this counter’s offline catalogue.');
        offlineQuote=KotOffline.quote(catalogue,cart.values(),salesModeId,taxOn==='Y',workspace.store,feeValue());
        applyQuote(offlineQuote);
      }catch(error){showFailure(error);}
      return;
    }
    quoteTimer=setTimeout(async()=>{
      try {
        quoteAbort=new AbortController();
        const {receipt}=await request('cartReceipt',orderData(),5000,quoteAbort);
        if(version===quoteVersion&&root.isConnected)applyQuote(receipt);
      }catch(error){
        if(version===quoteVersion&&root.isConnected)showFailure(error);
      }
    },100);
  }
  function setEditError(message, input) {
    invalidEdit=input && {id:input.closest('tr').dataset.product,field:input.dataset.kbEdit,value:input.value};
    cartRows.querySelector('[aria-invalid="true"]')?.removeAttribute('aria-invalid');
    if(input)input.setAttribute('aria-invalid','true');
    editError.textContent=message;
    editError.hidden=!message;
  }
  function commitEdit(input, live=false) {
    if(input.readOnly||busy)return false;
    if(input.value===input.defaultValue) {
      if(input.hasAttribute('aria-invalid')){setEditError('');controls();}
      return true;
    }
    const item=cart.get(input.closest('tr').dataset.product);
    const rate=input.dataset.kbEdit==='rate';
    const raw=input.value.trim(), value=Number(raw);
    const decimal=rate?/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/:/^(?:\d+(?:\.\d{0,6})?|\.\d{1,6})$/;
    if(!decimal.test(raw)||value>(rate?10000000:1000000)||(!rate&&value<=0)) {
      setEditError(rate?'Enter a rate from 0 to 10,000,000 with up to two decimal places.':'Enter a positive quantity up to 1,000,000 with up to six decimal places.',input);
      controls();
      return false;
    }
    if(input.hasAttribute('aria-invalid'))setEditError('');
    input.defaultValue=String(value);
    if(!live)input.value=input.defaultValue;
    if(!rate&&item.qty===value){controls();return true;}
    if(rate){item.manualRate=value;item.price=value;}
    else item.qty=value;
    item.amount=null;
    quote(false);
    return true;
  }
  cartRows.addEventListener('change',e=>{
    if(e.target.dataset.kbEdit)commitEdit(e.target);
  });
  cartRows.addEventListener('input',e=>{
    if(e.target.dataset.kbEdit==='qty'&&!e.isComposing)commitEdit(e.target,true);
  });
  cartRows.addEventListener('keydown',e=>{
    const input=e.target, field=input.dataset.kbEdit;
    if(!field||e.isComposing||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey)return;
    const id=input.closest('tr').dataset.product;
    if(e.key==='Escape' && (input.value!==input.defaultValue || input.hasAttribute('aria-invalid'))) {
      e.preventDefault();
      input.value=input.defaultValue;
      if(input.hasAttribute('aria-invalid'))setEditError('');
      controls();input.select();
      return;
    }
    const toQty=field==='rate' && (e.key==='ArrowRight'||e.key==='Enter');
    const toRate=field==='qty' && e.key==='ArrowLeft' && input.selectionStart===0 && input.selectionEnd===0;
    const toSearch=field==='qty' && (e.key==='ArrowDown'||e.key==='Enter');
    if(!toQty&&!toRate&&!toSearch)return;
    e.preventDefault();
    if(e.key==='Enter'&&e.repeat)return;
    if(!commitEdit(input))return;
    if(toSearch)search.focus();
    else focusEditor(editorFor(id,toQty?'qty':'rate'));
  });
  for(const [index,button] of paymentButtons.entries()) {
    button.addEventListener('blur',()=>{if(pendingTender===button)pendingTender=null;});
    button.addEventListener('keydown',e=>{
      if(e.ctrlKey||e.metaKey||e.altKey||e.shiftKey)return;
      if(e.key==='Enter'&&total===null&&!busy&&!invalidEdit&&!$('quote-error').textContent) {
        // A fast cashier may pick the tender while the latest quote is still in flight.
        e.preventDefault();
        pendingTender=button;
      } else if(e.key==='ArrowRight'||e.key==='ArrowLeft') {
        e.preventDefault();
        const step=e.key==='ArrowRight'?1:-1;
        paymentButtons[(index+step+paymentButtons.length)%paymentButtons.length].focus();
      }
    });
  }
  function renderMatches(message=searchMessage) {
    searchMessage=message;
    const term=search.value.trim();
    const showResults=grid||!!term;
    suggestions.hidden=!showResults;
    search.setAttribute('aria-expanded',String(showResults));
    suggestions.classList.toggle('kb-results-grid',grid);
    suggestions.classList.toggle('is-searching',!!term);
    for(const button of root.querySelectorAll('[data-kb-category]')){
      button.setAttribute('aria-pressed',String(button.dataset.kbCategory===(term?'':categoryId)));
    }
    if(!showResults){suggestions.replaceChildren();return;}
    suggestions.innerHTML=(message?'<p class="kb-search-message" role="status">'+esc(message)+'</p>':'')+
      results.map((p,i)=>{
        const price=p.pricePending?'₹0 · Enter price':p.price==null?(p.reason||'No price for this mode'):(grid?cardMoney:money).format(p.price);
        const photo=grid&&p.hasPhoto
          ? '<img class="kg-card-photo" src="'+esc(base+'/productPhoto?'+new URLSearchParams({sessionId:cfg.session,productId:p.id}))+'" alt="" width="72" height="64" loading="lazy" decoding="async" style="object-fit:contain" onerror="this.hidden=true">'
          : '';
        return '<button type="button" class="kb-suggestion'+(i===selected&&(!grid||term||pickedMatch)?' is-active':'')+'" data-result="'+i+'"'+(search.disabled?' disabled':'')+'>'+photo+'<span><strong>'+esc(p.name)+'</strong><small>'+esc(p.code)+(p.stock==null?'':' · Stock: '+esc(p.stock))+'</small></span><span'+(p.price==null||p.pricePending?' class="kg-unpriced" title="'+esc(price)+'"':'')+'>'+esc(price)+'</span></button>';
      }).join('')
      +(hasMore?'<button type="button" class="kb-control" id="kb-more">More matches</button>':'');
  }
  function moveMatch(key, fromCard) {
    if(!results.length||!/^Arrow(Left|Right|Up|Down)$/.test(key))return false;
    const horizontal=key==='ArrowLeft'||key==='ArrowRight';
    if(horizontal&&!grid)return false;
    const step=key==='ArrowLeft'||key==='ArrowUp'?-1:1;
    if(!grid)selected=(selected+step+results.length)%results.length;
    else if(fromCard||pickedMatch||search.value.trim()) {
      const columns=getComputedStyle(suggestions).gridTemplateColumns.split(' ').length;
      const rowStart=selected-selected%columns;
      if(horizontal||results.length<=columns) {
        selected=Math.max(rowStart,Math.min(rowStart+columns-1,results.length-1,selected+step));
      } else if(step<0 ? rowStart>0 : rowStart+columns<results.length) {
        selected=Math.min(results.length-1,selected+step*columns);
      }
    }
    pickedMatch=true;
    suggestions.querySelector('.is-active')?.classList.remove('is-active');
    const active=suggestions.querySelector('[data-result="'+selected+'"]');
    active?.classList.add('is-active');
    if(fromCard)active?.focus({preventScroll:true});
    active?.scrollIntoView({block:'nearest',inline:'nearest'});
    $('match-status').textContent=results[selected].name;
    return true;
  }
  function cancelLookup() {
    clearTimeout(searchTimer);
    searchVersion++;
    searchAbort?.abort();
    pendingLookup=null;
  }
  let searchFromCache=false;
  function resetMatches() {
    searchFromCache=false;
    results=[];selected=0;pickedMatch=false;offset=0;hasMore=false;exactId=null;ambiguous=false;
  }
  async function lookup(append=false) {
    const value=search.value, searching=!!value.trim();
    const category=searching?'':categoryId;
    const offline=disconnected();
    const browseKey=JSON.stringify([salesModeId,category,offline]);
    const pageOffset=append?offset:0;
    const key=JSON.stringify([browseKey,value,pageOffset]);
    if(pendingLookup?.key===key)return pendingLookup.promise;
    cancelLookup();
    if(!append)resetMatches();
    if(!grid&&!searching){renderMatches('');return false;}
    if(!append&&!searching&&browsePage?.key===browseKey&&Date.now()-browsePage.loadedAt<30000){
      ({results,offset,hasMore}=browsePage);
      renderMatches(results.length?'':'No products available.');
      return true;
    }
    if(!append)renderMatches(searching?'Searching…':'Loading products…');
    const version=searchVersion;
    searchAbort=new AbortController();
    const cachedMatches=()=>{
      if(!catalogue)throw Error('Reconnect briefly to load this counter’s offline catalogue.');
      return KotOffline.lookup(catalogue,value,salesModeId,category,pageOffset);
    };
    if(searching)warmWorkspace();
    const preview=catalogue&&searching?cachedMatches():null;
    // Resolve exact codes online to preserve the server's barcode rules. Cached
    // name matches can render immediately and the checkout still obtains a live quote.
    const usePreview=!grid && (append ? searchFromCache : preview?.products.length && !preview.exactId && !preview.ambiguous);
    const fetchMatches=offline ? Promise.resolve().then(cachedMatches)
      : usePreview ? Promise.resolve(preview)
      : request('searchMenu',{term:value,salesModeId,offset:pageOffset,categoryId:category,stockSessionId:cfg.stockSession||'',includePhotos:grid?'Y':''},5000,searchAbort)
        .catch(error=>{if(catalogue&&transportError(error))return cachedMatches();throw error;});
    const promise=fetchMatches
      .then(data=>{
        if(version!==searchVersion||!root.isConnected||search.value!==value)return false;
        if(append){
          const previousIds=new Set(results.map(product=>product.id));
          results=results.concat(data.products.filter(product=>!previousIds.has(product.id)));
        }else{
          searchFromCache=data===preview;
          results=data.products;
          exactId=data.exactId;ambiguous=data.ambiguous;
          if(exactId)selected=Math.max(0,results.findIndex(product=>product.id===exactId));
        }
        offset=pageOffset+40;hasMore=data.hasMore;
        if(!searching)browsePage={key:browseKey,loadedAt:Date.now(),results,offset,hasMore};
        const empty=searching?'No products match your search.':'No products available.';
        renderMatches(ambiguous?'Multiple products use this code. Choose a product from the results.':results.length?'':empty);
        return true;
      }).catch(error=>{
        if(version===searchVersion&&error.name!=='AbortError')renderMatches(error.message);
        return false;
      }).finally(()=>{if(version===searchVersion)pendingLookup=null;});
    pendingLookup={key,promise};
    return promise;
  }
  function clearSearch() {
    clearTimeout(searchTimer);
    $('match-status').textContent='';
    if(grid&&!search.value){
      selected=0;pickedMatch=false;suggestions.querySelector('.is-active')?.classList.remove('is-active');return;
    }
    search.value='';
    lookup();
  }
  function setGridView(next) {
    if(grid===next)return;
    grid=next;
    const panel=$('product-grid');
    root.classList.toggle('kg-grid',grid);
    const feeRow=$('fee-row');
    if(feeRow)(grid?$('grid-summary'):root.querySelector('.kl-summary')).append(feeRow);
    panel.hidden=!grid;
    for(const option of modeOptions)option.setAttribute('aria-pressed',String((option.dataset.kbView==='grid')===grid));
    (grid?panel:search.parentElement).append(suggestions);
    (grid?checkout:summaryStack).append(stats);
    if(!grid||search.value.trim())renderMatches();
    else lookup();
  }
  function updateHeader() {
    $('online').textContent=disconnected()?'Offline':'Online';
    $('online').classList.toggle('is-offline',disconnected());
    const now=new Date();
    $('clock').dateTime=now.toISOString();
    $('clock').textContent=now.toLocaleTimeString('en-US');
  }
  let headerTimer=setInterval(()=>{
    if(!root.isConnected){
      clearInterval(headerTimer);releaseOfflineOrder();
      window.removeEventListener('pagehide',releaseOfflineOrder);
      window.removeEventListener('pageshow',claimOfflineOrder);
    } else updateHeader();
  },1000);
  document.addEventListener('click',function dismissToolbarMenus(e){
    if(!root.isConnected){document.removeEventListener('click',dismissToolbarMenus);return;}
    if(!modesMenu.contains(e.target))modesMenu.open=false;
    if(!waiterMenu.contains(e.target))waiterMenu.open=false;
  });
  function fullscreenElement() {
    return document.fullscreenElement||document.webkitFullscreenElement;
  }
  function syncFullscreen() {
    const active=fullscreenElement()===root;
    const label=active?'Exit fullscreen':'Enter fullscreen';
    $('fullscreen-label').textContent=label;
    $('fullscreen').title=label;
    $('fullscreen').setAttribute('aria-pressed',active);
  }
  async function toggleFullscreen() {
    const status=$('fullscreen-status');
    status.textContent='';
    const active=fullscreenElement()===root;
    const target=active?document:root;
    const method=active?(document.exitFullscreen||document.webkitExitFullscreen):
      (root.requestFullscreen||root.webkitRequestFullscreen);
    if(!method){
      status.textContent='Fullscreen is unavailable in this browser.';
      return;
    }
    try {
      await method.call(target);
      syncFullscreen();
    } catch {
      status.textContent='Fullscreen could not be changed.';
    }
  }
  root.addEventListener('fullscreenchange',syncFullscreen);
  root.addEventListener('webkitfullscreenchange',syncFullscreen);
  function addProduct(item, quantity=1, repaint=true) {
    if(!item||busy||search.disabled)return false;
    if(item.requiresVariant){renderMatches('Search for the variant SKU for '+item.name+'.');return false;}
    if(item.price==null){renderMatches(item.reason||'No price for this sales mode.');return false;}
    if(cart.has(item.id)){
      const row=cart.get(item.id);row.qty+=quantity;row.amount=null;
      if(item.voiceUnit){
        row.qty=Number(row.qty.toFixed(3));row.voiceUnit=item.voiceUnit;
      }
    }
    else cart.set(item.id,{...item,qty:quantity});
    if(repaint){
      clearSearch();quote();
      focusEditor(editorFor(item.id,'qty'));
    }
    return true;
  }
  function choose(index) { addProduct(results[index]); }
  search.addEventListener('zenith:voice-add', event=>{
    const batch=event.detail;
    if(batch.session!==cfg.session||batch.mode!==salesModeId||disconnected()||busy||search.disabled)return;
    const totals=new Map();
    for(const line of batch.lines){
      const total=(totals.get(line.product.id)?.quantity||0)+line.quantity;
      if(total>100000){
        batch.completion={success:false,error:'Reduce the total quantity for '+line.product.name+'.'};
        return;
      }
      totals.set(line.product.id,{...line,quantity:Number(total.toFixed(3))});
    }
    for(const line of totals.values())addProduct({...line.product,voiceUnit:line.unitLabel},line.quantity,false);
    clearSearch();quote();
    batch.completion={success:true};
  });
  feeInput?.addEventListener('input',()=>quote(false));
  search.addEventListener('input',e=>{
    cancelLookup();
    resetMatches();
    $('match-status').textContent='';
    renderMatches(search.value.trim()?'Searching…':'Loading products…');
    if(e.isComposing)return;
    if(!search.value.trim())lookup();
    else searchTimer=setTimeout(()=>lookup(),85);
  });
  search.addEventListener('compositionend',()=>{
    clearTimeout(searchTimer);
    searchTimer=setTimeout(()=>lookup(),85);
  });
  search.addEventListener('keydown',async e=>{
    if(e.isComposing||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey)return;
    const cash=paymentButtons[0];
    if(e.key==='ArrowDown'&&!search.value.trim()&&cash&&!cash.disabled){
      e.preventDefault();
      if(!e.repeat)cash.focus();
      return;
    }
    if(e.key==='ArrowUp'&&!search.value.trim()&&cart.size){
      e.preventDefault();
      focusEditor(cartRows.querySelector('[data-kb-edit="qty"]'));
      return;
    }
    if(moveMatch(e.key,false)){e.preventDefault();return;}
    if(e.repeat)return;
    if(e.key==='Escape'){clearSearch();return;}
    if(e.key===' '&&!search.value&&canPay()){e.preventDefault();openPayment();return;}
    if(e.key!=='Enter'||(!search.value.trim()&&!(grid&&pickedMatch)))return;
    e.preventDefault();clearTimeout(searchTimer);
    const submitted=search.value;
    if(!results.length&&!(await lookup()))return;
    if(search.value!==submitted)return;
    if(ambiguous&&!pickedMatch){renderMatches('Choose a match with the mouse or arrow keys before adding.');return;}
    if(!pickedMatch&&!exactId&&/^\d{8,}$/.test(search.value.trim())){renderMatches('Barcode not found. Check the code or choose a matching product.');return;}
    if(results.length)choose(selected);
  });
  suggestions.addEventListener('keydown',e=>{
    const match=e.target.closest('[data-result]');
    if(!grid||!match||e.isComposing||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey)return;
    if(e.key==='Enter'&&e.repeat){e.preventDefault();return;}
    selected=Number(match.dataset.result);
    if(moveMatch(e.key,true))e.preventDefault();
  });
  suggestions.addEventListener('click',e=>{
    if(e.target.closest('#kb-more')){lookup(true);return;}
    const match=e.target.closest('[data-result]');if(match)choose(Number(match.dataset.result),e.detail===0);
  });

  function openPayment(method='Cash', order=null) {
    const dialog=$('payment');
    if(!dialog||busy||sessionLost||dialog.open||(!order&&!canPay()))return;
    $('payment-form').reset();
    historyTender=order;
    paymentAmount=order?.total??total;
    $('payment-total').textContent='Order total: '+money.format(paymentAmount);
    $('payment-method').value=method;
    dialog.showModal();
    tenderFields(method);
  }
  function tenderFields(method) {
    const dialog=$('payment'), cashSlot=$('cash-slot'), panel=$('other-payment');
    $('payment-error').textContent='';
    $('payment-heading').hidden=$('payment-picker').hidden=Boolean(method);
    $('payment-continue').disabled=!method;
    dialog.dataset.tender=method;
    dialog.setAttribute('aria-labelledby',{
      Cash:'pos-cash-title',Card:'pos-digital-title',UPI:'pos-digital-title',
      Split:'pos-split-title',Credit:'pos-credit-title'
    }[method]||'kb-payment-title');
    cashSlot.replaceChildren();
    panel.replaceChildren();
    if(method==='Cash'){
      cashSlot.innerHTML=PosTillDialogs.cashMarkup(paymentAmount,true);
      const input=cashSlot.querySelector('.pos-cash-input');
      input.id='kb-cash';cashSlot.querySelector('label').htmlFor=input.id;
      input.addEventListener('input',()=>PosTillDialogs.updateCash(cashSlot,paymentAmount));
      input.focus();
    }else if(method==='Card'||method==='UPI'){
      panel.innerHTML=PosTillDialogs.digitalMarkup(method,paymentAmount);
      panel.querySelector('#posPayConfCancel').id='kb-payment-close';
      const confirm=panel.querySelector('#posPayConfOk');
      if(method==='Card')confirm.parentElement.insertAdjacentHTML('beforebegin',
        '<label class="kb-payment-reference">Reference number (optional)<input name="referenceNumber" type="text" maxlength="80"></label>');
      confirm.type='submit';
      confirm.focus();
    }else if(method==='Split'){
      panel.innerHTML=PosTillDialogs.splitMarkup(paymentAmount);
      panel.querySelector('.pos-split-cancel').id='kb-payment-close';
      for(const input of panel.querySelectorAll('input[type=number]')){
        input.step='0.01';
        input.inputMode='decimal';
      }
      for(const input of panel.querySelectorAll('input[type=text]'))input.maxLength=80;
      PosTillDialogs.bindSplit(panel.querySelector('.pos-split-panel'),paymentAmount,{exact:true,minMethods:2});
      panel.querySelector('[name=cashAmount]').focus();
    }else if(method==='Credit'){
      panel.innerHTML=PosTillDialogs.creditMarkup();
      setupCreditTender(panel);
    }else{
      $('payment-method').focus();
    }
    const save=dialog.querySelector('#kb-cash-slot .pos-cash-confirm, #kb-other-payment button[type=submit]');
    if(save){
      const print=document.createElement('button');
      print.type='submit';
      print.className='kb-control';
      print.dataset.receiptPrint='true';
      print.textContent='Save & print';
      save.insertAdjacentElement('afterend',print);
      // Both buttons confirm the payment, so an incomplete cash or split amount must disable both.
      const match=()=>{print.disabled=save.disabled;};
      match();
      new MutationObserver(match).observe(save,{attributes:true,attributeFilter:['disabled']});
    }
  }
  function setupCreditTender(panel) {
    const field=id=>panel.querySelector('#credit-'+id);
    const name=field('name'), phone=field('phone'), add=field('add-customer'), upfront=field('upfront');
    const days=field('days'), results=field('cust-results'), confirm=field('confirm');
    const attached=historyTender?historyTender.customer:customer;
    const chosen=Object.assign(document.createElement('input'),{type:'hidden',name:'creditCustomerPartyId'});
    panel.append(chosen);
    Object.assign(name,{name:'customerName',required:true,maxLength:80,value:attached?.id?attached.name:''});
    Object.assign(phone,{name:'customerPhone',required:true,maxLength:20,value:attached?.id?attached.phone||'':''});
    Object.assign(upfront,{name:'upfrontAmount',required:true,max:String(paymentAmount)});
    field('upfront-method').name='upfrontMethod';
    days.name='creditDays';
    days.value=attached?.creditDays??'';
    field('terms-reason').name='termsReason';
    field('cancel').id='kb-payment-close';
    confirm.type='submit';
    name.readOnly=add.disabled=Boolean(attached?.id);
    phone.readOnly=Boolean(attached?.id&&phone.value);
    let searchTimer, searchAbort;
    const hideResults=()=>{
      clearTimeout(searchTimer);
      searchAbort?.abort();
      results.replaceChildren();
      results.style.display='none';
    };
    const update=()=>{
      const value=upfront.valueAsNumber, enteredDays=days.valueAsNumber;
      const {creditDate,creditZone}=$('payment-form').dataset;
      const date=new Date(creditDate+'T00:00:00Z');
      field('due-preview').textContent=upfront.validity.valid
        ? 'Balance after this payment: '+money.format(paymentAmount-value)
        : 'Enter an amount from ₹0 to the remaining bill balance.';
      if(days.validity.valid&&Number.isInteger(enteredDays)&&Number.isFinite(date.valueOf())){
        date.setUTCDate(date.getUTCDate()+enteredDays);
        field('date-preview').textContent='Due through '+date.toISOString().slice(0,10)+' ('+creditZone+').';
      }else field('date-preview').textContent='Choose the customer’s calendar-day term before completing.';
    };
    const pick=match=>{
      chosen.value=match.id;
      name.value=match.name;
      phone.value=match.phone||'';
      days.value=match.creditDays??'';
      hideResults();
      update();
      (phone.value?upfront:phone).focus();
    };
    const searchSaved=async term=>{
      const controller=new AbortController();
      searchAbort=controller;
      try{
        const {customers}=disconnected()?{customers:offlineCustomers(term)}:
          await request('searchKotCustomers',{term},5000,controller);
        if(controller.signal.aborted||!name.isConnected||!$('payment').open)return;
        for(const match of customers){
          const button=document.createElement('button');
          button.type='button';
          button.className='kb-credit-customer';
          button.textContent=match.name+(match.phone?' · '+match.phone:'');
          button.addEventListener('click',()=>pick(match));
          results.append(button);
        }
        if(!customers.length)results.textContent='No saved customer found. Use Add customer below.';
        results.style.display='block';
      }catch(error){
        if(!controller.signal.aborted&&name.isConnected&&$('payment').open)$('payment-error').textContent=error.message;
      }
    };
    name.addEventListener('input',()=>{
      chosen.value='';
      days.value='';
      hideResults();
      update();
      const term=name.value.trim();
      if(term)searchTimer=setTimeout(()=>searchSaved(term),180);
    });
    phone.addEventListener('input',()=>{
      if(chosen.value)days.value='';
      chosen.value='';
      update();
    });
    add.addEventListener('click',()=>{
      chosen.value='';
      days.value='';
      hideResults();
      update();
      (name.value.trim()?phone:name).focus();
    });
    upfront.addEventListener('input',update);
    days.addEventListener('input',update);
    update();
    (name.readOnly?(phone.readOnly?upfront:phone):name).focus();
  }
  async function openSessionClose() {
    if(!$('close-session')||busy||sessionLost||document.getElementById('posCloseSessionOverlay'))return;
    updatePendingSales();
    if(disconnected()||pendingSales)return;
    busy=true;controls();
    try {
      const {summary}=await request('sessionDrawer',{});
      PosTillDialogs.openClose({sessionId:cfg.session,summary,
        warning:cfg.kotModule==='kot'?'Unpaid held bills and unsent items for this counter session will be discarded.':
          cart.size && (!draftId||savedFingerprint!==JSON.stringify(orderData()))?'Unsent items will be discarded when this session closes. Cancel to hold the order first.':'',
        close:closingCash=>request('sessionDrawer',{drawerAction:'close',closingCash}),
        onClosed:()=>{
          if(deviceDrafts) {
            try {
              for(const draft of deviceDrafts.list())
                if(!draft.order.sessionId||draft.order.sessionId===cfg.session)deviceDrafts.remove(draft.id);
              if(localOrderId)clearStoredOrder();
            } catch(error) { console.warn('Could not clear device drafts for the closed counter.',error); }
          }
          location.assign(base+'?chooseTerminal=Y');
        }});
    } catch(error){ $('order-status').textContent=error.message; }
    finally{busy=false;controls();}
  }
  function savedPrinter() {
    try { return localStorage.getItem('kotPrinter')||localStorage.getItem('posPrinter')||''; } catch { return ''; }
  }
  let browserPrintRetry, printerSetupNeeded=false;
  function clearPrintFeedback() {
    browserPrintRetry=null;
    printerSetupNeeded=false;
    $('print-error').textContent='';
    $('print-recovery').hidden=true;
    $('printer-field').hidden=true;
  }
  async function chooseQzPrinter() {
    if(busy||disconnected())return;
    busy=true;updatePrintOptions();
    const error=$('print-error'), list=$('printer-list');
    error.textContent='';
    try {
      const client=await window.PosQzPrint.connect();
      const printers=await client.printers.find();
      if(!printers?.length)throw Error('No printers found. Check the printer and its driver.');
      list.replaceChildren(new Option('Choose a printer',''),...[].concat(printers).map(name=>new Option(name,name)));
      list.value=savedPrinter();
      if(list.selectedIndex<0)list.selectedIndex=0;
      $('printer-field').hidden=false;
    } catch(errorDetail) { error.textContent=errorDetail.message||String(errorDetail); }
    finally { busy=false;updatePrintOptions(); }
    if(!$('printer-field').hidden)list.focus();
  }
  async function showTodaySales() {
    const dialog=$('sales-preview'), print=$('sales-print'), label=$('sales-print-label');
    const meta=$('sales-meta'), status=$('sales-status'), errorOutput=$('sales-error');
    const productTable=$('sales-table'), waiterTable=$('sales-waiters'), views=$('sales-views');
    const summary=$('sales-summary'), returnNote=$('sales-return-note');
    if(dialog.open)return;
    const controller=new AbortController();
    let closed=false;
    const isOpen=()=>root.isConnected&&dialog.open&&!closed;
    dialog.addEventListener('close',()=>{closed=true;controller.abort();},{once:true});
    const showError=message=>{
      errorOutput.textContent=message;
      errorOutput.hidden=!message;
    };
    let browserOnly=!window.PosQzPrint;
    label.textContent='Print report';
    print.disabled=true;
    print.onclick=null;
    views.onclick=null;
    meta.hidden=productTable.hidden=waiterTable.hidden=views.hidden=summary.hidden=returnNote.hidden=true;
    showError('');
    status.textContent='Loading today’s sales…';
    dialog.showModal();
    try {
      if(disconnected())throw Error('Reconnect to view today’s sales.');
      const {report}=await request('todaySales',{},undefined,controller);
      if(!isOpen())return;
      meta.textContent=[report.store?.name,report.terminal,report.date,
        report.operatorOnly?'Cashier sales':null,
        'Completed bills: '+report.billCount,report.returnCount?'Returns: '+report.returnCount:null].filter(Boolean).join(' · ');
      meta.hidden=false;
      const hasSales=!!(report.billCount||report.returnCount);
      const qty=new Intl.NumberFormat('en-IN',{maximumFractionDigits:6});
      let selectedView='product';
      const showView=view=>{
        selectedView=view;
        productTable.hidden=!hasSales||view!=='product';
        waiterTable.hidden=!hasSales||view!=='waiter';
        for(const button of views.querySelectorAll('[data-sales-view]'))
          button.setAttribute('aria-pressed',String(button.dataset.salesView===view));
      };
      views.onclick=event=>{
        const button=event.target.closest('[data-sales-view]');
        if(button)showView(button.dataset.salesView);
      };
      $('sales-bill-count').textContent=qty.format(report.billCount);
      $('sales-item-count').textContent=qty.format(report.itemCount);
      $('sales-quantity').textContent=qty.format(report.qty);
      $('sales-amount').textContent=money.format(report.total);
      summary.hidden=views.hidden=false;
      returnNote.hidden=!report.returnCount;
      showView(selectedView);
      if(!hasSales) {
        status.textContent='No completed sales or returns for today.';
        return;
      }
      const row=(name,count,amount)=>'<tr><th scope="row" dir="auto">'+esc(name)+'</th><td>'+
        (count==null?'':qty.format(count))+'</td><td>'+money.format(amount)+'</td></tr>';
      $('sales-products').innerHTML=(report.products||[]).map(item=>row(item.name,item.qty,item.net)).join('')||
        '<tr><td colspan="3">No product lines for today.</td></tr>';
      $('sales-totals').innerHTML=KitchenPrint.salesTotals(report).map(values=>row(...values)).join('')+row('Grand total',null,report.total);
      const waiterRow=(item,avatar=false)=>{
        const initials=avatar?item.name.trim().split(/\s+/u).slice(0,2)
          .map(part=>Array.from(part)[0]).join('').toLocaleUpperCase('en-IN'):'';
        const badge=avatar?'<span class="kb-sales-avatar" aria-hidden="true">'+esc(initials)+'</span>':'';
        return '<tr><th scope="row"><span class="kb-sales-name">'+badge+'<bdi>'+esc(item.name)+
          '</bdi></span></th><td>'+qty.format(item.bills)+'</td><td>'+qty.format(item.items)+'</td><td>'+
          qty.format(item.qty)+'</td><td>'+money.format(item.sales)+'</td></tr>';
      };
      $('sales-waiter-rows').innerHTML=(report.waiters||[]).map(item=>waiterRow(item,true)).join('')||
        '<tr><td colspan="5">No waiter sales for today.</td></tr>';
      $('sales-waiter-total').innerHTML=waiterRow({name:'Total',bills:report.billCount,items:report.itemCount,
        qty:report.qty,sales:report.total});
      status.textContent='';
      print.disabled=false;
      print.onclick=async()=>{
        if(!isOpen()||print.disabled)return;
        print.disabled=true;
        status.textContent='';
        showError('');
        let popup;
        try {
          const html=KitchenPrint.salesHtml(report,selectedView);
          if(browserOnly||disconnected()) {
            popup=KitchenPrint.open();
            await KitchenPrint.browserPrint(popup,html,{closeAfterPrint:true});
            if(isOpen())status.textContent='Browser print requested.';
            return;
          }
          const printer=await window.PosQzPrint.connect()
            .then(client=>savedPrinter()||client.printers.getDefault()).catch(()=>null);
          if(!isOpen())return;
          if(!printer) {
            // Opening a browser print window after probing QZ needs a fresh click.
            browserOnly=true;
            label.textContent='Print in browser';
            status.textContent='QZ Tray or its default printer is unavailable. You can print in the browser.';
            return;
          }
          await window.PosQzPrint.printHtml(printer,html);
          if(isOpen())status.textContent='Today’s sales report sent to the printer.';
        } catch(error) {
          if(popup&&!popup.closed)popup.close();
          if(isOpen())showError(error.message||'Today’s sales report could not be printed.');
        } finally { if(isOpen())print.disabled=false; }
      };
    } catch(error) {
      if(isOpen()) {
        status.textContent='';
        showError(error.message||'Today’s sales could not be loaded.');
      }
    }
  }
  async function printChoice(kind,row=historyPrintRow,{browserOnly=false,reservedWindow=null}={}) {
    const queued=row?.dataset.kbLocalSale?device?.queue().find(entry=>entry.sale.offlineId===row.dataset.kbLocalSale):row?null:localReceipt;
    const kotId=row?.dataset.kotId||completedKotId;
    if(busy||(!kotId&&!queued))return;
    const chooser=$('print-choice');
    const detailStatus=row&&$('history-detail')?.open?$('history-detail-message'):null;
    const closeOnSelection=chooser.open&&chooser.classList.contains('kb-reprint');
    const errorOutput=chooser.open&&!closeOnSelection?$('print-error'):(detailStatus||$('history-error'));
    const pending=chooser.open?browserPrintRetry:null;
    if(pending?.ticketSent&&kind!=='bill')return;
    const previousWarning=pending?.previousWarning||'';
    if(chooser.open)clearPrintFeedback();
    errorOutput.textContent='';
    let printer, printWindow=reservedWindow, acknowledgement, ticketSent=Boolean(pending?.ticketSent), retryBrowser=false, printLabel;
    try {
      busy=true;
      if(closeOnSelection)chooser.close();
      controls();
      for(const button of root.querySelectorAll('[data-kb-print]'))button.disabled=true;
      if(!browserOnly&&!disconnected()&&window.PosQzPrint){
        // Until the connection and printer are resolved, no job has been submitted.
        let client;
        try {
          client=await window.PosQzPrint.connect();
        } catch { /* Use browser printing when QZ is unreachable. */ }
        if(client){
          printer=savedPrinter();
          if(!printer){
            try { printer=await client.printers.getDefault(); } catch { /* The cashier can choose a printer. */ }
          }
          if(!printer){
            if(row&&!chooser.open)openReprint(row);
            printerSetupNeeded=true;
            if(pending){
              browserPrintRetry=pending;
              $('print-recovery').hidden=false;
            }
            $('print-error').textContent='Choose a QZ printer, then try printing again.';
            return;
          }
        }
      }
      if(!printer){
        retryBrowser=true;
        printWindow=printWindow||KitchenPrint.open();
        retryBrowser=false;
      }
      if(kind==='kot'||kind==='both') {
        const record=queued?.receipt||(await request('printRecord',{kotId,kind:'kot'})).record;
        const html=KitchenPrint.kotHtml(record);
        if(printer){
          retryBrowser=true;
          await window.PosQzPrint.printHtml(printer,html);
          retryBrowser=false;
        }
        else await KitchenPrint.browserPrint(printWindow,html,kind==='both'?{nextLabel:'Print customer bill'}:{closeAfterPrint:true});
        ticketSent=true;
        printLabel=queued?'KOT':'KOT '+record.number;
        if(kind==='kot')printWindow=null;
        if(!queued) {
          acknowledgement=request('ackKotPrint',{kotId},8000)
            .then(()=>'',()=>' The kitchen print count could not be updated.');
        }
      }
      if(kind==='bill'||kind==='both') {
        const record=queued?.receipt||(await request('printRecord',{kotId,kind:row?.dataset.billed==='false'?'orderBill':'bill'})).record;
        if(printer){
          if(printWindow&&!printWindow.closed)printWindow.close();
          const html=KitchenPrint.customerHtml(record);
          retryBrowser=true;
          await window.PosQzPrint.printHtml(printer,html);
          retryBrowser=false;
        }
        else await KitchenPrint.customer(printWindow,record,{closeAfterPrint:true});
        printWindow=null;
        printLabel=queued?'Bill':record.bill?.number?'BILL-'+record.bill.number:'Bill';
      }
      const warning=previousWarning+((await acknowledgement)||'');
      const message=printer?'Print request sent to QZ Tray.':'Print request opened.';
      if(row) {
        const status=detailStatus||$('history-print-status');
        status.textContent=message+warning;
      } else if(warning) $('order-status').textContent+=warning;
      if(chooser.open)chooser.close();
      showBillingNotice('🖨 '+printLabel+(kind==='both'?' + KOT':'')+
        (printer?' sent to printer  ✔':' — browser print requested'),true);
    } catch(error) {
      const reason=error.message||String(error);
      const warning=previousWarning+((await acknowledgement)||'');
      if(retryBrowser||(ticketSent&&kind!=='kot')){
        if(row&&!chooser.open)openReprint(row);
        browserPrintRetry={kind:ticketSent?'bill':kind,row,ticketSent,previousWarning:warning};
        printerSetupNeeded=Boolean(printer);
        $('print-error').textContent=(ticketSent?'Kitchen ticket sent. ':'')+
          (printer?'QZ Tray did not confirm printing. Check the printer before retrying. ':'')+reason+warning;
        $('print-recovery').hidden=false;
      }else{
        errorOutput.textContent=reason+warning;
      }
    } finally {
      if(printWindow&&!printWindow.closed)printWindow.close();
      busy=false;controls();
      updatePrintOptions();
      if(chooser.open&&browserPrintRetry)$('print-browser').focus();
      else if(chooser.open&&printerSetupNeeded)$('printer-setup').focus();
      else if(chooser.open&&(row||chooser.classList.contains('kb-payment-complete'))&&
        (document.activeElement===chooser||!chooser.contains(document.activeElement))){
        chooser.querySelector('[data-kb-print="'+kind+'"]:enabled')?.focus();
      }
    }
  }
  let billingNotice;
  function showBillingNotice(message,banner=false,held=false) {
    billingNotice?.remove();
    const notice=document.createElement('div');
    billingNotice=notice;
    notice.className=banner?'kb-print-banner':held?'kb-sale-toast kb-held-toast':'kb-sale-toast';
    notice.setAttribute('role','status');
    notice.textContent=message;
    const dialog=$('print-choice');
    (dialog?.open?dialog:root).append(notice);
    if(typeof notice.showPopover==='function'){
      notice.setAttribute('popover','manual');
      notice.showPopover();
    }
    setTimeout(()=>notice.remove(),3500);
  }
  const heldOrderData=()=>({...orderData(),billingView:grid?'grid':'list'});
  async function saveHeldCart() {
    if(needsLocalOrder()){
      requireOfflineOwner();
      if(cart.size>100)throw Error('Hold orders with up to 100 product lines.');
      deviceDrafts.save({...heldOrderData(),sessionId:cfg.session,draftId,draftRevision,customer,localOrderId,total});
      return;
    }
    await request('saveDraft',{...heldOrderData(),existingDraftId:draftId,wantJson:'Y'});
    serverHeldCount++;
  }
  function setDraftUrl(id) {
    const params=new URLSearchParams(location.search);
    if(id)params.set('loadDraft',id);
    else params.delete('loadDraft');
    const query=params.toString();
    window.history.replaceState(window.history.state,'',location.pathname+(query?'?'+query:'')+location.hash);
  }
  async function holdOrder() {
    if(!hasCartQuote())return;
    busy=true;controls();
    const status=$('order-status');
    try {
      await saveHeldCart();
      resetOrder();
      refreshOpenHistory(true);
      status.textContent='';
      showBillingNotice('Bill held',false,true);
      search.focus();
    } catch(error) {
      status.textContent=error.message;
    } finally {
      busy=false;controls();syncDeviceOrders();
    }
  }
  function enqueueOrder(operation, payment={}, savedOrder) {
    requireOfflineOwner();
    const {paymentMethod,referenceNumber}=payment;
    const source=savedOrder?.ticket.sale;
    const billTotal=source?.total??total;
    const mode=source?.mode??salesModeId;
    let payments=[], change=0;
    const chosen=source?{...source.customer}:{partyId:customer.id||null,name:customer.name||'',phone:customer.phone||''};
    if(operation==='checkout') {
      if(!(billTotal>0))throw Error('Reconnect to confirm an order with no amount due.');
      const rule=workspace?.rules?.find(rule=>rule.mode===mode);
      if(rule?.customer&&!chosen.partyId)throw Error('Select a customer for this sales mode.');
      if(billTotal<Number(rule?.minimum||0))throw Error('This sales mode requires a minimum order of '+money.format(rule.minimum)+'.');
      if(paymentMethod==='Credit') {
        chosen.name||=payment.customerName?.trim();
        chosen.phone||=payment.customerPhone?.trim();
        if(!chosen.name||!chosen.phone)throw Error('Choose a saved customer or enter the customer name and phone.');
        if(!/^\d{10,15}$/.test(chosen.phone.replace(/\D/g,'')))
          throw Error('Enter a valid customer phone number (10 to 15 digits).');
        const upfront=Number(payment.upfrontAmount||0);
        if(!Number.isFinite(upfront)||upfront<0||upfront>billTotal||
            (upfront>0&&!['Cash','Card','UPI'].includes(payment.upfrontMethod)))
          throw Error('Enter a valid upfront payment for this bill.');
        if(upfront>0)payments=[{method:payment.upfrontMethod,amount:upfront}];
      } else if(paymentMethod==='Split') {
        payments=['Cash','Card','UPI'].map(method=>({method,amount:Number(payment[method.toLowerCase()+'Amount']||0)}));
        if(payments.some(({amount})=>!Number.isFinite(amount)||amount<0)||payments.filter(({amount})=>amount>0).length<2||
            KotOffline.roundMoney(payments.reduce((sum,p)=>sum+p.amount,0))!==billTotal)
          throw Error('Enter at least two payments that add up to the bill total.');
        payments=payments.filter(({amount})=>amount>0);
      } else if(paymentMethod==='Cash') {
        payments=[{method:'Cash',amount:Number(payment.cashAmount)}];
        if(!Number.isFinite(payments[0].amount)||payments[0].amount<billTotal)throw Error('Cash received must cover the bill total.');
        change=KotOffline.roundMoney(payments[0].amount-billTotal);
      } else if(paymentMethod==='Card'||paymentMethod==='UPI') payments=[{method:paymentMethod,amount:billTotal}];
      else throw Error('Choose a payment method.');
    }
    const data=source||orderData(), quote=savedOrder?.ticket.receipt??offlineQuote, ts=new Date().toISOString();
    if(quote.items.some(item=>item.pricePending))throw Error('Enter a price above ₹0 for each unpriced product before continuing.');
    if(quote.items.length>100)throw Error('Offline orders can contain up to 100 product lines.');
    const {session,terminal,org,user}=cfg;
    const sale={version:2,operation,offlineId:source?crypto.randomUUID():localOrderId,sessionId:session,terminalId:terminal,
      organizationPartyId:org,userId:user,ts,facilityId:source?.facilityId??workspace.facilityId,
      orderType:data.orderType,tableId:data.tableId,waiterId:data.waiterId,notes:data.notes,
      taxOn:data.taxOn,additionalFee:quote.summary.additionalFee||0,total:quote.summary.total,taxAmount:quote.summary.tax,paymentMethod,payments,change,referenceNumber,
      ...(paymentMethod==='Split'?{cardRef:payment.cardRef,upiRef:payment.upiRef}:{}),
      ...(paymentMethod==='Credit'?{creditCustomerPartyId:payment.creditCustomerPartyId,
        creditDays:payment.creditDays||null,termsReason:payment.termsReason}:{}),
      customer:chosen,mode,
      items:source?.items??quote.items.map(line=>({productId:line.productId,qty:line.qty,price:line.rate,mode,
        discount:line.percent,manualPrice:line.manualPrice})),
      ...(source?{sourceOfflineId:source.offlineId,kotId:savedOrder.kotId}
        :draftId?{kotId:draftId,sourceRevision:draftRevision}:{})};
    const receipt={...quote,preview:operation==='send',
      store:{...quote.store,showLogo:'N',headerText:'OFFLINE · PENDING SYNC',
        showPaymentDetails:'N'},
      bill:{number:sale.offlineId,date:new Date(ts).toLocaleString('en-IN'),orderType:data.orderType,
        customer:chosen.name||'Walk-In Customer',customerPhone:chosen.phone,
        table:tableLabels[data.tableId]||''},
      items:source?quote.items:quote.items.map(item=>({...item,name:item.printName||item.name})),
      payments,change,isCredit:paymentMethod==='Credit',
      outstanding:paymentMethod==='Credit'?KotOffline.roundMoney(billTotal-(payments[0]?.amount||0)):0,
      notes:data.notes};
    if(operation==='checkout'&&workspace.receiptOptions){
      receipt.options=workspace.receiptOptions[receipt.isCredit?'credit':'normal'];
      receipt.bill.numbers={offline:true};
    }
    const existing=device.queue().some(({sale:entry})=>entry.offlineId===sale.offlineId||
      (entry.operation==='checkout'&&((sale.sourceOfflineId&&entry.sourceOfflineId===sale.sourceOfflineId)||
        (sale.kotId&&entry.kotId===sale.kotId))));
    if(existing)throw Error('This order is already saved. Find it in History.');
    const row={sale,receipt};
    device.enqueue(row);
    pendingSales=true;
    return row;
  }
  async function pay(e) {
    e.preventDefault();

    const existingOrder=historyTender;
    if(!existingOrder&&unconfirmedOrder)return;
    const confirmedTotal=paymentAmount;
    if(busy||sessionLost||!$('payment-method').value||confirmedTotal===null||(!existingOrder&&total!==confirmedTotal))return;
    const form=e.currentTarget, method=$('payment-method').value, cash=method==='Cash';
    const submit=e.submitter||form.querySelector('[type=submit]');
    if(!submit)return;
    if(cash&&!PosTillDialogs.updateCash($('cash-slot'),confirmedTotal))return;
    if(method==='Split'&&!PosTillDialogs.updateSplit($('other-payment').querySelector('.pos-split-panel'),confirmedTotal,{exact:true,minMethods:2}))return;
    if(method==='Credit'){
      const phone=form.elements.customerPhone;
      if(!/^\d{10,15}$/.test(phone.value.replace(/\D/g,''))){
        $('payment-error').textContent='Enter a valid customer phone number (10 to 15 digits).';
        phone.focus();
        return;
      }
    }
    const payment=Object.fromEntries(new FormData(form)), data=orderData(), fingerprint=JSON.stringify(data);
    const printAfterSave=submit.dataset.receiptPrint==='true';
    let reservedWindow;
    if(printAfterSave){
      try { reservedWindow=KitchenPrint.open(); }
      catch { /* A confirmed bill can still be printed from the existing recovery dialog. */ }
    }
    const actions=Array.from(form.querySelectorAll('button:enabled'));
    let bill;
    busy=true;controls();actions.forEach(button=>button.disabled=true);$('payment-error').textContent='';
    try{
      if(existingOrder?.ticket||(needsLocalOrder()&&!existingOrder)) {
        if(!existingOrder?.ticket&&!offlineQuote)throw Error('Recheck the offline order before taking payment.');
        const queued=enqueueOrder('checkout',payment,existingOrder);
        bill={changeAmount:queued.sale.change,local:queued};
      }else {
        if(!existingOrder&&(!draftId||fingerprint!==savedFingerprint)){
          const saved=await request('saveDraft',{...data,existingDraftId:draftId,wantJson:'Y'});
          draftId=saved.kotId;
          draftRevision=saved.sourceRevision||'';
          if(Number(saved.total)!==confirmedTotal){
            savedFingerprint='';
            $('payment').close();quote();
            $('order-status').textContent='The order total changed. Review it before taking payment.';return;
          }
          savedFingerprint=fingerprint;
        }
        bill=await request('checkoutKot',{...payment,kotId:existingOrder?.id||draftId,confirmedTotal});
      }
    }catch(error){
      $('payment-error').textContent=error.message;
    }finally{
      if(!bill&&reservedWindow&&!reservedWindow.closed)reservedWindow.close();
      busy=false;controls();actions.forEach(button=>button.disabled=false);
      if(!bill&&$('payment').open&&!sessionLost&&!unconfirmedOrder){
        if(cash)PosTillDialogs.updateCash($('cash-slot'),confirmedTotal);
        if(method==='Split')PosTillDialogs.updateSplit($('other-payment').querySelector('.pos-split-panel'),confirmedTotal,{exact:true,minMethods:2});
        if(!submit.disabled)submit.focus();
      }
    }
    if(!bill)return;
    billVersion++;
    completedKotId=bill.kotId||'';
    localReceipt=bill.local||null;
    refreshOpenHistory();
    browsePage=null;
    $('list-last-bill').textContent=bill.billNumber;
    const headerLastBill=$('header-last-bill'), headerTodayBills=$('header-today-bills');
    if(!bill.local&&headerLastBill&&headerLastBill.textContent!==bill.billNumber){
      headerLastBill.textContent=bill.billNumber;
      if(headerTodayBills)headerTodayBills.textContent=Number(headerTodayBills.textContent)+1;
    }
    $('list-last-amount').textContent=$('list-last-stat').textContent=money.format(confirmedTotal);
    const lastBill=$('list-last-bill');
    if(bill.local){
      lastBill.dataset.offlineId=bill.local.sale.offlineId;
      lastBill.textContent='Pending sync';
    }else delete lastBill.dataset.offlineId;
    $('payment').close();
    if(!existingOrder)resetOrder();
    const change=Number(bill.changeAmount)>0?' Change given: '+money.format(bill.changeAmount)+'.':'';
    const notice=bill.local?pendingBillNotice:'Bill '+bill.billNumber+' is saved.';
    $('order-status').textContent=bill.local?notice+change:'';
    $('print-summary').textContent=notice+change+' Choose a print option.';
    historyPrintRow=null;
    $('print-title').textContent='Payment Complete';
    clearPrintFeedback();
    updatePrintOptions();
    setPrintChoiceLayout('payment');
    $('print-choice').showModal();
    $('print-choice').querySelector('[data-kb-print="bill"]').focus();
    if(!bill.local){
      const tender=method==='Split'
        ? ['Cash','Card','UPI'].filter(name=>Number(payment[name.toLowerCase()+'Amount'])>0)
          .map(name=>cardMoney.format(Number(payment[name.toLowerCase()+'Amount']))+' '+name).join(' + ')
        : cardMoney.format(confirmedTotal)+' '+method.toUpperCase();
      showBillingNotice('✔ Sale Complete — '+bill.billNumber+' — '+tender+change);
    }
    if(printAfterSave)await printChoice('bill',null,{reservedWindow});
    if(bill.local)syncDeviceOrders();
  }

  const history=$('history'), historyDetail=$('history-detail'), historyEdit=$('history-edit');
  const historyRevision=$('history-revision');
  let activeHistoryRow, editingBill, editSearchTimer, editSearchVersion=0, savingBill=false;
  const historyDate=$('history-date'), historyWaiter=$('history-waiter'), waiterSummary=$('history-waiter-summary');
  const historyDateFormat=new Intl.DateTimeFormat('sv-SE',{timeZone:historyDate.dataset.timeZone,year:'numeric',month:'2-digit',day:'2-digit'});
  const selectedHistoryDay=()=>historyDate.value||historyDateFormat.format();
  let historyDay=$('history-rows').dataset.kbHistoryDay;
  let historyWaiterKey=$('history-rows').dataset.kbHistoryWaiter||'';
  const historyRows=()=>Array.from($('history-rows').children).filter(row=>!row.hidden);
  function selectHistoryRow(row, focus=false){
    activeHistoryRow?.classList.remove('is-current');
    activeHistoryRow=row;
    row?.classList.add('is-current');
    if(focus&&row){
      row.querySelector('[data-kb-history-detail]').focus({preventScroll:true});
      row.scrollIntoView({block:'nearest'});
    }
  }
  function filterHistory(focus=false){
    const host=$('history-rows');
    const fresh=loadedHistoryVersion===historyVersion, waiterKey=historyWaiter?.value||'';
    if(waiterSummary)waiterSummary.hidden=!waiterKey||!fresh||disconnected();
    host.hidden=!fresh&&!host.querySelector('[data-kb-device-row]');
    if(host.hidden){
      $('history-count').textContent='';
      return;
    }
    const term=$('history-search').value.trim().toLowerCase();
    const status=$('history-status').value, date=selectedHistoryDay();
    for(const order of $('history-rows').children){
      const row=order.dataset, local=order.hasAttribute('data-kb-device-row');
      const matchesStatus=!status||(status==='billed'?order.dataset.billed==='true':order.dataset.kotGroup===status);
      const matchesDay=waiterKey&&!local
        ? row.billedDay===date||(status!=='billed'&&row.takenDay===date)
        : row.orderDate===date;
      const text=(order.textContent+' '+row.search).toLowerCase();
      order.hidden=(!local&&!fresh)||!matchesStatus||!matchesDay||
        Boolean(waiterKey&&row.kotWaiter!==waiterKey)||Boolean(term&&!text.includes(term));
    }
    const rows=historyRows();
    const billed=rows.filter(row=>row.dataset.billed==='true'), counts=[];
    if(billed.length)counts.push(billed.length+' bill'+(billed.length===1?'':'s'));
    if(rows.length>billed.length)counts.push((rows.length-billed.length)+' KOT'+(rows.length-billed.length===1?'':'s'));
    $('history-count').textContent=counts.length?counts.join(' · ')+' found':'No matching bills or KOTs.';
    selectHistoryRow(rows.includes(activeHistoryRow)?activeHistoryRow:rows[0],focus);
  }
  function renderLocalHistory() {
    if(!device)return;
    const host=$('history-rows');
    host.querySelectorAll('[data-kb-device-row]').forEach(row=>row.remove());
    try {
      const entries=device.queue().filter(row=>row.sale.sessionId===cfg.session);
      const paidTickets=new Set(entries.map(({sale})=>sale.sourceOfflineId).filter(Boolean));
      const records=entries.filter(({sale})=>!paidTickets.has(sale.offlineId)).map(({sale,receipt,error})=>({
        id:sale.offlineId,date:sale.ts,total:sale.total,name:receipt.bill.customer,items:receipt.items.length,
        waiterId:sale.waiterId||receipt.bill.waiterId,
        group:sale.operation==='send'?'active':'billed',label:sale.operation==='send'?'Pending kitchen ticket':'Pending bill',
        note:error?'Needs review: '+error:'Pending sync',
      })).concat(deviceDrafts.list().map(draft=>({id:draft.id,date:draft.savedAt,
        items:draft.lines,total:draft.order.total,group:'draft',name:draft.order.customer?.name,
        waiterId:draft.order.waiterId,label:'Held order',note:'Saved on this device'})));
      for(const record of records.sort((a,b)=>a.date.localeCompare(b.date))) {
        const date=new Date(record.date), row=document.createElement('article'), held=record.group==='draft';
        row.className='kb-history-row';
        row.dataset.kbDeviceRow='';
        if(held){
          row.dataset.kbResumeLocal=record.id;
          row.dataset.heldItems=record.items;
          row.dataset.heldTime=date.toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit',hour12:true});
        }
        else row.dataset.kbLocalSale=record.id;
        row.dataset.kotGroup=record.group;
        row.dataset.kotWaiter=record.waiterId||'__unassigned__';
        row.dataset.billed=String(record.group==='billed');
        row.dataset.hasBill=String(!held);
        row.dataset.orderAt=String(date.getTime());
        row.dataset.orderDate=historyDateFormat.format(date);
        row.dataset.search=record.name||'Walk-In Customer';
        row.innerHTML='<button type="button" class="kb-history-number" data-kb-history-detail>'+esc(record.label)+'</button>'+
          '<strong class="kb-history-amount">'+(record.total==null?'—':money.format(record.total))+'</strong>'+
          '<span class="kb-history-meta">'+esc(date.toLocaleString())+'</span>'+
          '<span class="kb-history-meta kb-history-info">'+esc(row.dataset.search)+' · '+record.items+' items · '+esc(record.note)+'</span>'+
          (held?'':
            '<div class="kb-history-row-actions">'+
            '<button type="button" class="kb-history-button" data-kb-history-reprint aria-haspopup="dialog">Reprint</button>'+
            (record.group==='active'?'<button type="button" class="kb-history-button kb-history-primary" data-kb-bill-local>Bill Out</button>':'')+'</div>');
        if(held){
          const drafts=Array.from(host.querySelectorAll('[data-kot-group="draft"]'));
          const older=drafts.find(other=>Number(other.dataset.orderAt)<=date.getTime());
          host.insertBefore(row,older||(drafts.length?drafts.at(-1).nextSibling:host.firstChild));
        }else host.prepend(row);
      }
    }catch(error){$('history-error').textContent=error.message;}
  }
  function renderHeldBills() {
    if(!heldMenu)return;
    const offline=disconnected(), fresh=loadedHistoryVersion===historyVersion;
    const drafts=Array.from($('history-rows').querySelectorAll('[data-kot-group=draft]'))
      .filter(row=>row.dataset.kbResumeLocal||(row.dataset.kotId!==draftId&&!offline&&fresh))
      .sort((a,b)=>Number(b.dataset.orderAt)-Number(a.dataset.orderAt));
    const local=drafts.filter(row=>row.dataset.kbResumeLocal).length;
    if(fresh&&!offline)serverHeldCount=drafts.length-local;
    const count=(offline?0:serverHeldCount)+local;
    heldCount.textContent=count;heldCount.hidden=count===0;
    const host=$('held-rows'), focused=document.activeElement?.dataset;
    const focusedId=focused?.kotId||focused?.kbResumeLocal;
    host.replaceChildren(...drafts.map((row,index)=>{
      const button=document.createElement('button');
      button.type='button';button.className='nb-held__item';
      if(row.dataset.kotId)button.dataset.kotId=row.dataset.kotId;
      else button.dataset.kbResumeLocal=row.dataset.kbResumeLocal;
      const items=Number(row.dataset.heldItems);
      button.innerHTML='<span><b>Held bill '+(index+1)+'</b> · '+items+' item'+(items===1?'':'s')+
        '<span class="nb-held__t">held '+esc(row.dataset.heldTime)+'</span></span>'+
        '<span class="nb-held__amt">'+esc(row.querySelector('.kb-history-amount').textContent.replace(/^₹\s*/, '₹ '))+'</span>';
      return button;
    }));
    if(heldOpen()&&focusedId) Array.from(host.children)
      .find(button=>(button.dataset.kotId||button.dataset.kbResumeLocal)===focusedId)?.focus();
    $('held-status').textContent=offline?(drafts.length?'':'No held bills on this device.'):
      fresh?(drafts.length?'':'No held bills available.'):'Loading held bills…';
    if(heldOpen())positionHeldMenu();
  }
  function positionHeldMenu(){
    const anchor=$('held-open').getBoundingClientRect();
    const below=innerHeight-anchor.bottom-16, above=anchor.top-16;
    const openAbove=below<heldMenu.scrollHeight&&above>below;
    heldMenu.style.maxHeight='min(65dvh,'+Math.max(0,openAbove?above:below)+'px)';
    heldMenu.style.top=(openAbove?anchor.top-heldMenu.offsetHeight-4:anchor.bottom+4)+'px';
    heldMenu.style.left=Math.max(12,Math.min(anchor.left,innerWidth-heldMenu.offsetWidth-12))+'px';
  }
  heldMenu?.addEventListener('toggle',()=>{
    $('held-open').setAttribute('aria-expanded',String(heldOpen()));
    if(!heldOpen())return;
    modesMenu.open=false;
    positionHeldMenu();
    $('held-open').focus({preventScroll:true});
    renderLocalHistory();renderHeldBills();loadHistory();
  });
  heldMenu?.addEventListener('click',event=>{
    const row=event.target.closest('.nb-held__item');
    if(row)resumeHeldOrder(row,$('held-status'));
  });
  heldMenu?.addEventListener('keydown',event=>{
    const buttons=Array.from($('held-rows').children), index=buttons.indexOf(event.target);
    if(!['ArrowUp','ArrowDown'].includes(event.key))return;
    event.preventDefault();
    buttons[Math.max(0,Math.min(buttons.length-1,index+(event.key==='ArrowDown'?1:-1)))]?.focus();
  });
  $('held-open')?.addEventListener('keydown',event=>{
    if(heldOpen()&&event.key==='ArrowDown'){event.preventDefault();$('held-rows').firstElementChild?.focus();}
  });
  function moveHeldMenu(){
    if(!root.isConnected){window.removeEventListener('resize',moveHeldMenu);return;}
    if(heldOpen())positionHeldMenu();
  }
  if(heldMenu){window.addEventListener('resize',moveHeldMenu);root.addEventListener('scroll',moveHeldMenu);}
  function refreshOpenHistory(refreshCount=false){
    historyVersion++;
    if(history.open)showHistory();
    else if(heldOpen()||refreshCount){renderLocalHistory();renderHeldBills();loadHistory();}
  }
  function showHistory(){
    if(heldOpen())heldMenu.hidePopover();
    const opened=!history.open;
    if(opened){
      historyDate.value='';
      historyDate.max=historyDateFormat.format();
      history.showModal();
      selectHistoryRow(null);
      $('history-print-status').textContent='';
      $('history-error').textContent='';
    }
    renderLocalHistory();
    filterHistory(opened);
    loadHistory();
  }
  async function loadHistory(){
    const day=selectedHistoryDay(), waiterKey=historyWaiter?.value||'';
    if(historyDay!==day||historyWaiterKey!==waiterKey){
      historyDay=day;
      historyWaiterKey=waiterKey;
      historyVersion++;
      if(history.open)filterHistory();
    }
    if(disconnected()){
      $('history-load-status').textContent='Offline. Showing orders available on this device.';
      $('history-load-status').hidden=false;
      $('history-retry').hidden=true;
      return;
    }
    if(historyLoading||loadedHistoryVersion===historyVersion)return;
    const version=historyVersion, status=$('history-load-status'), retry=$('history-retry');
    historyLoading=true;
    $('history-error').textContent='';
    retry.hidden=true;
    status.hidden=false;
    status.textContent='Loading bill history…';
    try{
      const response=await fetch('/apps'+billingPath+'?'+new URLSearchParams({
        sessionId:cfg.session,loadHistory:'Y',historyDate:day,historyWaiter:waiterKey
      }),{cache:'no-store'});
      if(!response.ok||response.redirected)throw Error('History request failed');
      const page=new DOMParser().parseFromString(await response.text(),'text/html');
      const rows=page.querySelector('#kb-history-rows[data-kb-history-loaded]'), billing=page.getElementById('kb-data')?.dataset;
      if(!rows||billing?.session!==cfg.session||billing?.user!==cfg.user)throw Error('History response did not match this session');
      if(!root.isConnected||version!==historyVersion)return;
      const focused=document.activeElement;
      const focusRow=history.open&&(!history.contains(focused)||focused===history||focused===$('history-close')||
        focused===retry||$('history-rows').contains(focused));
      const previous=activeHistoryRow?.dataset.kotId;
      $('history-rows').replaceChildren(...rows.children);
      renderLocalHistory();
      activeHistoryRow=historyRows().find(row=>previous&&row.dataset.kotId===previous);
      loadedHistoryVersion=version;
      if(waiterSummary)waiterSummary.textContent=waiterKey
        ? 'Selected day · Taken: '+rows.dataset.kbWaiterTaken+' · Billed: '+rows.dataset.kbWaiterBilled+' · Cancelled: '+rows.dataset.kbWaiterCancelled
        : '';
      status.hidden=true;
      filterHistory(focusRow);renderHeldBills();
    }catch{
      if(root.isConnected&&version===historyVersion){
        status.textContent='Bill history could not be loaded. Please try again.';
        retry.hidden=false;
        if(heldOpen())$('held-status').textContent='Held bills could not be loaded. Close and reopen to retry.';
      }
    }finally{
      historyLoading=false;
      if(root.isConnected&&version!==historyVersion)loadHistory();
    }
  }
  function updatePrintOptions(){
    const chooser=$('print-choice');
    const ticketOnly=historyPrintRow?.dataset.hasBill==='false'||(!historyPrintRow&&localReceipt?.sale.operation==='send');
    for(const button of chooser?.querySelectorAll('[data-kb-print]')||[]){
      button.disabled=busy||(ticketOnly&&button.dataset.kbPrint!=='kot')||
        (browserPrintRetry?.ticketSent&&button.dataset.kbPrint!=='bill');
    }
    if(!chooser)return;
    const qzAvailable=!disconnected()&&!!window.PosQzPrint;
    $('printer-options').hidden=!qzAvailable||Boolean(historyPrintRow&&!printerSetupNeeded);
    $('print-browser').disabled=busy;
    $('printer-setup').disabled=$('printer-list').disabled=busy||!qzAvailable;
  }
  function openReprint(row){
    if(!row||!$('print-choice'))return;
    setPrintChoiceLayout('reprint');
    historyPrintRow=row;
    $('print-title').textContent='Reprint';
    const unsaved=historyDetail.open&&editingBill?.row===row&&editingBill?.canEdit&&billChanges().length;
    $('print-summary').textContent='Choose what to print for '+row.querySelector('[data-kb-history-detail]').textContent.trim()+'.'+
      (unsaved?' Save your changes first to print the revision.':'');
    clearPrintFeedback();
    updatePrintOptions();
    $('print-choice').showModal();
    $('print-choice').querySelector('[data-kb-print]:enabled')?.focus();
  }

  function setPrintChoiceLayout(layout){
    const dialog=$('print-choice'), close=$('print-close');
    const complete=layout==='payment', reprint=layout==='reprint';
    dialog.classList.toggle('kb-payment-complete',complete);
    dialog.classList.toggle('kb-reprint',reprint);
    dialog.setAttribute('closedby',reprint?'any':'closerequest');
    $('print-close-label').textContent=complete?'Save':'Done';
    if(complete)dialog.querySelector('.kb-print-options').append(close);
    else $('print-error').after(close);
  }

  function billLine(item, canEdit){
    const name=esc(item.name), amount=value=>value==null?'—':money.format(value);
    const field=(type,value,min,step)=>canEdit
      ? '<input type="number" data-edit-'+type+' aria-label="'+type+' for '+name+'" value="'+esc(value)+'" min="'+min+'" step="'+step+'" required>'
      : type==='Rate'?amount(value):esc(value??'—');
    const quantity=field('Quantity',item.qty,0.001,0.001);
    const stepButton=(step,label,symbol)=>'<button type="button" class="kb-history-button" data-edit-step="'+step+'" aria-label="'+label+' quantity for '+name+'">'+symbol+'</button>';
    const row=document.createElement('tr');
    row.innerHTML='<th scope="row">'+name+'</th><td>'+field('Rate',item.rate,item.seq?0:0.01,0.01)+'</td><td>'+
      (canEdit?'<div class="kb-history-qty">'+stepButton(-1,'Decrease','−')+quantity+stepButton(1,'Increase','+')+'</div>':quantity)+
      '</td><td data-edit-tax>'+amount(item.tax)+'</td><td data-edit-total>'+amount(item.total)+'</td>'+
      (canEdit?'<td class="kb-history-editable"><button type="button" class="kb-history-button" data-edit-remove aria-pressed="false" aria-label="Remove '+name+'">×</button></td>':'');
    $('history-detail-lines').append(row);
    return row;
  }
  function previewBillAmounts(){
    const state=editingBill;
    if(!state?.canEdit)return;
    let subtotal=0, gst=0, changed=false, incomplete=false, newTax=false;
    for(const line of state.lines){
      const row=line.element, removed=row.querySelector('[data-edit-remove]').getAttribute('aria-pressed')==='true';
      const quantityInput=row.querySelector('[data-edit-quantity]'), rateInput=row.querySelector('[data-edit-rate]');
      const qty=quantityInput.valueAsNumber, rate=rateInput.valueAsNumber;
      const edited=!line.seq||qty!==Number(line.qty)||rate!==Number(line.rate);
      let tax=Number(line.tax||0), amount=Number(line.total||0);
      if(removed){
        changed||=Boolean(line.seq);
        tax=amount=null;
      }else if(edited){
        changed=true;
        if(!quantityInput.validity.valid||!rateInput.validity.valid||(rate===0&&(!line.seq||rate!==Number(line.rate)))){
          incomplete=true;
          tax=amount=null;
        }else if(!line.seq){
          newTax||=state.hasTax;
          tax=state.hasTax?null:0;
          amount=qty*rate;
        }else{
          // Use the saved tax and discount basis, as the POS amendment does.
          const savedTaxable=Number(line.taxableAmount||0);
          const savedNet=Number(line.qty)*Number(line.rate)-Number(line.discountAmount||0);
          const net=qty*rate*(1-Number(line.discountPercent||0)/100);
          const taxable=savedNet>0?net*savedTaxable/savedNet:net;
          tax=savedTaxable?taxable*tax/savedTaxable:0;
          amount=taxable+tax;
        }
      }
      row.querySelector('[data-edit-tax]').textContent=tax==null?'—':money.format(tax);
      row.querySelector('[data-edit-total]').textContent=amount==null?'—':money.format(amount);
      subtotal+=(amount??0)-(tax??0);
      gst+=tax??0;
    }
    const fee=state.additionalFee, estimate=changed?Math.round(subtotal+gst+fee):state.savedTotal;
    const difference=incomplete?0:Math.round((estimate-state.savedTotal)*100)/100;
    const feeLabel=$('history-fee'), adjustment=$('history-adjustment');
    $('history-subtotal').textContent='Est. subtotal '+(incomplete?'—':money.format(subtotal));
    $('history-tax').textContent='Est. GST '+(incomplete?'—':money.format(gst)+(newTax?' + new item GST':''));
    feeLabel.hidden=!fee;
    feeLabel.textContent='Additional fee '+money.format(fee);
    $('history-detail-total').textContent='Estimated total '+(incomplete?'—':money.format(estimate));
    adjustment.hidden=!difference;
    adjustment.dataset.due=difference>0?'collect':'refund';
    adjustment.textContent=(difference>0?'Collect ~':'Refund ~')+money.format(Math.abs(difference));
    $('history-amount-note').textContent='Saved total '+money.format(state.savedTotal)+'. Final GST and total are recalculated when you save.';
  }
  async function openHistoryDetail(row){
    selectHistoryRow(row);
    const billed=row.dataset.billed==='true', held=row.dataset.kotGroup==='draft';
    const state={row,lines:[]};
    editingBill=state;
    historyEdit.reset();
    historyDetail.classList.remove('kb-bill-editor');
    historyEdit.classList.remove('is-editable');
    $('history-edit-fields').hidden=true;
    $('history-edit-help').hidden=true;
    const back=$('history-back');
    back.hidden=false;
    $('history-detail-label').textContent=billed?'Bill Details':held?'Held Order':'Order Details';
    $('history-detail-number').textContent=row.querySelector('[data-kb-history-detail]').textContent.trim();
    $('history-detail-total').textContent=row.querySelector('.kb-history-amount').textContent;
    $('history-detail-lines').replaceChildren();
    $('history-products').replaceChildren();
    $('history-edit-error').textContent='';
    $('history-detail-message').textContent='Loading items…';
    if($('history-save')){
      $('history-detail-print').hidden=$('history-save').hidden=true;
      $('history-resume').hidden=$('history-discard').hidden=!held;
      $('history-detail-reprint').hidden=!!row.dataset.kbResumeLocal;
    }
    historyDetail.showModal();
    back.focus();
    try{
      const params={kotId:row.dataset.kotId};
      let data;
      if(row.dataset.kbLocalSale) {
        const receipt=device.queue().find(entry=>entry.sale.offlineId===row.dataset.kbLocalSale)?.receipt;
        if(!receipt)throw Error('This order has synced. Reopen History to see the saved bill.');
        data={total:receipt.summary.total,items:receipt.items};
      } else if(row.dataset.kbResumeLocal) {
        const draft=deviceDrafts.read(row.dataset.kbResumeLocal);
        if(!draft)throw Error('This held order is no longer on this device.');
        data={items:JSON.parse(draft.order.itemsJson).map(line=>{
          const product=catalogue?.products.get(line.productId), rate=line.unitPrice??product?.prices?.[draft.order.salesModeId]?.price;
          return {name:product?.productName||line.productId,qty:line.quantity,rate,total:rate==null?null:rate*line.quantity};
        })};
      } else data=billed?await request('historyBillDetails',params):(await request('printRecord',{...params,kind:'view'})).record;
      if(editingBill!==state||!historyDetail.open)return;
      state.salesModeId=data.salesModeId||salesModeId;
      state.savedTotal=Number(data.total??0);
      state.additionalFee=Number(data.additionalFee??0);
      state.hasTax=data.items?.some(item=>Number(item.tax)>0);
      const canEdit=Boolean(data.canEdit&&$('history-save'));
      state.canEdit=canEdit;
      if(canEdit)$('history-detail-label').textContent='Editing Bill';
      for(const item of data.items||[])state.lines.push({...item,element:billLine(item,canEdit)});
      historyEdit.classList.toggle('is-editable',canEdit);
      historyDetail.classList.toggle('kb-bill-editor',canEdit);
      $('history-edit-help').hidden=!canEdit;
      $('history-edit-fields').hidden=!canEdit;
      if(canEdit){
        const print=$('history-detail-print');
        print.hidden=$('history-save').hidden=false;
        previewBillAmounts();
        if(document.activeElement===back)focusEditor(historyEdit.querySelector('[data-edit-quantity]')||$('history-add'));
        back.hidden=true;
      }
      $('history-detail-message').textContent='';
    }catch(error){if(editingBill===state)$('history-detail-message').textContent=error.message;}
  }
  function billChanges(){
    const ops=[];
    for(const line of editingBill?.lines||[]){
      const row=line.element;
      if(row.querySelector('[data-edit-remove]').getAttribute('aria-pressed')==='true'){
        if(line.seq)ops.push({type:'ITEM_REMOVED',seq:line.seq});
        continue;
      }
      const qty=Number(row.querySelector('[data-edit-quantity]').value);
      const rate=Number(row.querySelector('[data-edit-rate]').value);
      if(!line.seq){ops.push({type:'ITEM_ADDED',productId:line.productId,addQty:qty,newPrice:rate});continue;}
      if(qty!==Number(line.qty))ops.push({type:'QTY_CHANGE',seq:line.seq,newQty:qty});
      if(rate!==Number(line.rate))ops.push({type:'PRICE_CHANGE',seq:line.seq,newPrice:rate});
    }
    return ops;
  }
  function closeHistoryDetail(){
    if(savingBill)return;
    if(editingBill?.canEdit&&billChanges().length&&!confirm('Discard the unsaved bill changes?'))return;
    clearTimeout(editSearchTimer);
    editSearchVersion++;
    editingBill=null;
    historyDetail.close();
    if(!history.open)return;
    if(loadedHistoryVersion!==historyVersion)showHistory();
    else filterHistory(true);
  }
  function promptHistoryRevision(event){
    event.preventDefault();
    if(busy||savingBill||!editingBill?.canEdit)return;
    const error=$('history-edit-error');
    error.textContent='';
    if(!billChanges().length){error.textContent='No changes to save.';return;}
    $('history-revision-form').reset();
    $('history-revision-error').textContent='';
    historyRevision.showModal();
    $('history-edit-reason').focus();
  }
  async function saveHistoryBill(event){
    event.preventDefault();
    if(busy||savingBill||!editingBill?.canEdit)return;
    const error=$('history-revision-error'), reason=$('history-edit-reason').value.trim(), ops=billChanges();
    error.textContent='';
    if(!ops.length||!reason){
      error.textContent=!ops.length?'No changes to save.':'Enter a reason for the change.';
      return;
    }
    const state=editingBill;
    savingBill=true;
    $('history-revision-save').disabled=$('history-revision-back').disabled=true;
    try{
      const {bill}=await request('reviseHistoryBill',{kotId:state.row.dataset.kotId,editReason:reason,
        editOps:JSON.stringify(ops)});
      $('history-detail-lines').replaceChildren();
      state.lines=bill.items.map(item=>{
        const line={...item,rate:item.price};
        return {...line,element:billLine(line,true)};
      });
      state.savedTotal=Number(bill.payable??0);
      state.hasTax=state.lines.some(line=>Number(line.tax)>0);
      previewBillAmounts();
      const adjustment=Number(bill.refundDue)>0?' Refund '+money.format(bill.refundDue)+'.':
        Number(bill.balanceDue)>0?' Collect '+money.format(bill.balanceDue)+'.':'';
      historyVersion++;
      historyRevision.close();
      $('history-detail-message').textContent='Bill revision saved.'+adjustment;
    }catch(failure){error.textContent=failure.message;}
    finally{
      savingBill=false;
      $('history-revision-save').disabled=$('history-revision-back').disabled=false;
    }
  }
  async function lookupBillProducts(term,version){
    const host=$('history-products'), state=editingBill;
    try{
      const cached=catalogue&&KotOffline.lookup(catalogue,term,state.salesModeId,'',0);
      const data=cached?.products.length ? cached : await request('searchMenu',{term,salesModeId:state.salesModeId},5000);
      if(version!==editSearchVersion||editingBill!==state||!historyDetail.open)return;
      host.replaceChildren();
      const matches=data.products||[];
      const exact=data.ambiguous?null:matches.find(product=>product.id===data.exactId);
      const results=exact?[exact,...matches.filter(product=>product!==exact)]:matches;
      for(const product of results){
        const rate=Number(product.price)>0?Number(product.price):null;
        const button=document.createElement('button');
        button.type='button';button.className='kb-history-match';
        if(product===exact)button.dataset.exact='true';
        const name=document.createElement('strong'), code=document.createElement('small'), price=document.createElement('span');
        name.textContent=product.name;
        code.textContent=product.code||product.id;
        price.textContent=rate==null?'Enter rate':money.format(rate);
        button.append(name,code,price);
        button.onclick=()=>{
          if(savingBill||editingBill!==state)return;
          const line={name:product.name,productId:product.id,qty:1,rate};
          const row=billLine(line,true);
          state.lines.push({...line,element:row});
          previewBillAmounts();
          $('history-add').value='';host.replaceChildren();
          focusEditor(row.querySelector('[data-edit-quantity]'));
        };
        host.append(button);
      }
      if(!host.children.length)host.textContent='No matching products.';
    }catch(error){if(version===editSearchVersion&&editingBill===state)host.textContent=error.message;}
  }
  async function sendToKitchen() {
    if(!paymentButtons.length||cfg.displayEnabled!=='true'||busy||sessionLost||unconfirmedOrder||
        (disconnected()&&!catalogue)||!cart.size||!editError.hidden||hasPendingPrice()||
        (needsLocalOrder()&&!hasCartQuote()))return;
    busy=true;controls();
    const status=$('order-status');
    status.textContent='Sending to kitchen…';
    try {
      if(needsLocalOrder()) {
        const queued=enqueueOrder('send');
        completedKotId='';localReceipt=queued;historyPrintRow=null;
        resetOrder();refreshOpenHistory();
        status.textContent='Kitchen ticket saved on this device and queued to sync.';
        setPrintChoiceLayout();
        $('print-title').textContent='Kitchen ticket saved';
        $('print-summary').textContent='Print the ticket while the order is pending sync.';
        clearPrintFeedback();
        updatePrintOptions();
        $('print-choice').showModal();
        return;
      }
      const ticket=await request('createKot',{...orderData(),loadedDraftId:draftId,wantJson:'Y'});
      resetOrder();
      refreshOpenHistory();
      status.textContent='KOT #'+ticket.kotNumber+' sent to the kitchen.';
    } catch(error) {
      status.textContent=error.message;
    } finally {
      busy=false;controls();
      updatePrintOptions();
      syncDeviceOrders();
    }
  }
  root.addEventListener('click',e=>{
    const button=e.target.closest('button');if(!button||button.disabled||busy)return;
    if(button.dataset.ot){setType(button.dataset.ot);quote();}
    else if(button.id==='kb-tax-toggle'){
      pendingTax=taxOn=taxOn==='Y'?'N':'Y';
      try { localStorage.setItem(taxPreferenceKey,pendingTax); } catch {}
      paintTax();quote();saveTaxPreference();
    }
    else if(button.dataset.kbView){
      modesMenu.open=false;
      modesMenu.querySelector('summary').focus({preventScroll:true});
      setGridView(button.dataset.kbView==='grid');
    }
    else if(button.hasAttribute('data-kb-sales-mode')){
      $('mode').value=button.dataset.kbSalesMode;
      $('mode').dispatchEvent(new Event('change'));
      modesMenu.open=false;modesMenu.querySelector('summary').focus({preventScroll:true});
    }
    else if(button.hasAttribute('data-kb-category')){
      categoryId=button.dataset.kbCategory;
      search.value='';lookup();
    }
    else if(button.dataset.kbPayment)openPayment(button.dataset.kbPayment);
    else if(button.id==='kb-fullscreen')toggleFullscreen();
    else if(button.id==='kb-today-sales')showTodaySales();
    else if(button.id==='kb-close-session')openSessionClose();
    else if(button.id==='kb-clear')clearCart();
    else if(button.id==='kb-history-open')showHistory();
    else if(button.id==='kb-history-retry')showHistory();
    else if(button.hasAttribute('data-kb-bill-local')) {
      if(!releaseOrder){$('history-error').textContent='This KOT session is open in another tab.';return;}
      if(cart.size) {
        $('history-error').textContent='Hold the current order before billing this kitchen ticket.';
        return;
      }
      const row=button.closest('[data-kb-local-sale]');
      const entry=device.queue().find(item=>item.sale.offlineId===row.dataset.kbLocalSale);
      if(entry?.sale.operation!=='send'||entry.sale.sessionId!==cfg.session){showHistory();return;}
      history.close();
      openPayment('',{total:entry.sale.total,ticket:entry});
    }
    else if(button.dataset.kbBillOrder){
      if(sessionLost||disconnected())return;
      if(device?.queue().some(({sale})=>sale.operation==='checkout'&&sale.kotId===button.dataset.kbBillOrder)){
        $('history-error').textContent='Payment for this order is already pending sync on this device.';
        return;
      }
      $('history').close();
      openPayment('',{id:button.dataset.kbBillOrder,total:Number(button.dataset.kbBillTotal),
        customer:{id:button.dataset.kbBillCustomer,name:button.dataset.kbBillName,phone:button.dataset.kbBillPhone}});
    }
    else if(button.id==='kb-resume')resumeBilling();
    else if(button.id==='kb-draft')holdOrder();
    else if(button.classList.contains('pos-cash-quick')){
      const slot=$('cash-slot');
      $('cash').value=button.dataset.amt;
      if(PosTillDialogs.updateCash(slot,paymentAmount)&&e.detail===0)slot.querySelector('.pos-cash-confirm').focus();
    }
    else if(button.id==='kb-payment-continue')tenderFields($('payment-method').value);
    else if(button.id==='kb-payment-close'||button.id==='kb-payment-picker-close'||button.classList.contains('pos-cash-cancel'))$('payment').close();
    else if(button.dataset.kbPrint)printChoice(button.dataset.kbPrint);
    else if(button.id==='kb-print-close')$('print-choice').close();
    else if(button.id==='kb-print-browser'&&browserPrintRetry){
      const {kind,row}=browserPrintRetry;
      printChoice(kind,row,{browserOnly:true});
    }
    else if(button.id==='kb-printer-setup')chooseQzPrinter();
    else if(button.id==='kb-customer-open'||button.hasAttribute('data-kb-customer-change'))openCustomerDialog();
    else if(button.id==='kb-customer-walkin')walkInCustomer();
    else if(button.id==='kb-customer-close')$('customer-dialog')?.close();
    else if(button.dataset.custId)selectCustomer(button);
    else if(button.dataset.remove||button.dataset.qty){
      const id=button.closest('tr').dataset.product,it=cart.get(id);
      if(button.dataset.remove){cart.delete(id);if(invalidEdit?.id===id)setEditError('');}
      else{it.qty=Number((it.qty+Number(button.dataset.qty)).toFixed(6));it.amount=null;}
      quote();
    }
  });
  $('mode').addEventListener('change',()=>{
    if($('mode').value===salesModeId)return;
    if(cart.size&&!needsLocalOrder()&&!confirm('Update the cart? Existing items will be repriced for the selected sales mode.')){$('mode').value=salesModeId;paintSalesMode();return;}
    for(const item of cart.values())delete item.manualRate;
    salesModeId=$('mode').value;paintSalesMode();browsePage=null;quote();lookup();
  });
  function closeWaiterMenu() {
    waiterMenu.open=false;
    waiterTrigger.focus({preventScroll:true});
  }
  waiterMenu.addEventListener('toggle',()=>{
    if(!waiterMenu.open)return;
    const left=waiterMenu.getBoundingClientRect().left;
    waiter.style.left=Math.min(0,innerWidth-left-waiter.offsetWidth-8)+'px';
    waiter.focus({preventScroll:true});
  });
  waiterMenu.addEventListener('focusout',e=>{
    if(!waiterMenu.contains(e.relatedTarget))waiterMenu.open=false;
  });
  waiter.addEventListener('change',quote);
  waiter.addEventListener('click',closeWaiterMenu);
  waiter.addEventListener('keydown',e=>{
    if(e.key==='Enter'){e.preventDefault();closeWaiterMenu();}
  });
  $('history-search').addEventListener('input',()=>filterHistory());
  $('history-status').addEventListener('change',()=>filterHistory());
  historyWaiter?.addEventListener('change',()=>loadHistory());
  historyDate.addEventListener('change',()=>{
    if(!historyDate.validity.valid)historyDate.value='';
    loadHistory();
  });
  $('history-close').addEventListener('click',()=>history.close());
  $('history-filter').addEventListener('click',()=>{
    const panel=$('history-filters');
    panel.hidden=!panel.hidden;
    $('history-filter').setAttribute('aria-expanded',String(!panel.hidden));
    if(!panel.hidden)$('history-status').focus();
  });
  $('history-rows').addEventListener('focusin',event=>{
    const row=event.target.closest('.kb-history-row');
    if(row)selectHistoryRow(row);
  });
  $('history-rows').addEventListener('click',event=>{
    const row=event.target.closest('.kb-history-row');
    if(!row)return;
    selectHistoryRow(row);
    if(event.target.closest('[data-kb-bill-order],[data-kb-bill-local]'))return;
    if(event.target.closest('[data-kb-history-reprint]')){
      if(!busy)openReprint(row);
    }
    else openHistoryDetail(row);
  });
  history.addEventListener('keydown',event=>{
    if(event.altKey||event.ctrlKey||event.metaKey||event.isComposing)return;
    const row=event.target.closest('.kb-history-row');
    if(event.key==='ArrowDown'&&event.target===$('history-search')&&activeHistoryRow){
      event.preventDefault();
      selectHistoryRow(activeHistoryRow,true);
    } else if(row&&['ArrowDown','ArrowUp'].includes(event.key)){
      event.preventDefault();
      const rows=historyRows(), index=rows.indexOf(row)+(event.key==='ArrowDown'?1:-1);
      selectHistoryRow(rows[Math.max(0,Math.min(rows.length-1,index))],true);
    } else if(row&&event.target.matches('[data-kb-history-detail]')&&[' ','ArrowRight'].includes(event.key)){
      const reprint=row.querySelector('[data-kb-history-reprint]');
      if(!reprint)return;
      event.preventDefault();
      reprint.focus();
    } else if(row&&event.target.matches('[data-kb-history-reprint]')&&event.key==='ArrowLeft'){
      event.preventDefault();
      selectHistoryRow(row,true);
    }
  });
  for(const id of ['history-back','history-detail-close'])$(id).addEventListener('click',closeHistoryDetail);
  historyDetail.addEventListener('cancel',event=>{event.preventDefault();closeHistoryDetail();});
  for(const id of ['history-detail-print','history-detail-reprint'])$(id)?.addEventListener('click',()=>{
    if(!busy&&!savingBill)openReprint(editingBill?.row);
  });
  function restoreServerDraft(draft, freshPage) {
    const snapshot=JSON.parse(draft.draftreceipt);
    const items=JSON.parse(draft.draftload);
    const savedCustomer=JSON.parse(draft.draftcustomer);
    if(freshPage){
      const mode=freshPage.getElementById('kb-mode'), section=freshPage.querySelector('.kg-modes '+salesModeSection);
      if(!mode||!section)throw Error('The held bill could not be loaded. Please try again.');
      if(localOrderId)clearStoredOrder();
      $('mode').replaceChildren(...mode.children);
      modesMenu.querySelector(salesModeSection).replaceWith(section);
      cfg.selectedTable=draft.selectedTable;
    }
    localOrderId='';unconfirmedOrder=false;savedFingerprint='';
    draftId=draft.draftid;draftRevision=draft.draftrevision;
    setType(draft.drafttype||'Dine In');
    taxOn=draft.drafttax;paintTax();
    $('table').value=draft.drafttable||cfg.selectedTable||'';
    $('waiter').value=draft.draftwaiter;
    $('instr').value=draft.draftinstr;
    if(feeInput)feeInput.value=draft.draftfee||0;
    const mode=$('mode');
    if(draft.draftmode&&Array.from(mode.options).some(option=>option.value===draft.draftmode))mode.value=draft.draftmode;
    salesModeId=mode.value;paintSalesMode();
    customer=savedCustomer;
    cart.clear();setEditError('');
    for(const item of items){
      const saved=snapshot.find(row=>row.productId===item.productId);
      cart.set(item.productId,{id:item.productId,name:item.productName,code:saved?.code||item.productId,
        price:Number(saved?.rate)||0,qty:Number(item.quantity),
        manualRate:saved?.manualPrice==='Y'?Number(saved.rate):undefined});
    }
    $('badge').textContent='Editing Held Order';
    renderCustomer();browsePage=null;quote();
    setGridView(draft.draftview==='grid');
  }
  async function resumeHeldOrder(row,message){
    if(busy||sessionLost||unconfirmedOrder)return;
    const localId=row.dataset.kbResumeLocal, kotId=row.dataset.kotId;
    if(kotId&&kotId===draftId){message.textContent='This held bill is already open.';return;}
    const keepCurrent=cart.size>0;
    if(keepCurrent&&!hasCartQuote()){message.textContent='Finish editing the current bill before switching.';return;}
    if(!localId&&disconnected()){message.textContent='Reconnect to resume this server order.';return;}
    busy=true;controls();
    message.textContent='Loading held bill…';
    try {
      let local, page, draft;
      if(localId){
        requireOfflineOwner();
        if(syncingHeld.has(localId))throw Error('This held order is syncing. Try again in a moment.');
        local=deviceDrafts.read(localId);
        if(!local)throw Error('This held order has synced. Reopen Hold Bills to resume it.');
      }else {
        const params=new URLSearchParams({sessionId:cfg.session,loadDraft:kotId});
        const response=await fetch('/apps'+billingPath+'?'+params,{cache:'no-store',signal:AbortSignal.timeout?.(15000)});
        if(!response.ok||response.redirected)throw Error('The held bill could not be loaded. Please try again.');
        page=new DOMParser().parseFromString(await response.text(),'text/html');
        draft=page.getElementById('kb-data')?.dataset;
        if(!draft||draft.draftid!==kotId||draft.session!==cfg.session||draft.user!==cfg.user||
            draft.org!==cfg.org||draft.terminal!==cfg.terminal)throw Error('This held bill is no longer available at this counter.');
      }
      if(!root.isConnected||(message===$('held-status')&&!heldOpen()))return;
      if(keepCurrent){await saveHeldCart();resetOrder();}
      search.value='';categoryId='';
      if(local){
        restoreOrder(local.order);rememberOrder();
        deviceDrafts.remove(localId);
      }else{
        restoreServerDraft(draft,page);
        serverHeldCount=Math.max(0,serverHeldCount-1);
        lookup();
      }
      setDraftUrl(kotId||'');
      if(heldOpen())heldMenu.hidePopover();
      if(historyDetail.open)historyDetail.close();
      if(history.open)history.close();
      refreshOpenHistory(true);
      if(keepCurrent)showBillingNotice('Bill held',false,true);
      search.focus();
    }catch(error){
      message.textContent=error.message;
      if(!message.getClientRects().length)$('order-status').textContent=error.message;
    }finally{busy=false;controls();syncDeviceOrders();}
  }
  $('history-resume')?.addEventListener('click',()=>resumeHeldOrder(editingBill.row,$('history-detail-message')));
  $('history-discard')?.addEventListener('click',()=>{
    if(!confirm('Discard this held order?'))return;
    const row=editingBill.row, id=row.dataset.kbResumeLocal;
    if(!id){if(!disconnected())post('deleteDraft',{kotId:row.dataset.kotId});return;}
    try {
      requireOfflineOwner();
      if(syncingHeld.has(id))throw Error('This held order is syncing. Reopen History in a moment.');
      deviceDrafts.remove(id);closeHistoryDetail();
      refreshOpenHistory();
    }catch(error){$('history-detail-message').textContent=error.message;}
  });
  historyEdit.addEventListener('submit',promptHistoryRevision);
  $('history-revision-form')?.addEventListener('submit',saveHistoryBill);
  $('history-revision-back')?.addEventListener('click',()=>historyRevision.close());
  historyRevision?.addEventListener('cancel',event=>{if(savingBill)event.preventDefault();});
  historyEdit.addEventListener('input',event=>{
    if(event.target.matches('[data-edit-quantity],[data-edit-rate]'))previewBillAmounts();
  });
  historyEdit.addEventListener('click',event=>{
    const button=event.target.closest('[data-edit-remove],[data-edit-step]');
    if(!button)return;
    const row=button.closest('tr');
    if(button.matches('[data-edit-remove]')){
      const removed=button.getAttribute('aria-pressed')!=='true';
      button.setAttribute('aria-pressed',String(removed));
      button.textContent=removed?'↶':'×';
      for(const field of row.querySelectorAll('input,[data-edit-step]'))field.disabled=removed;
    }else{
      const quantity=row.querySelector('[data-edit-quantity]');
      const next=Math.round((quantity.valueAsNumber+Number(button.dataset.editStep))*1000)/1000;
      if(next>0)quantity.value=next;
    }
    previewBillAmounts();
  });
  historyEdit.addEventListener('keydown',event=>{
    if(!editingBill?.canEdit||ignoreDialogKey(event))return;
    const {key,target}=event, add=$('history-add');
    if(key==='Enter'&&event.repeat){event.preventDefault();return;}
    if(key==='Enter'&&target.matches('[data-edit-rate],[data-edit-quantity]')){
      event.preventDefault();
      if(target.reportValidity())focusEditor(target.matches('[data-edit-rate]')
        ?target.closest('tr').querySelector('[data-edit-quantity]'):add);
    }else if(target.matches('[data-edit-quantity]')&&['ArrowUp','ArrowDown'].includes(key)){
      event.preventDefault();
      const quantities=Array.from(historyEdit.querySelectorAll('[data-edit-quantity]:enabled'));
      const down=key==='ArrowDown', next=quantities[quantities.indexOf(target)+(down?1:-1)];
      if(next)focusEditor(next);
      else if(down)$('history-detail-print').focus();
    }
  });
  $('history-add').addEventListener('input',event=>{
    clearTimeout(editSearchTimer);
    const term=event.target.value.trim(), version=++editSearchVersion;
    $('history-products').textContent=term?'Searching…':'';
    if(term)editSearchTimer=setTimeout(()=>lookupBillProducts(term,version),150);
  });
  $('history-add').addEventListener('keydown',event=>{
    if(ignoreDialogKey(event))return;
    const {key,target}=event;
    const start=target.selectionStart, end=target.selectionEnd;
    const forward=key==='ArrowDown'||(key==='ArrowRight'&&start===end&&end===target.value.length);
    const backward=key==='ArrowUp'||(key==='ArrowLeft'&&start===0&&end===0);
    if(key!=='Enter'&&!forward&&!backward)return;
    event.preventDefault();
    if(event.repeat&&key==='Enter')return;
    const products=$('history-products'), matches=Array.from(products.querySelectorAll('button'));
    if(key==='Enter'){
      const exact=products.querySelector('[data-exact]');
      if(exact||matches.length===1)(exact||matches[0]).click();
      else matches[0]?.focus();
    }else if(matches.length){
      (forward?matches[0]:matches.at(-1)).focus();
    }else if(!target.value.trim()){
      if(key==='ArrowDown')$('history-detail-print').focus();
      if(key==='ArrowUp')focusEditor(Array.from(historyEdit.querySelectorAll('[data-edit-quantity]:enabled')).at(-1));
    }
  });
  $('history-products').addEventListener('keydown',event=>{
    if(ignoreDialogKey(event)||!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(event.key))return;
    event.preventDefault();
    if(event.key==='ArrowDown'||event.key==='ArrowRight')event.target.nextElementSibling?.focus();
    else (event.target.previousElementSibling||$('history-add')).focus();
  });
  historyEdit.querySelector('footer').addEventListener('keydown',event=>{
    if(!editingBill?.canEdit||ignoreDialogKey(event))return;
    const {key,target}=event;
    if(!['ArrowLeft','ArrowRight','ArrowUp'].includes(key))return;
    const buttons=Array.from(event.currentTarget.querySelectorAll('button:not([hidden]):enabled'));
    const index=buttons.indexOf(target);
    if(index<0)return;
    event.preventDefault();
    if(key==='ArrowUp')$('history-add').focus();
    else buttons[(index+(key==='ArrowRight'?1:-1)+buttons.length)%buttons.length].focus();
  });
  historyDetail.addEventListener('keydown',event=>{
    if(ignoreDialogKey(event))return;
    const add=$('history-add');
    if(editingBill?.canEdit&&event.key==='/'&&event.target!==add){
      event.preventDefault();
      add.focus();
      return;
    }
    const reprint=$('history-detail-reprint');
    if(event.key===' '&&reprint&&!reprint.hidden&&(event.target===$('history-back')||event.target===historyDetail)){
      event.preventDefault();reprint.focus();
    }
  });
  $('customer-search')?.addEventListener('input',e=>{
    clearTimeout(custTimer);
    custVersion++;
    custAbort?.abort();
    $('customer-results').replaceChildren();
    const term=e.target.value.trim();
    custTimer=setTimeout(()=>searchCustomers(term),150);
  });
  $('payment-method')?.addEventListener('change',()=>{$('payment-continue').disabled=!$('payment-method').value;});
  $('payment-form')?.addEventListener('submit',pay);
  $('payment')?.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
  function ignoreDialogKey(e) {
    return e.defaultPrevented||e.isComposing||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey;
  }
  $('cash-slot')?.addEventListener('keydown',e=>{
    if(ignoreDialogKey(e))return;
    if(e.key==='Enter'&&e.repeat){e.preventDefault();return;}
    const slot=e.currentTarget, received=$('cash');
    const quick=Array.from(slot.querySelectorAll('.pos-cash-quick'));
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
      const index=quick.indexOf(e.target);
      if(index<0)return;
      e.preventDefault();
      quick[(index+(e.key==='ArrowRight'?1:-1)+quick.length)%quick.length].focus();
    }else if(e.key==='ArrowUp'||e.key==='ArrowDown'){
      const rows=[[received],Array.from(slot.querySelectorAll('.pos-cash-confirm:enabled')),
        quick,Array.from(slot.querySelectorAll('.pos-cash-cancel:enabled'))].filter(row=>row.length);
      const index=rows.findIndex(row=>row.includes(e.target));
      if(index<0)return;
      e.preventDefault();
      rows[index+(e.key==='ArrowDown'?1:-1)]?.[0].focus();
    }else if(e.key==='Enter'&&e.target===received&&!slot.querySelector('.pos-cash-confirm:enabled')&&!busy){
      e.preventDefault();quick[0].focus();
    }
  });
  $('payment')?.addEventListener('keydown',e=>{
    if(ignoreDialogKey(e)||e.target.closest('#kb-cash-slot'))return;
    const key=e.key, target=e.target;
    if(key==='Enter'&&e.repeat){e.preventDefault();return;}
    if(!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Enter'].includes(key))return;
    if(target===$('payment-method')&&key==='Enter'&&target.value){
      e.preventDefault();
      tenderFields(target.value);
      return;
    }
    const rows=new Map();
    for(const control of e.currentTarget.querySelectorAll('input:not([type=hidden]):enabled, select:enabled, button:enabled')){
      if(!control.getClientRects().length)continue;
      const row=control.closest('[data-pos-tender-row], .zk-history-actions')||control;
      if(!rows.has(row))rows.set(row,[]);
      rows.get(row).push(control);
    }
    const groups=Array.from(rows.values()), index=groups.findIndex(row=>row.includes(target));
    if(index<0)return;
    const row=groups[index], col=row.indexOf(target);
    if(key==='ArrowLeft'||key==='ArrowRight'){
      if(row.length<2||target.tagName==='SELECT'||(target.tagName==='INPUT'&&target.type!=='number'))return;
      e.preventDefault();
      row[(col+(key==='ArrowRight'?1:-1)+row.length)%row.length].focus();
    }else if(key==='Enter'){
      if(target.tagName==='BUTTON')return;
      e.preventDefault();
      (row[col+1]||groups[index+1]?.[0])?.focus();
    }else if(target.tagName!=='SELECT'){
      e.preventDefault();
      const next=groups[index+(key==='ArrowDown'?1:-1)];
      next?.[Math.min(col,next.length-1)].focus();
    }
  });
  $('print-choice')?.addEventListener('keydown',e=>{
    const dialog=e.currentTarget;
    if(!dialog.open)return;
    const complete=dialog.classList.contains('kb-payment-complete');
    if((complete||historyPrintRow)&&e.key==='Tab'&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.defaultPrevented){
      const controls=Array.from(dialog.querySelectorAll('button:enabled,select:enabled'))
        .filter(control=>control.getClientRects().length);
      const boundary=e.shiftKey?controls[0]:controls.at(-1);
      if(e.target===boundary||!controls.includes(e.target)){
        e.preventDefault();
        (e.shiftKey?controls.at(-1):controls[0])?.focus();
      }
      return;
    }
    if(ignoreDialogKey(e))return;
    if(e.key==='Enter'){
      if(e.repeat)e.preventDefault();
      if(complete)e.stopPropagation();
      return;
    }
    const arrows=historyPrintRow?['ArrowLeft','ArrowRight','ArrowUp','ArrowDown']:['ArrowLeft','ArrowRight'];
    if(!arrows.includes(e.key))return;
    const selector=historyPrintRow?'[data-kb-print]:enabled':'.kb-print-options button:enabled';
    const buttons=Array.from(dialog.querySelectorAll(selector))
      .filter(button=>button.getClientRects().length);
    const index=buttons.indexOf(e.target);
    if(index<0)return;
    e.preventDefault();
    if(complete)e.stopPropagation();
    const forward=e.key==='ArrowRight'||e.key==='ArrowDown';
    buttons[(index+(forward?1:-1)+buttons.length)%buttons.length].focus();
  });
  $('print-choice')?.addEventListener('close',e=>{
    if(!e.currentTarget.open&&e.currentTarget.classList.contains('kb-payment-complete')&&
      root.isConnected&&!root.querySelector('dialog[open]'))search.focus({preventScroll:true});
  });
  $('printer-list')?.addEventListener('change',event=>{
    const printer=event.target.value;
    if(!printer)return;
    try {
      localStorage.setItem('kotPrinter',printer);
      $('printer-field').hidden=true;
      $('print-error').textContent='';
      $('printer-setup').focus();
    } catch { $('print-error').textContent='This browser could not save the printer. Use browser printing.'; }
  });
  let shiftAlone=false;
  const editable=e=>e.target===waiterTrigger||e.target?.closest?.('input,textarea,select,button,a,[contenteditable],dialog');
  function shortcut(e) {
    if(!root.isConnected){document.removeEventListener('keydown',shortcut);document.removeEventListener('keyup',shortcut);return;}
    if(document.documentElement.classList.contains('zk-billing-pending')||document.getElementById('posCloseSessionOverlay')){shiftAlone=false;return;}
    if(e.type==='keyup'){
      if(e.key==='Shift'&&shiftAlone&&!editable(e)&&!root.querySelector('dialog[open]'))sendToKitchen();
      if(e.key==='Shift')shiftAlone=false;
      return;
    }
    if(e.key!=='Shift')shiftAlone=false;
    if(e.key==='Escape'&&waiterMenu.open){
      e.preventDefault();closeWaiterMenu();return;
    }
    if(e.key==='Escape'&&modesMenu.open){
      modesMenu.open=false;modesMenu.querySelector('summary').focus();return;
    }
    if(!e.repeat&&!e.isComposing&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.shiftKey&&!root.querySelector('dialog[open]')){
      if(e.key.toLowerCase()==='c'&&$('close-session')&&e.target!==waiterTrigger&&!e.target?.closest?.('input,textarea,select,[contenteditable]')){e.preventDefault();openSessionClose();return;}
      if(e.key==='F9'&&$('held-open')){e.preventDefault();$('held-open').click();return;}
      if(e.key==='F10'){e.preventDefault();showHistory();return;}
      if(e.key==='F7'&&!$('draft')?.disabled){e.preventDefault();$('draft')?.click();return;}
      if(grid&&paymentButtons.length&&/^F[2-6]$/.test(e.key)){
        e.preventDefault();paymentButtons[Number(e.key.slice(1))-2].click();return;
      }
      if(e.key==='/'&&!e.defaultPrevented&&!search.disabled) {
        const editor=e.target?.dataset.kbEdit;
        if(editor || waiterMenu.contains(e.target) || !e.target?.closest?.('input,textarea,select,[contenteditable]')) {
          e.preventDefault();
          if(!editor||commitEdit(e.target)){
            waiterMenu.open=false;
            search.focus();
          }
          return;
        }
      }
    }
    if(e.repeat||e.isComposing||e.ctrlKey||e.metaKey||e.altKey||editable(e)||root.querySelector('dialog[open]'))return;
    if(e.key==='Shift')shiftAlone=true;

    if(e.key===' '&&!e.shiftKey&&canPay()){e.preventDefault();openPayment();}
  }
  document.addEventListener('keydown',shortcut);document.addEventListener('keyup',shortcut);
  function saveBackCart() {
    if(!cart.size)return true;
    if(busy||unconfirmedOrder) {
      const message=unconfirmedOrder?unconfirmedMessage:'Wait for the current billing action to finish before leaving.';
      $('order-status').textContent=message;
      const notice=document.querySelector('#pos-idle-closed p');
      if(notice)notice.textContent=message;
      return false;
    }
    try {
      sessionStorage.setItem(backCartKey,JSON.stringify({
        order:{...orderData(),draftId,draftRevision,localOrderId,customer,billingView:grid?'grid':'list'},
        items:[...cart.values()],savedFingerprint
      }));
      return true;
    } catch {
      const message='The browser could not save this cart. Keep this page open to avoid losing the unsent items.';
      $('order-status').textContent=message;
      const notice=document.querySelector('#pos-idle-closed p');
      if(notice)notice.textContent=message;
      return false;
    }
  }
  backLink.addEventListener('click',event=>{
    if(!saveBackCart())event.preventDefault();
  });
  function restoreBackCart() {
    try {
      const saved=JSON.parse(sessionStorage.getItem(backCartKey)||sessionStorage.getItem(legacyBackCartKey)||'null');
      if(!saved)return false;
      restoreOrder(saved.order,saved);
      sessionStorage.removeItem(backCartKey);
      sessionStorage.removeItem(legacyBackCartKey);
      return true;
    } catch { return false; }
  }
  updatePendingSales();updateHeader();
  if(cfg.draftid)restoreServerDraft(cfg);
  else if(cfg.selectedTable||!restoreBackCart()) {
    $('table').value=cfg.selectedTable||'';
    setType(orderType);paintTax();paintSalesMode();renderCustomer();quote();
  }
  renderLocalHistory();renderHeldBills();
  saveTaxPreference();
  function connectionChanged() {
    if(!root.isConnected)return;
    updateHeader();browsePage=null;quote(false);lookup();
    if($('print-choice')?.open)updatePrintOptions();
    if(history.open)showHistory();
    if(heldOpen()){renderLocalHistory();renderHeldBills();loadHistory();}
    if(!disconnected()){warmWorkspace(true);syncDeviceOrders();saveTaxPreference();}
    else if(transportDown&&navigator.onLine&&!sessionLost) {
      clearTimeout(reconnectTimer);
      reconnectTimer=setTimeout(async()=>{
        if(!root.isConnected||!navigator.onLine||sessionLost)return;
        try {
          await request('touchSession',{},7000);
          transportDown=false;
        }catch{}
        connectionChanged();
      },8000);
    }
  }
  if(device&&!search.disabled) {
    const onBrowserConnection=()=>{
      if(!root.isConnected){
        window.removeEventListener('online',onBrowserConnection);
        window.removeEventListener('offline',onBrowserConnection);
        return;
      }
      clearTimeout(reconnectTimer);
      if(navigator.onLine)transportDown=false;
      claimOfflineOrder();
      connectionChanged();
    };
    window.addEventListener('online',onBrowserConnection);
    window.addEventListener('offline',onBrowserConnection);
    window.addEventListener('pagehide',releaseOfflineOrder);
    window.addEventListener('pageshow',claimOfflineOrder);
    claimOfflineOrder();
    window.addEventListener('storage',function updateOtherTab(event){
      if(!root.isConnected){window.removeEventListener('storage',updateOtherTab);return;}
      if(event.key?.startsWith('zenith:kot:offline:')||event.key?.startsWith('zenith:kot:draft:')){
        updatePendingSales();controls();
        if(history.open)showHistory();
        renderLocalHistory();renderHeldBills();
      }
    });
    $('instr').addEventListener('change',()=>{
      try { rememberOrder(); }
      catch(error){$('order-status').textContent=error.message;}
    });
    device.readCatalog().then(value=>{
      if(!root.isConnected)return;
      if(!catalogue)applyWorkspace(value);
      catalogRead=true;
      if(!recoverActiveOrder()&&disconnected())connectionChanged();
    }).catch(error=>{
      if(!root.isConnected)return;
      workspaceError=error.message;
      if(disconnected())quote(false);
    }).finally(()=>{
      if(root.isConnected){warmWorkspace();syncDeviceOrders();}
    });
  }
  if(paymentButtons.length) {
    let lastActivitySentAt=0, idleCloseTimer, touchVersion=0;
    const activityAbort=new AbortController();
    const keepSessionOpen=(activity=false)=>{
      activity=activity===true;
      if(!root.isConnected) {
        clearInterval(heartbeat);
        clearTimeout(idleCloseTimer);
        activityAbort.abort();
        window.removeEventListener('focus',keepSessionOpen);
        return;
      }
      if(device)claimOfflineOrder();
      if(sessionLost||disconnected())return;
      if(activity&&Date.now()-lastActivitySentAt<5000)return;
      if(activity)lastActivitySentAt=Date.now();
      const version=++touchVersion;
      syncDeviceOrders();
      request('touchSession',{activity:activity?'Y':'N'}).then(({displayEnabled,handoffUserId,open,closeReason,idleCloseAfterMs})=>{
        if(handoffUserId&&root.isConnected) {
          sessionLost=true;
          controls();
          PosTillDialogs.showHandoff(handoffUserId,()=>location.assign(backLink.href));
          return;
        }
        if(open===false&&root.isConnected) {
          sessionLost=true;
          clearInterval(heartbeat);clearTimeout(idleCloseTimer);activityAbort.abort();
          controls();
          $('order-status').textContent='This billing session has closed. Open KOT Billing again to continue.';
          if(closeReason==='IdleUnverifiedCash'||closeReason==='IdleReviewed') {
            PosTillDialogs.showIdleClose(()=>{if(saveBackCart())location.assign(backLink.href);});
            saveBackCart();
          }
          return;
        }
        if(version===touchVersion) {
          clearTimeout(idleCloseTimer);
          if(Number.isFinite(idleCloseAfterMs))idleCloseTimer=setTimeout(keepSessionOpen,Math.max(1000,idleCloseAfterMs));
        }
        if(typeof displayEnabled!=='boolean'||String(displayEnabled)===cfg.displayEnabled)return;
        cfg.displayEnabled=String(displayEnabled);
        controls();
      }).catch(()=>{});
    };
    const heartbeat=setInterval(keepSessionOpen,10000);
    for(const type of ['pointerdown','keydown','touchstart','wheel'])document.addEventListener(type,event=>{
      if(event.isTrusted)keepSessionOpen(true);
    },{capture:true,passive:true,signal:activityAbort.signal});
    window.addEventListener('focus',keepSessionOpen);
    keepSessionOpen();
  }
})();
