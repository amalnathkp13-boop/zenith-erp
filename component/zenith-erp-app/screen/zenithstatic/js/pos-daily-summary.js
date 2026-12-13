/* Daily Summary uses authenticated, read-only POS projections on both application surfaces. */
(function () {
  'use strict';
  window.initPosDailySummary = function () {
    const root = document.getElementById('posDailySummary');
    if (!root || root.dataset.bound || !root.querySelector('#modalBody')) return;
    root.dataset.bound = 'true';
    root.dataset.posBase=location.pathname.replace(/\/DailySummary\/?$/, '');
    root.dataset.reportUrl=location.origin+root.dataset.posBase+'/DailySummary/reportData';
    const $ = id => root.querySelector('#' + id);
    const esc = window.ZenithReportTools.escapeHtml;
    const number = new Intl.NumberFormat('en-IN', {minimumFractionDigits:2,maximumFractionDigits:2});
    const money = value => number.format(Number(value) || 0);
    const rupee = value => '₹' + money(value);
    const cents = value => Math.round(Number(value || 0) * 100);
    const sum = (rows, key) => rows.reduce((total, row) => total + cents(row[key]), 0) / 100;
    const qty = value => new Intl.NumberFormat('en-IN', {maximumFractionDigits:3}).format(Number(value) || 0);
    const fmtDate = value => new Date(value + 'T12:00:00').toLocaleDateString('en-GB', {day:'2-digit',month:'short',year:'numeric'});
    const line = (label, value, cls='') => `<div class="line ${cls}"><span>${label}</span><strong>${value}</strong></div>`;
    const badge = (text, tone='') => `<span class="badge ${tone}"><span class="dot"></span>${esc(text)}</span>`;
    const href = (screen, params={}) => root.dataset.posBase + '/' + screen + '?' + new URLSearchParams(params);
    const link = (label, screen, params={}) => `<a class="btn small" href="${esc(href(screen, params))}">${esc(label)}</a>`;
    let report, filter='all', page=1, itemPage=1, printing=false, controller, sequence=0;
    try { report = JSON.parse(root.querySelector('[data-daily-report]').value); }
    catch (_) { $('dsError').hidden=false; $('dsError').textContent='The daily summary could not be read. Reload this page.'; return; }
    const paths = {print:'<path d="M6 8V3h12v5M6 17H3V9h18v8h-3M6 14h12v7H6z"/>',download:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>'};
    root.querySelectorAll('[data-i]').forEach(el => { el.innerHTML=`<svg viewBox="0 0 24 24" aria-hidden="true">${paths[el.dataset.i] || ''}</svg>`; });

    function reconciliation() {
      const sessions=report.sessions, pending=sessions.some(s => s.counted == null);
      return {sessions,pending,opening:sum(sessions,'opening'),cash:sum(sessions,'cash'),cashIn:sum(sessions,'cashIn'),
        cashOut:sum(sessions,'cashOut'),ledgerExpected:sum(sessions,'ledgerExpected'),refunds:sum(sessions,'unledgeredRefunds'),expected:sum(sessions,'expected'),counted:sum(sessions,'counted')};
    }
    function render() {
      const m=report.summary, r=reconciliation();
      $('date').value=report.filterDate;
      const options=[{id:'all',name:'All terminals'},...report.terminals];
      $('terminal').innerHTML=options.map(t => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('');
      $('terminal').value=report.terminalId;
      $('reportMeta').textContent=fmtDate(report.filterDate)+' · '+$('terminal').selectedOptions[0].textContent+' · '+report.organizationName;
      const open=r.sessions.filter(s => s.state==='Open').length;
      const uncounted=r.sessions.filter(s => s.state==='Cash not counted').length;
      $('reportStatus').innerHTML=!r.sessions.length ? badge('No sessions') : open ? badge(`${open} session${open===1?'':'s'} open`,'amber') : uncounted ? badge(`${uncounted} cash count${uncounted===1?'':'s'} pending`,'amber') : badge('All sessions closed','green');
      $('sales').innerHTML=line('Gross sales',rupee(m.gross))+line('Less: discounts',rupee(m.discount))+line('Less: returns',rupee(m.returns))+
        line('Net sales',rupee(m.net),'total')+line('Add: tax collected',rupee(m.tax))+
        (cents(m.adjustment)!==0 ? line('Fees / rounding adjustments',rupee(m.adjustment)) : '')+
        line('Total billed',rupee(m.total),'total')+
        `<div class="minirow"><div>Sales bills <b>${m.salesCount}</b></div><div>Returns <b>${m.returnCount}</b></div><div>Cancelled <b>${m.cancelledCount}</b></div></div>`;
      $('payments').innerHTML=`<table class="paytable"><thead><tr><th>Payment method</th><th>Transactions</th><th>Amount (₹)</th></tr></thead><tbody>${report.payments.map(p => `<tr><td>${esc(p.method)}</td><td>${p.count}</td><td>${money(p.amount)}</td></tr>`).join('')}</tbody></table>`+
        line('Total collected',rupee(m.collected),'total highlight')+`<div style="margin-top:4px">${line('New credit sales (unpaid)',rupee(m.credit))}${line('Includes earlier credit collections',rupee(m.prior))}</div>`+
        '<div class="note">Collections use saved tenders after cash change and refunds. Earlier credit collections are shown on the collection day.'+
        (m.unallocatedPaid ? ' '+rupee(m.unallocatedPaid)+' recorded paid has no saved tender; it is excluded from collections. Legacy credit uses the recorded balance.' : '')+
        ' Business day: '+esc(report.businessTimeZone || 'Asia/Kolkata')+'.</div>';
      const counted=!r.sessions.length ? '—' : r.pending ? 'Pending' : rupee(r.counted);
      const variance=!r.sessions.length ? '—' : r.pending ? 'Pending' : rupee(r.counted-r.expected);
      const items=[['Opening cash',r.sessions.length?rupee(r.opening):'—'],['Cash receipts (session ledger)',rupee(r.cash)],
        ['Cash in / out',rupee(r.cashIn)+' / '+rupee(r.cashOut)],['Session ledger expected',r.sessions.length?rupee(r.ledgerExpected):'—'],['Cash refunds (not in ledger)',rupee(r.refunds)],['Adjusted expected cash',r.sessions.length?rupee(r.expected):'—'],['Actual counted',counted],['Cash variance',variance]];
      $('recon').innerHTML=items.map(([label,value],i) => `<div class="reconitem"><span>${label}</span><b class="${value==='Pending'?'amber':label==='Cash variance'&&cents(r.counted-r.expected)===0?'green':''}"${i===2?' style="font-size:12px"':''}>${value}</b></div>`).join('');
      $('reconNote').textContent=(r.pending?'Actual cash and day-level variance become final only after all selected sessions close and their cash is counted. ':r.sessions.length?'Variance = actual counted cash − expected cash. ':'No cash sessions recorded for this date and terminal. ')+
        'Adjusted expected cash deducts completed cash refunds from the session ledger. Refund cash-outs explicitly referenced by return ID (or RET-ID) are deducted once. Unlinked cash-outs cannot be identified as refunds; review them separately. Saved session closing figures are unchanged.';
      $('txSub').textContent=`${report.records.length} records for the selected business day`;
      const categories=[...new Set(aggregateItems().map(i => i.cat))].sort();
      const previousCategory=$('itemCategory').value;
      $('itemCategory').innerHTML='<option value="all">All categories</option>'+categories.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
      $('itemCategory').value=categories.includes(previousCategory)?previousCategory:'all';
      renderRows(); renderItems();
    }
    function filtered() {
      const query=$('search').value.trim().toLowerCase(),method=$('method').value;
      return report.records.filter(r => (filter==='all'||r.type===filter)&&(method==='all'||(method==='Credit'?r.type==='Sale'&&r.paid<r.total:r.method===method))&&
        (!query||[r.id,r.reference,r.customer,r.terminal,r.type].some(v => String(v||'').toLowerCase().includes(query))));
    }
    function renderRows() {
      const all=filtered(),size=printing?Math.max(all.length,1):Number($('size').value),pages=Math.max(1,Math.ceil(all.length/size));
      page=Math.max(1,Math.min(page,pages)); const start=(page-1)*size;
      $('rows').innerHTML=all.length ? all.slice(start,start+size).map(r => `<tr><td><button type="button" class="id" data-record="${esc(r.key)}">${esc(r.id)}</button>${r.reference?`<div class="sub">Receipt ${esc(r.reference)}</div>`:''}</td><td>${esc(r.time)}</td><td>${esc(r.type)}</td><td>${esc(r.customer)}</td><td>${esc(r.method)}</td><td class="num">${r.type==='Credit collection'?'—':money(r.total)}</td><td class="num">${money(r.paid)}</td><td>${badge(r.status,['Unpaid','Part paid'].includes(r.status)?'amber':r.status==='Cancelled'?'red':r.status==='Refunded'?'blue':'green')}</td></tr>`).join('') : '<tr><td colspan="8" class="empty">No transactions match the selected filters.</td></tr>';
      $('pageInfo').textContent=all.length?`Showing ${start+1}–${Math.min(start+size,all.length)} of ${all.length} records`:'0 records';
      $('pageNum').textContent=`${page} / ${pages}`; $('prev').disabled=page<=1; $('next').disabled=page>=pages;
    }
    function aggregateItems() {
      const map=new Map();
      report.records.forEach(r => r.items.forEach(l => {
        const key=l.productId;
        if (!map.has(key)) map.set(key,{...l,sold:0,total:0,collected:0});
        const item=map.get(key); item.sold+=Number(l.sold)-Number(l.returned||0);
        item.total=(cents(item.total)+cents(l.total))/100; item.collected=(cents(item.collected)+cents(l.collected))/100;
      }));
      return [...map.values()];
    }
    function filteredItems() {
      const query=$('itemSearch').value.trim().toLowerCase(),category=$('itemCategory').value,sort=$('itemSort').value;
      return aggregateItems().filter(i => (category==='all'||i.cat===category)&&(!query||[i.name,i.sku].some(v => v.toLowerCase().includes(query))))
        .sort((a,b) => sort==='name'?a.name.localeCompare(b.name):b[sort]-a[sort]||a.name.localeCompare(b.name));
    }
    const itemCells = item => `<td class="num">${qty(item.sold)}</td><td class="num">${money(item.total)}</td><td class="num">${money(item.collected)}</td>`;
    function renderItems() {
      const all=aggregateItems(),items=filteredItems(),size=printing?Math.max(items.length,1):Number($('itemSize').value),pages=Math.max(1,Math.ceil(items.length/size));
      itemPage=Math.max(1,Math.min(itemPage,pages)); const start=(itemPage-1)*size;
      $('itemSub').textContent=`${all.length} distinct items · ${qty(all.reduce((n,x)=>n+x.sold,0))} units sold`;
      $('itemRows').innerHTML=items.length?items.slice(start,start+size).map(i => `<tr><td><button type="button" class="id" data-item="${esc(i.productId)}">${esc(i.name)}</button><span class="sku">${esc(i.sku)}</span></td>${itemCells(i)}</tr>`).join(''):'<tr><td colspan="4" class="empty">No item sales match the selected filters.</td></tr>';
      $('itemTotals').innerHTML=`<tr><td>${items.length===all.length?'Total':'Filtered total'}</td>${itemCells({sold:items.reduce((n,x)=>n+x.sold,0),total:sum(items,'total'),collected:sum(items,'collected')})}</tr>`;
      $('itemInfo').textContent=items.length?`Showing ${start+1}–${Math.min(start+size,items.length)} of ${items.length} items`:'0 items';
      $('itemPageNum').textContent=`${itemPage} / ${pages}`; $('itemPrev').disabled=itemPage<=1; $('itemNext').disabled=itemPage>=pages;
    }
    function modal(title, body) {
      $('modalTitle').textContent=title; $('modalBody').innerHTML=body;
      if (!$('modal').open) $('modal').showModal();
    }
    function showRecord(key) {
      const r=report.records.find(row => row.key===key); if(!r)return;
      const itemTable=r.items.length?`<div class="itemmodal"><h3>Items</h3><table><thead><tr><th>Item</th><th>Net qty</th><th>Bill total (₹)</th></tr></thead><tbody>${r.items.map(l => `<tr><td>${esc(l.name)}</td><td>${qty(l.sold-l.returned)}</td><td>${money(l.total)}</td></tr>`).join('')}</tbody></table></div>`:'';
      modal(r.id,line('Transaction type',esc(r.type))+line('Date / time',fmtDate(r.date)+' · '+esc(r.time))+line('Terminal',esc(r.terminal))+
        line('Customer',esc(r.customer))+line('Payment method',esc(r.method))+line('Status',esc(r.status))+
        (r.type==='Sale'?line('Gross sales',rupee(r.gross))+line('Discount',rupee(r.discount))+line('Tax',rupee(r.tax)):'')+
        line('Bill total',r.type==='Credit collection'?'—':rupee(r.total),'total')+line('Collected',rupee(r.paid))+
        (r.type==='Sale'?line('Outstanding on this day',rupee(Math.max(0,r.total-r.paid))):'')+itemTable+
        `<div class="ds-modal-actions">${r.transactionId?link('Open bill','EditTransaction',{transactionId:r.transactionId}):''}${link('Open session','EditSession',{sessionId:r.sessionId})}</div>`);
    }
    function showItem(id) {
      const item=aggregateItems().find(i => i.productId===id); if(!item)return;
      const rows=report.records.flatMap(r => r.items.filter(l => l.productId===id).map(l => ({r,l})));
      modal(item.name,`<div class="note">${esc(item.sku)} · ${esc(item.cat)} · ${fmtDate(report.filterDate)}</div>`+
        line('Quantity sold',qty(item.sold))+line('Bill total',rupee(item.total),'total')+line('Collected',rupee(item.collected))+
        `<div class="itemmodal"><h3>Related transactions</h3><table><thead><tr><th>Bill / reference</th><th>Qty sold</th><th>Bill total (₹)</th><th>Collected (₹)</th></tr></thead><tbody>${rows.map(({r,l}) => `<tr><td><button type="button" class="detail-link" data-record="${esc(r.key)}">${esc(r.id)}</button></td><td>${qty(l.sold)}</td><td>${money(l.total)}</td><td>${money(l.collected)}</td></tr>`).join('')}</tbody></table></div>`);
    }
    function viewSessions() {
      modal('POS sessions',report.sessions.length?`<div class="note" style="margin:0 0 10px">${fmtDate(report.filterDate)} · expected cash is adjusted for native cash refunds; saved ledger figures remain unchanged.</div>`+
        report.sessions.map(s => `<div style="border:1px solid var(--border);border-radius:8px;padding:12px;margin-bottom:10px"><div class="sectionhead"><strong>${esc(s.id)} · ${esc(s.terminal)}</strong>${badge(s.state,s.state==='Closed'?'green':'amber')}</div>`+
          line('Cashier',esc(s.cashier))+line('Opening cash',rupee(s.opening))+line('Net cash collections',rupee(s.cash))+line('Cash in',rupee(s.cashIn))+line('Cash out',rupee(s.cashOut))+
          line('Session ledger expected',rupee(s.ledgerExpected))+line('Cash refunds (not in ledger)',rupee(s.unledgeredRefunds))+line('Adjusted expected cash',rupee(s.expected),'total')+line('Actual counted',s.counted==null?'Pending':rupee(s.counted))+line('Variance',s.counted==null?'Pending':rupee(s.counted-s.expected))+
          `<div class="ds-modal-actions">${link('Open session','EditSession',{sessionId:s.id})}</div></div>`).join(''):'No sessions for the selected day.');
    }
    async function load() {
      controller?.abort(); controller=new AbortController(); const currentController=controller, serial=++sequence;
      const url=new URL(root.dataset.reportUrl,location.origin); url.searchParams.set('filterDate',$('date').value); if($('terminal').value!=='all')url.searchParams.set('terminalId',$('terminal').value);
      $('dsError').hidden=true; root.setAttribute('aria-busy','true');
      root.querySelectorAll('#print,#export,#exportTx,#exportItems').forEach(b => {b.disabled=true;});
      const timeout=setTimeout(()=>currentController.abort(),45000);
      try {
        const response=await fetch(url,{credentials:'same-origin',headers:{Accept:'application/json'},signal:currentController.signal});
        const body=await response.json().catch(()=>null);
        if(serial!==sequence||!root.isConnected)return;
        if(!response.ok||!body?.success)throw Error(body?.errors?.join(' ')||'The daily summary could not be loaded. Check your login and retry.');
        report=body.report; page=1; itemPage=1; render();
        const current=new URL(location.href); current.searchParams.set('filterDate',report.filterDate);
        if(report.terminalId==='all')current.searchParams.delete('terminalId');else current.searchParams.set('terminalId',report.terminalId);
        history.replaceState(history.state,'',current);
      } catch(error) {
        if(serial!==sequence||!root.isConnected)return;
        $('date').value=report.filterDate; $('terminal').value=report.terminalId;
        $('dsError').textContent=error.name==='AbortError'?'Loading timed out. Choose the date or terminal again to retry.':error.message;
        $('dsError').hidden=false;
      } finally {
        clearTimeout(timeout);
        if(serial===sequence){root.removeAttribute('aria-busy');root.querySelectorAll('#print,#export,#exportTx,#exportItems').forEach(b=>{b.disabled=false;});}
      }
    }
    function download(name, rows) {
      window.ZenithReportTools.downloadCsv(name+'_'+report.filterDate+'.csv', rows);
    }
    const txCsv = rows => [['Bill / reference','Date','Time','Terminal','Type','Customer','Payment','Gross','Discount','Tax','Bill total','Collected','Status'],...rows.map(r => [r.id,r.date,r.time,r.terminal,r.type,r.customer,r.method,r.gross,r.discount,r.tax,r.total,r.paid,r.status])];
    const itemCsv = items => [['Item','SKU','Quantity sold','Bill total INR','Collected INR'],...items.map(i => [i.name,i.sku,i.sold,i.total,i.collected]),['Total','',items.reduce((n,x)=>n+x.sold,0),sum(items,'total'),sum(items,'collected')]];
    function exportReport() {
      const m=report.summary,r=reconciliation();
      download('IdeaERP_Daily_Summary',[['Daily summary',report.organizationName],['Business date',report.filterDate],['Terminal',$('terminal').selectedOptions[0].textContent],
        ['Sales summary','Amount INR'],['Gross sales',m.gross],['Discounts',m.discount],['Returns',m.returns],['Net sales',m.net],['Tax',m.tax],['Fees / rounding adjustments',m.adjustment],['Total billed',m.total],
        ['Sales bills',m.salesCount],['Returns count',m.returnCount],['Cancelled',m.cancelledCount],['Total collected',m.collected],['Recorded paid without saved tender',m.unallocatedPaid || 0],['New credit sales',m.credit],['Earlier credit collections',m.prior],
        ...report.payments.map(p => [p.method,p.amount]),['Opening cash',r.opening],['Cash in',r.cashIn],['Cash out',r.cashOut],['Session ledger expected',r.ledgerExpected],['Cash refunds (not in ledger)',r.refunds],['Adjusted expected cash',r.expected],
        ['Actual counted',!r.sessions.length?'No sessions':r.pending?'Pending':r.counted],['Variance',!r.sessions.length?'No sessions':r.pending?'Pending':r.counted-r.expected],
        [],['Item-wise sales'],...itemCsv(aggregateItems()),[],['Transactions'],...txCsv(report.records)]);
    }
    let printState;
    function preparePrint() {
      if(!root.isConnected || printState)return;
      printState={page,itemPage,filter,search:$('search').value,method:$('method').value,itemSearch:$('itemSearch').value,itemCategory:$('itemCategory').value};
      printing=true;page=1;itemPage=1;filter='all';$('search').value='';$('method').value='all';$('itemSearch').value='';$('itemCategory').value='all';renderRows();renderItems();
    }
    function restorePrint() {
      if(!printState)return;
      printing=false;({page,itemPage,filter}=printState);$('search').value=printState.search;$('method').value=printState.method;$('itemSearch').value=printState.itemSearch;$('itemCategory').value=printState.itemCategory;printState=null;renderRows();renderItems();
    }
    window.cleanupPosDailyPrint?.();
    window.addEventListener('beforeprint',preparePrint);window.addEventListener('afterprint',restorePrint);
    window.cleanupPosDailyPrint=()=>{window.removeEventListener('beforeprint',preparePrint);window.removeEventListener('afterprint',restorePrint);};
    function printReport() { window.print(); }
    root.addEventListener('click',event => {
      const record=event.target.closest('[data-record]'),item=event.target.closest('[data-item]');
      if(record)showRecord(record.dataset.record); else if(item)showItem(item.dataset.item);
      const segment=event.target.closest('[data-filter]');
      if(segment){filter=segment.dataset.filter;page=1;$('method').value='all';root.querySelectorAll('[data-filter]').forEach(b=>b.classList.toggle('active',b===segment));renderRows();}
      if(event.target.closest('[data-view=sessions]'))viewSessions();
    });
    $('date').addEventListener('change',load); $('terminal').addEventListener('change',load);
    $('search').addEventListener('input',()=>{page=1;renderRows();});
    ['method','size'].forEach(id=>$(id).addEventListener('change',()=>{page=1;renderRows();}));
    $('prev').onclick=()=>{page--;renderRows();};$('next').onclick=()=>{page++;renderRows();};
    $('itemSearch').addEventListener('input',()=>{itemPage=1;renderItems();});
    ['itemCategory','itemSort','itemSize'].forEach(id=>$(id).addEventListener('change',()=>{itemPage=1;renderItems();}));
    $('itemPrev').onclick=()=>{itemPage--;renderItems();};$('itemNext').onclick=()=>{itemPage++;renderItems();};
    $('close').onclick=$('close2').onclick=()=>$('modal').close();
    $('modal').addEventListener('click',event=>{if(event.target===$('modal'))$('modal').close();});
    $('export').onclick=exportReport;$('exportTx').onclick=()=>download('IdeaERP_Transactions',txCsv(filtered()));
    $('exportItems').onclick=()=>download('IdeaERP_Item_Sales',itemCsv(filteredItems()));$('print').onclick=printReport;
    render();
  };
  function boot() {
    window.initPosDailySummary();
    // Full documents and Quasar navigation insert the report at different times.
    // Do not depend on an inline image handler being retained by the renderer.
    const observer = new MutationObserver(() => window.initPosDailySummary());
    observer.observe(document.body, {childList:true,subtree:true});
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',boot);
  else boot();
})();
