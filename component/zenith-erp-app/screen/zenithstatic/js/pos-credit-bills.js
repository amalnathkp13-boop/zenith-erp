/* POS credit collection workspace. Uses the existing scoped list and payment services. */
(function () {
    'use strict';
    if (window.PosCreditWorkspace) return;
    const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const money = value => '₹' + Number(value || 0).toLocaleString('en-IN', {minimumFractionDigits:2,maximumFractionDigits:2});
    const sum = (rows, key) => rows.reduce((total, row) => total + Math.round(Number(row[key] || 0) * 100), 0) / 100;
    const unpaid = bill => bill.statusId === 'PtCompleted' && Number(bill.outstanding) > 0;
    const icon = name => '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + ({
        search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>',
        filter:'<path d="M4 7h16M7 12h10M10 17h4"/>',
        history:'<path d="M3 10a9 9 0 1 1 1 7M3 4v6h6M12 7v5l3 2"/>',
        refresh:'<path d="M20 7v5h-5M4 17v-5h5M6 7a7 7 0 0 1 12-1l2 3M4 15l2 3a7 7 0 0 0 12-1"/>',
        download:'<path d="M12 3v12m-4-4 4 4 4-4M4 16v5h16v-5"/>',
        more:'<circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/>',
        close:'<path d="m6 6 12 12M18 6 6 18"/>'
    }[name] || '') + '</svg>';
    let menu;
    function closeMenu() { if (menu) { menu.remove(); menu = null; } }
    function positionMenu() {
        if (!menu) return;
        const bounds=menu.trigger.getBoundingClientRect();
        if (!menu.trigger.isConnected || bounds.bottom<0 || bounds.top>innerHeight) { closeMenu(); return; }
        menu.style.left=Math.max(8,Math.min(innerWidth-menu.offsetWidth-8,bounds.right-menu.offsetWidth))+'px';
        menu.style.top=Math.max(8,Math.min(innerHeight-menu.offsetHeight-8,bounds.bottom+5))+'px';
    }
    document.addEventListener('click', event => { if (menu && !menu.contains(event.target) && !event.target.closest('[data-cbw-action="more"]')) closeMenu(); });
    window.addEventListener('resize', closeMenu);
    document.addEventListener('scroll', positionMenu, true);

    function billMenu(button, bill, canEdit) {
        closeMenu();
        menu = document.createElement('div'); menu.className = 'cbw-row-menu'; menu.setAttribute('role','menu'); menu.trigger=button;
        const actions = canEdit ? [['view','View / Edit Bill'],['print','Print Receipt'],['copy','Copy Bill No.'],['cancel','Cancel Bill']] : [['copy','Copy Bill No.']];
        actions.forEach(([action,label]) => {
            const item = document.createElement('button'); item.type='button'; item.textContent=label; item.setAttribute('role','menuitem');
            if (action === 'cancel') item.className='cbw-danger';
            item.onclick = () => {
                closeMenu();
                const edit='/apps/zenith/pos/EditTransaction?transactionId='+encodeURIComponent(bill.txId);
                if (action==='view' || action==='cancel') location.href=edit;
                else if (action==='print') window.open('/fop/apps/zenith/pos/ReceiptPdf?transactionId='+encodeURIComponent(bill.txId),'_blank','noopener');
                else navigator.clipboard?.writeText(bill.billNo).catch(()=>{});
            };
            menu.append(item);
        });
        document.body.append(menu);
        positionMenu();
        menu.addEventListener('keydown',event=>{
            if(event.key==='Escape'){event.preventDefault();closeMenu();button.focus();}
            if(event.key==='ArrowDown'||event.key==='ArrowUp'){
                event.preventDefault();const buttons=Array.from(menu.children), index=buttons.indexOf(document.activeElement);
                buttons[(index+(event.key==='ArrowDown'?1:buttons.length-1))%buttons.length].focus();
            }
        });
        menu.firstElementChild.focus({preventScroll:true});
    }

    function render(root, callbacks) {
        if (root._creditWorkspace) { root._creditWorkspace.refresh(); return; }
        const state = {data:[],search:'',customer:'',status:'outstanding',from:'',to:'',sort:'latest'};
        const find = id => root.querySelector('#'+id);
        root.closest('.credit-bills-screen')?.classList.add('pos-credit-workspace');
        root.classList.add('cbw');
        root.innerHTML = '<header class="cbw-header"><div><h1>Credit Bills</h1><p>Track customer balances and collect payments.</p></div><div class="cbw-header-actions">'
            + '<button id="credit-export" class="cbw-button" type="button">'+icon('download')+'Export CSV</button>'
            + '<button id="credit-refresh" class="cbw-button cbw-icon" type="button" aria-label="Refresh credit bills" title="Refresh">'+icon('refresh')+'</button>'
            + (root.dataset.creditBilling!=='false'?'<a class="cbw-button cbw-primary" href="/apps/zenith/pos/Terminal">+ New Credit Bill</a>':'')+'</div></header>'
            + '<div id="credit-error" class="cbw-error" role="alert" hidden></div><div id="credit-stats" class="cbw-stats"></div>'
            + '<section class="cbw-panel cbw-controls" aria-label="Credit bill filters"><div class="cbw-toolbar">'
            + '<label class="cbw-search">'+icon('search')+'<input id="credit-search" type="search" aria-label="Search credit bills" placeholder="Search bill number, customer or phone"/></label>'
            + '<button id="credit-filter-btn" class="cbw-button" type="button" aria-expanded="false" aria-controls="credit-filters">'+icon('filter')+'Filters<span id="credit-filter-count" hidden></span></button>'
            + '<label class="cbw-sort"><span>Sort</span><select id="credit-sort" aria-label="Sort credit bills"><option value="latest">Latest first</option><option value="oldest">Oldest first</option><option value="high">Highest balance</option><option value="low">Lowest balance</option><option value="overdue">Overdue first</option></select></label></div>'
            + '<form id="credit-filters" class="cbw-filters" hidden><div class="cbw-filter-fields">'
            + '<label class="cbw-customer-field" for="credit-customer">Customer<select id="credit-customer"><option value="">All customers</option></select><small>Select a customer to settle their combined balance.</small></label>'
            + '<label for="credit-status">Bill status<select id="credit-status"><option value="all">All bills</option><option value="outstanding" selected>Outstanding</option><option value="overdue">Overdue</option><option value="settled">Settled</option></select></label>'
            + '<label for="credit-from">From date<input id="credit-from" type="date"/></label><label for="credit-to">To date<input id="credit-to" type="date"/></label></div>'
            + '<div class="cbw-filter-actions"><span id="credit-filter-error" role="alert"></span><button id="credit-filter-reset" type="button" class="cbw-button">Reset</button><button class="cbw-button cbw-primary" type="submit">Apply</button></div></form>'
            + '<div id="credit-applied" class="cbw-applied" hidden></div></section>'
            + '<section id="credit-customer-summary" aria-label="Selected customer balance" hidden></section>'
            + '<section class="cbw-panel"><div class="cbw-list-heading"><h2>Credit bills</h2><span id="credit-count" aria-live="polite"></span></div>'
            + '<div id="credit-list-host" class="cbw-table-wrap" tabindex="0" role="region" aria-label="Credit bills table. Scroll horizontally for more columns."><div class="cbw-empty">Loading credit bills…</div></div></section>';

        const error = message => { find('credit-error').textContent=message;find('credit-error').hidden=!message; };
        function filtered() {
            const term=state.search.toLowerCase();
            return state.data.filter(b=>{
                if (state.customer && b.customerPartyId!==state.customer) return false;
                if (term && ![b.billNo,b.customer,b.phone].some(value=>String(value||'').toLowerCase().includes(term))) return false;
                if (state.status==='outstanding' && !unpaid(b)) return false;
                if (state.status==='overdue' && (!unpaid(b)||b.creditStatus!=='Overdue')) return false;
                if (state.status==='settled' && b.creditStatus!=='Settled') return false;
                const stamp=Number(b.ts||0);
                if (state.from && stamp<new Date(state.from+'T00:00:00').getTime()) return false;
                if (state.to && stamp>=new Date(state.to+'T00:00:00').setDate(new Date(state.to+'T00:00:00').getDate()+1)) return false;
                return true;
            }).sort((a,b)=>{
                if(state.sort==='oldest')return a.ts-b.ts;
                if(state.sort==='high')return Number(b.outstanding)-Number(a.outstanding)||b.ts-a.ts;
                if(state.sort==='low')return Number(a.outstanding)-Number(b.outstanding)||b.ts-a.ts;
                if(state.sort==='overdue')return Number(b.creditStatus==='Overdue')-Number(a.creditStatus==='Overdue')||b.ts-a.ts;
                return b.ts-a.ts;
            });
        }
        function status(bill) {
            if(bill.statusId!=='PtCompleted')return ['Cancelled','cancelled'];
            if(!unpaid(bill))return ['Settled','settled'];
            if(bill.creditStatus==='Overdue')return ['Overdue','overdue'];
            return Number(bill.paid)>0?['Part paid','partial']:['Unpaid','unpaid'];
        }
        function paint() {
            closeMenu();
            const rows=filtered(), allUnpaid=state.data.filter(unpaid);
            find('credit-count').textContent=rows.length+' '+(rows.length===1?'bill':'bills');
            find('credit-stats').innerHTML=[['Total outstanding',money(sum(allUnpaid,'outstanding'))],['Unpaid bills',String(allUnpaid.length)],['Overdue bills',String(allUnpaid.filter(b=>b.creditStatus==='Overdue').length)]]
                .map(([label,value])=>'<div class="cbw-stat"><span>'+label+'</span><strong>'+value+'</strong></div>').join('');
            // Resolve searches against the full scoped list so settling the last bill does not hide
            // the customer's zero balance. Names alone never combine distinct customer records.
            const term=state.search.toLowerCase();
            const matched=state.data.filter(b=>term && [b.billNo,b.customer,b.phone].some(value=>String(value||'').toLowerCase().includes(term)));
            const matchedIds=new Set(matched.map(b=>b.customerPartyId).filter(Boolean));
            const customerId=state.customer || (matchedIds.size===1?matchedIds.values().next().value:'');
            const customer=state.data.find(b=>b.customerPartyId===customerId), summary=find('credit-customer-summary');
            summary.hidden=!customer;
            if(customer){
                const bills=allUnpaid.filter(b=>b.customerPartyId===customerId), total=sum(bills,'outstanding');
                const lastSettlement=state.data.filter(b=>b.customerPartyId===customerId && b.settledOn).sort((a,b)=>(b.lastPaymentTs||0)-(a.lastPaymentTs||0))[0];
                summary.innerHTML='<div class="cbw-customer-title"><span class="cbw-eyebrow">Customer total</span><h2>'+esc(customer.customer)+'</h2><p>'+esc(customer.phone||'')+'</p>'
                    +(lastSettlement?'<p class="cbw-settlement-date">Last settled: '+esc(lastSettlement.settledOn)+'</p>':'')+'</div>'
                    +'<div class="cbw-customer-value"><span>Total outstanding</span><strong>'+money(total)+'</strong><small>'+bills.length+' unpaid '+(bills.length===1?'bill':'bills')+' · All outstanding bills for this customer</small></div>'
                    +'<button id="credit-settle-customer" class="cbw-button cbw-primary" type="button" '+(!bills.length?'disabled':'')+'>Settle Payment</button>';
                find('credit-settle-customer').onclick=()=>{
                    if(bills.length===1){callbacks.settle(bills[0]);return;}
                    if(!bills.length)return;
                    callbacks.settle({customerPartyId:customerId,customer:customer.customer,phone:customer.phone,
                        billNo:'Customer total',transactionIds:bills.map(b=>b.txId),balances:Object.fromEntries(bills.map(b=>[b.txId,Number(b.outstanding).toFixed(2)])),outstanding:total});
                };
            }
            const active=[state.customer && customer?'Customer: '+customer.customer:'',({outstanding:'Outstanding',overdue:'Overdue',settled:'Settled'})[state.status]||'',state.from?'From '+state.from:'',state.to?'To '+state.to:''].filter(Boolean);
            find('credit-filter-count').hidden=!active.length;find('credit-filter-count').textContent=active.length;
            find('credit-applied').hidden=!active.length;find('credit-applied').textContent=active.join('  ·  ');
            find('credit-list-host').innerHTML=rows.length?'<table class="cbw-table"><colgroup><col class="cbw-col-bill"/><col class="cbw-col-customer"/><col class="cbw-col-due"/><col class="cbw-col-status"/><col class="cbw-col-amount"/><col class="cbw-col-paid"/><col class="cbw-col-balance"/><col class="cbw-col-actions"/></colgroup><thead><tr><th scope="col">Bill</th><th scope="col">Customer</th><th scope="col">Payment date</th><th scope="col">Status</th><th scope="col" class="cbw-num">Bill amount</th><th scope="col" class="cbw-num">Paid</th><th scope="col" class="cbw-num">Balance</th><th scope="col">Actions</th></tr></thead><tbody>'
                +rows.map((bill,index)=>{
                    const [label,tone]=status(bill);
                    const paymentDate=(bill.settledOn||bill.lastPayment||'').split(',');
                    return '<tr class="cbw-bill-row" data-tx="'+esc(bill.txId)+'"><td><span class="cbw-bill-number" title="'+esc(bill.billNo)+'">#'+esc(bill.billNo)+'</span><small>'+esc(bill.date)+'</small></td>'
                        +'<td><span class="cbw-customer-name" title="'+esc(bill.customer)+'">'+esc(bill.customer)+'</span><small>'+esc(bill.phone||'—')+'</small></td>'
                        +'<td class="cbw-payment-date">'+esc(paymentDate[0]||'—')+(paymentDate[1]?'<small>'+esc(paymentDate[1].trim())+'</small>':'')+'</td>'
                        +'<td><span class="cbw-status cbw-status--'+tone+'">'+label+'</span>'+(unpaid(bill)&&bill.dueDate?'<small>Due '+esc(new Intl.DateTimeFormat('en-GB',{day:'2-digit',month:'short',year:'numeric'}).format(new Date(bill.dueDate+'T00:00:00')))+'</small>':'')+'</td><td class="cbw-num">'+money(bill.grand)+'</td><td class="cbw-num cbw-muted">'+money(bill.paid)+'</td>'
                        +'<td class="cbw-num cbw-balance '+(unpaid(bill)?'cbw-due-balance':'')+'">'+money(bill.outstanding)+'</td>'
                        +'<td><div class="cbw-row-actions"><button type="button" class="cbw-button cbw-settle" data-cbw-action="settle" data-index="'+index+'" aria-label="Settle Payment" '+(!unpaid(bill)?'disabled':'')+'>Settle</button>'
                        +'<button type="button" class="cbw-button cbw-icon credit-history-btn" data-cbw-action="history" data-tx="'+esc(bill.txId)+'" data-index="'+index+'" aria-label="Repayment history" title="Repayment history">'+icon('history')+'</button>'
                        +'<button type="button" class="cbw-button cbw-icon cbw-more" data-cbw-action="more" data-index="'+index+'" aria-label="More actions for '+esc(bill.billNo)+'" title="More actions">'+icon('more')+'</button></div></td></tr>';
                }).join('')+'</tbody></table>':'<div class="cbw-empty">No credit bills match these filters.</div>';
            find('credit-list-host').onclick=event=>{
                const button=event.target.closest('[data-cbw-action]');if(!button)return;
                const bill=rows[Number(button.dataset.index)];if(!bill)return;
                if(button.dataset.cbwAction==='settle')callbacks.settle(bill);
                else if(button.dataset.cbwAction==='history')callbacks.history(bill.txId);
                else billMenu(button,bill,root.dataset.creditTransactions!=='false');
            };
        }
        function filterVisibility(open) { find('credit-filters').hidden=!open;find('credit-filter-btn').setAttribute('aria-expanded',String(open)); }
        find('credit-filter-btn').onclick=()=>filterVisibility(find('credit-filters').hidden);
        find('credit-filters').onsubmit=event=>{
            event.preventDefault();
            if(find('credit-from').value && find('credit-to').value && find('credit-from').value>find('credit-to').value){find('credit-filter-error').textContent='From date must be on or before To date.';return;}
            Object.assign(state,{customer:find('credit-customer').value,status:find('credit-status').value,from:find('credit-from').value,to:find('credit-to').value});
            find('credit-filter-error').textContent='';filterVisibility(false);paint();
        };
        find('credit-filter-reset').onclick=()=>{
            Object.assign(state,{customer:'',status:'outstanding',from:'',to:'',search:''});
            find('credit-filters').reset();find('credit-search').value='';find('credit-filter-error').textContent='';paint();
        };
        find('credit-search').oninput=event=>{state.search=event.target.value.trim();paint();};
        find('credit-sort').onchange=event=>{state.sort=event.target.value;paint();};
        find('credit-export').onclick=()=>{
            const csv=value=>'"'+(typeof value==='string' && /^[=+@\-\t\r]/.test(value)?"'":'')+String(value??'').replace(/"/g,'""')+'"';
            const lines=[['Bill No','Date','Customer','Phone','Total','Paid','Outstanding','Last payment','Settled on'],...filtered().map(b=>[b.billNo,b.date,b.customer,b.phone,b.grand,b.paid,b.outstanding,b.lastPayment,b.settledOn])];
            const url=URL.createObjectURL(new Blob([lines.map(row=>row.map(csv).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
            const link=document.createElement('a');link.href=url;link.download='CreditBills_'+new Date().toISOString().slice(0,10)+'.csv';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
        };
        async function refresh() {
            closeMenu();const button=find('credit-refresh');button.disabled=true;root.setAttribute('aria-busy','true');error('');
            try{
                const data=await callbacks.load();if(!data?.success)throw Error(data?.error||'Could not load credit bills. Try Refresh.');
                state.data=data.bills||[];
                const customers=new Map();state.data.forEach(b=>{if(b.customerPartyId&&!customers.has(b.customerPartyId))customers.set(b.customerPartyId,b);});
                find('credit-customer').innerHTML='<option value="">All customers</option>'+Array.from(customers.values()).sort((a,b)=>a.customer.localeCompare(b.customer))
                    .map(b=>'<option value="'+esc(b.customerPartyId)+'">'+esc(b.customer)+(b.phone?' · '+esc(b.phone):'')+'</option>').join('');
                find('credit-customer').value=state.customer;
                if(state.customer&&!customers.has(state.customer))state.customer='';
                paint();
            }catch(cause){error(cause.message);if(!state.data.length)find('credit-list-host').innerHTML='<div class="cbw-empty">Credit bills could not be loaded.</div>';}
            finally{button.disabled=false;root.removeAttribute('aria-busy');}
        }
        find('credit-refresh').onclick=refresh;
        root._creditWorkspace={refresh};refresh();
    }
    window.PosCreditWorkspace={render};
})();
