/* POS customer khata and credit collection workspace. Uses the existing scoped list and payment services;
   the khata only reads bills and payments, and every collection goes through the existing settle step. */
(function () {
    'use strict';
    if (window.PosCreditWorkspace) return;
    const esc = value => window.ZenithReportTools.escapeHtml(value);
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
        close:'<path d="m6 6 12 12M18 6 6 18"/>',
        people:'<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14.3a6.5 6.5 0 0 1 3.5 5.7"/>',
        bill:'<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6"/>',
        wallet:'<path d="M4 7h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM4 7a2 2 0 0 1 2-2h10M16 13h.01"/>',
        clock:'<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
        check:'<circle cx="12" cy="12" r="8.5"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
        cash:'<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6.5 9.5h.01M17.5 14.5h.01"/>',
        whatsapp:'<path d="M4 20l1.3-4A8 8 0 1 1 8.3 18.9z"/><path d="M9 9.5c0 3 2.5 5.5 5.5 5.5l1-1.5-2-1-1 .8a4 4 0 0 1-1.8-1.8l.8-1-1-2z"/>',
        print:'<path d="M7 9V3h10v6M7 17H4v-6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v6h-3M7 14h10v7H7z"/>',
        back:'<path d="M15 5l-7 7 7 7"/>'
    }[name] || '') + '</svg>';
    const paise = value => Math.round(Number(value || 0) * 100);
    const rupees = value => Number(value || 0).toLocaleString('en-IN', {minimumFractionDigits:paise(value) % 100 ? 2 : 0,maximumFractionDigits:2});
    // A khata belongs to a customer saved in Contacts. Names alone never combine distinct customer records.
    const saved = bill => Boolean(bill.customerPartyId) && !bill.customerPartyId.startsWith('WALKIN_');
    const khataHash = id => '#khata/'+encodeURIComponent(id);
    const matches = (term, values) => values.some(value => String(value||'').toLowerCase().includes(term));
    const editUrl = id => '/apps/zenith/pos/EditTransaction?transactionId='+encodeURIComponent(id);
    function customersOf(data) {
        const people=new Map();
        data.filter(saved).forEach(bill=>{if(!people.has(bill.customerPartyId))people.set(bill.customerPartyId,[]);people.get(bill.customerPartyId).push(bill);});
        return Array.from(people,([id,all])=>{
            const bills=all.filter(bill=>bill.statusId==='PtCompleted'), due=bills.filter(unpaid);
            return {id,name:all[0].customer,phone:all.find(bill=>bill.phone)?.phone||'',bills,due,total:sum(due,'outstanding'),
                late:due.some(bill=>bill.creditStatus==='Overdue'),oldest:Math.min(...due.map(bill=>bill.ts))};
        }).sort((a,b)=>b.total-a.total||a.name.localeCompare(b.name));
    }
    // Passbook lines, oldest first. The last balance always equals the sum of the bills' own balances.
    function passbook(customer) {
        const lines=[], together=new Map();
        customer.bills.forEach(bill=>{
            lines.push({ts:bill.ts,day:bill.day,bill,debit:paise(bill.grand),credit:0});
            let recorded=0;
            (bill.payments||[]).forEach(payment=>{
                recorded+=paise(payment.amount);
                // One collection for several bills is one payment in the customer's eyes.
                const key=payment.group&&payment.group+payment.method, earlier=key&&together.get(key);
                if(earlier){earlier.credit+=paise(payment.amount);return;}
                const line={ts:payment.ts||bill.ts,day:payment.day||bill.day,label:'Paid by '+(payment.method==='UPI'?'UPI':String(payment.method||'cash').replace(/([a-z])([A-Z])/g,'$1 $2').toLowerCase()),debit:0,credit:paise(payment.amount)};
                if(key)together.set(key,line);
                lines.push(line);
            });
            const unlisted=paise(bill.paid)-recorded;
            if(unlisted)lines.push({ts:bill.ts,day:bill.day,label:'Paid earlier',debit:0,credit:unlisted});
        });
        lines.sort((a,b)=>a.ts-b.ts||Number(Boolean(b.bill))-Number(Boolean(a.bill)));
        let balance=0;lines.forEach(line=>{balance+=line.debit-line.credit;line.balance=balance;});
        return lines;
    }
    async function post(action, params) {
        const token=document.querySelector('[name=moquiSessionToken]');
        const response=await fetch('/apps/zenith/pos/CreditBills/'+action,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/x-www-form-urlencoded'},
            body:new URLSearchParams({moquiSessionToken:token?token.value:'',...params})});
        if(!response.ok)throw Error('Could not do this. Refresh the page and try again.');
        const result=await response.json();
        if(!result.success)throw Error(result.error||'Could not do this. Try again.');
        return result;
    }
    async function sendKhata(customer, button) {
        button.disabled=true;
        const dialog=document.createElement('dialog');dialog.className='cbw cbw-send';dialog.setAttribute('aria-labelledby','cbw-send-title');
        dialog.innerHTML='<h2 id="cbw-send-title">Send khata to '+esc(customer.name)+'</h2><p class="cbw-send-note" role="status">Getting the message ready…</p>'
            +'<div class="cbw-send-foot"><button type="button" class="cbw-button" data-close>Cancel</button></div>';
        dialog.onclose=()=>{dialog.remove();button.disabled=false;button.focus();};
        dialog.querySelector('[data-close]').onclick=()=>dialog.close();
        document.body.append(dialog);dialog.showModal();
        const note=(text,bad)=>{const line=dialog.querySelector('.cbw-send-note');line.textContent=text;line.hidden=!text;line.classList.toggle('cbw-send-bad',Boolean(bad));};
        let message;
        try{message=await post('khataMessage',{customerPartyId:customer.id});}catch(cause){note(cause.message,true);return;}
        if(!dialog.isConnected)return;
        dialog.querySelector('.cbw-send-note').insertAdjacentHTML('beforebegin','<label>WhatsApp number<input id="cbw-send-phone" type="tel" inputmode="tel" autocomplete="off" value="'+esc(message.phone||'')+'" '+(message.phone?'readonly':'')+'/></label>'
            +'<div class="cbw-send-chat"><div>'+esc(message.text).replace(/\*([^*\n]+)\*/g,'<b>$1</b>').replace(/\n/g,'<br/>')+'</div></div>');
        dialog.querySelector('.cbw-send-foot').insertAdjacentHTML('beforeend','<button type="button" id="cbw-send-go" class="cbw-button cbw-wa">'+icon('whatsapp')+'Send on WhatsApp</button>');
        note('');
        const field=dialog.querySelector('#cbw-send-phone'), go=dialog.querySelector('#cbw-send-go');
        (message.phone?go:field).focus();
        go.onclick=async()=>{
            let digits=field.value.replace(/\D/g,'');
            if(digits.length===11&&digits[0]==='0')digits=digits.slice(1);
            if(digits.length===10)digits='91'+digits;
            if(!/^[1-9]\d{9,14}$/.test(digits)){note('Type the 10 digit WhatsApp number.',true);field.focus();return;}
            // Shop number not connected: open WhatsApp with the message typed in. The shopkeeper presses send there.
            if(!message.direct){window.open('https://wa.me/'+digits+'?text='+encodeURIComponent(message.text),'_blank','noopener');dialog.close();return;}
            go.disabled=true;note('Sending…');
            try{
                await post('sendKhata',{customerPartyId:customer.id,phone:field.value});
                note('The khata is on its way to '+customer.name+'.');go.remove();dialog.querySelector('[data-close]').textContent='Close';dialog.querySelector('[data-close]').focus();
            }catch(cause){note(cause.message,true);go.disabled=false;}
        };
    }
    function printKhata(customer, shop) {
        const cell=value=>value?rupees(value/100):'', frame=document.createElement('iframe');
        frame.style.cssText='position:fixed;width:0;height:0;border:0';frame.setAttribute('aria-hidden','true');
        frame.onload=()=>{frame.contentWindow.onafterprint=()=>frame.remove();frame.contentWindow.focus();frame.contentWindow.print();};
        frame.srcdoc='<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/><title>Khata '+esc(customer.name)+'</title><style>body{font:13px/1.45 Arial,sans-serif;color:#000;margin:0}h1{font-size:17px;margin:0}h2{font-size:15px;margin:10px 0 0}p{margin:2px 0 10px}table{width:100%;border-collapse:collapse}th,td{padding:5px 4px;border-bottom:1px solid #bbb;text-align:left}.n{text-align:right;white-space:nowrap}thead{display:table-header-group}tr{break-inside:avoid}tfoot{display:table-row-group}tfoot td{font-weight:700;font-size:15px;border:0}@page{margin:10mm}</style></head><body><h1>'
            +esc(shop)+'</h1><h2>'+esc(customer.name)+'</h2><p>'+esc(customer.phone)+'</p><table><thead><tr><th>Date</th><th>Details</th><th class="n">Bill</th><th class="n">Paid</th><th class="n">Balance</th></tr></thead><tbody>'
            +passbook(customer).map(line=>'<tr><td>'+esc(line.day)+'</td><td>'+esc(line.bill?line.bill.billNo:line.label)+'</td><td class="n">'+cell(line.debit)+'</td><td class="n">'+cell(line.credit)+'</td><td class="n">'+rupees(line.balance/100)+'</td></tr>').join('')
            +'</tbody><tfoot><tr><td colspan="4">Balance to pay</td><td class="n">₹'+rupees(customer.total)+'</td></tr></tfoot></table></body></html>';
        document.body.append(frame);
    }
    const NOBODY = 'none';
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
                if (action==='view' || action==='cancel') location.href=editUrl(bill.txId);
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
        const state = {data:[],people:[],person:'',older:false,collected:0,shop:'',find:'',search:'',customer:'',status:'outstanding',from:'',to:'',sort:'latest'};
        const canOpen = root.dataset.creditTransactions!=='false';
        const find = id => root.querySelector('#'+id);
        root.closest('.credit-bills-screen')?.classList.add('pos-credit-workspace');
        root.classList.add('cbw');
        root.innerHTML = '<header class="cbw-header"><div><h1>Customer khata</h1><p>Who has to pay you, and how much.</p></div><div class="cbw-header-actions">'
            + (root.dataset.creditBilling!=='false'?'<a class="cbw-button cbw-primary" href="/apps/zenith/pos/Terminal">+ New Credit Bill</a>':'')+'</div></header>'
            + '<nav class="cbw-tabs" aria-label="Khata views"><a id="credit-tab-customers" href="#customers">'+icon('people')+'Customers</a><a id="credit-tab-bills" href="#bills">'+icon('bill')+'Bills</a></nav>'
            + '<div id="credit-error" class="cbw-error" role="alert" hidden></div><div id="credit-stats" class="cbw-stats"></div>'
            + '<div id="credit-customers" class="cbw-khata"><section class="cbw-panel cbw-people" aria-label="Customers who owe money"><label class="cbw-search">'+icon('search')+'<input id="credit-person-search" type="search" aria-label="Search customers" placeholder="Name or phone"/></label>'
            + '<div id="credit-people"><div class="cbw-empty">Loading customers…</div></div></section>'
            + '<div class="cbw-person-side"><a class="cbw-back" href="#customers">'+icon('back')+'All customers</a><section id="credit-khata" class="cbw-panel" aria-live="polite" hidden></section></div></div>'
            + '<div id="credit-bills-view" hidden><section class="cbw-panel cbw-controls" aria-label="Credit bill filters"><div class="cbw-toolbar">'
            + '<label class="cbw-search">'+icon('search')+'<input id="credit-search" type="search" aria-label="Search credit bills" placeholder="Search bill number, customer or phone"/></label>'
            + '<button id="credit-filter-btn" class="cbw-button" type="button" aria-expanded="false" aria-controls="credit-filters">'+icon('filter')+'Filters<span id="credit-filter-count" hidden></span></button>'
            + '<label class="cbw-sort"><span>Sort</span><select id="credit-sort" aria-label="Sort credit bills"><option value="latest">Latest first</option><option value="oldest">Oldest first</option><option value="high">Highest balance</option><option value="low">Lowest balance</option><option value="overdue">Overdue first</option></select></label>'
            + '<button id="credit-export" class="cbw-button" type="button">'+icon('download')+'Export CSV</button>'
            + '<button id="credit-refresh" class="cbw-button cbw-icon" type="button" aria-label="Refresh credit bills" title="Refresh">'+icon('refresh')+'</button></div>'
            + '<form id="credit-filters" class="cbw-filters" hidden><div class="cbw-filter-fields">'
            + '<label class="cbw-customer-field" for="credit-customer">Customer<select id="credit-customer"><option value="">All customers</option></select><small>Select a customer to settle their combined balance.</small></label>'
            + '<label for="credit-status">Bill status<select id="credit-status"><option value="all">All bills</option><option value="outstanding" selected>Outstanding</option><option value="overdue">Overdue</option><option value="settled">Settled</option></select></label>'
            + '<label for="credit-from">From date<input id="credit-from" type="date"/></label><label for="credit-to">To date<input id="credit-to" type="date"/></label></div>'
            + '<div class="cbw-filter-actions"><span id="credit-filter-error" role="alert"></span><button id="credit-filter-reset" type="button" class="cbw-button">Reset</button><button class="cbw-button cbw-primary" type="submit">Apply</button></div></form>'
            + '<div id="credit-applied" class="cbw-applied" hidden></div></section>'
            + '<section id="credit-customer-summary" aria-label="Selected customer balance" hidden></section>'
            + '<section class="cbw-panel"><div class="cbw-list-heading"><h2>Credit bills</h2><span id="credit-count" aria-live="polite"></span></div>'
            + '<div id="credit-list-host" class="cbw-table-wrap" tabindex="0" role="region" aria-label="Credit bills table. Scroll horizontally for more columns."><div class="cbw-empty">Loading credit bills…</div></div></section></div>';

        const error = message => { find('credit-error').textContent=message;find('credit-error').hidden=!message; };
        function filtered() {
            const term=state.search.toLowerCase();
            return state.data.filter(b=>{
                if (state.customer===NOBODY ? saved(b) : state.customer && b.customerPartyId!==state.customer) return false;
                if (term && !matches(term,[b.billNo,b.customer,b.phone])) return false;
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
        function collect(bills) {
            if(!bills.length)return;
            if(bills.length===1){callbacks.settle(bills[0]);return;}
            const {customerPartyId,customer,phone}=bills[0];
            callbacks.settle({customerPartyId,customer,phone,billNo:'Customer total',transactionIds:bills.map(b=>b.txId),
                balances:Object.fromEntries(bills.map(b=>[b.txId,Number(b.outstanding).toFixed(2)])),outstanding:sum(bills,'outstanding')});
        }
        function paintPeople() {
            const term=state.find.toLowerCase(), nobody=state.data.filter(b=>unpaid(b)&&!saved(b));
            // The list is who has to pay. A search also finds customers who already paid everything.
            const shown=state.people.filter(c=>term?matches(term,[c.name,c.phone]):c.total>0);
            const age=c=>{const days=Math.max(0,Math.floor((Date.now()-c.oldest)/86400000));return c.due.length+(c.due.length===1?' bill, ':' bills, oldest ')+(days?days+(days===1?' day':' days'):'today');};
            find('credit-people').innerHTML=(shown.length?shown.map(c=>'<a class="cbw-person" href="'+esc(khataHash(c.id))+'"'+(c.id===state.person?' aria-current="true"':'')+'>'
                    +'<i class="cbw-face cbw-tone-'+(Array.from(c.id).reduce((n,ch)=>n+ch.charCodeAt(0),0)%5)+'" aria-hidden="true">'+esc(c.name.trim().split(/\s+/).slice(0,2).map(word=>Array.from(word)[0]).join('').toUpperCase())+'</i>'
                    +'<span class="cbw-person-name"><strong>'+esc(c.name)+'</strong><small>'+(c.due.length?age(c):'All paid')+'</small></span>'
                    +'<span class="cbw-person-amount"><strong>₹'+rupees(c.total)+'</strong>'+(c.late?'<small>Late</small>':'')+'</span></a>').join('')
                :'<div class="cbw-empty">'+(term?'No customer with this name or number.':'No customer has to pay you now.')+'</div>')
                +(nobody.length&&!term?'<div class="cbw-nobody"><span>'+nobody.length+(nobody.length===1?' bill':' bills')+' without a saved customer, ₹'+rupees(sum(nobody,'outstanding'))+'</span><button type="button" id="credit-see-nobody">See bills</button></div>':'');
            if(find('credit-see-nobody'))find('credit-see-nobody').onclick=()=>{
                Object.assign(state,{customer:NOBODY,status:'outstanding',from:'',to:'',search:''});
                find('credit-filters').reset();find('credit-search').value='';find('credit-customer').value=NOBODY;location.hash='bills';paint();
            };
        }
        function paintKhata() {
            const customer=state.people.find(c=>c.id===state.person), panel=find('credit-khata');
            panel.hidden=!customer;if(!customer)return;
            const lines=passbook(customer), skip=state.older?0:Math.max(0,lines.length-40);
            const cell=value=>value?rupees(value/100):'';
            panel.innerHTML='<div class="cbw-khata-top"><div><h2>'+esc(customer.name)+'</h2><p>'+esc(customer.phone||'No phone number saved')+'</p></div>'
                +(customer.total>0?'<div class="cbw-owes"><span>To pay</span><strong>₹'+rupees(customer.total)+'</strong></div>':'<div class="cbw-owes cbw-owes--none"><span>To pay</span><strong>All paid</strong></div>')+'</div>'
                +'<div class="cbw-khata-do"><button type="button" id="credit-khata-pay" class="cbw-button cbw-primary" '+(customer.total>0?'':'disabled')+'>'+icon('cash')+'Take payment</button>'
                +'<button type="button" id="credit-khata-send" class="cbw-button cbw-wa" '+(customer.total>0?'':'disabled')+'>'+icon('whatsapp')+'Send on WhatsApp</button>'
                +'<button type="button" id="credit-khata-print" class="cbw-button">'+icon('print')+'Print</button></div>'
                +(skip?'<button type="button" id="credit-khata-older" class="cbw-older">Show '+skip+' older lines</button>':'')
                +'<table class="cbw-passbook"><thead><tr><th scope="col" class="cbw-day">Date</th><th scope="col">Details</th><th scope="col" class="cbw-num">Bill</th><th scope="col" class="cbw-num">Paid</th><th scope="col" class="cbw-num">Balance</th></tr></thead><tbody>'
                +(skip?'<tr><td class="cbw-day"></td><td>Balance before this</td><td></td><td></td><td class="cbw-num">'+rupees(lines[skip-1].balance/100)+'</td></tr>':'')
                +lines.slice(skip).map(line=>{const day=esc(String(line.day||'').replace(' '+new Date().getFullYear(),''));return '<tr><td class="cbw-day">'+day+'</td><td>'
                    +(line.bill?(canOpen?'<a href="'+editUrl(line.bill.txId)+'">'+esc(line.bill.billNo)+'</a>':esc(line.bill.billNo)):esc(line.label))+'<small>'+day+'</small></td>'
                    +'<td class="cbw-num">'+cell(line.debit)+'</td><td class="cbw-num cbw-got">'+cell(line.credit)+'</td><td class="cbw-num cbw-after">'+rupees(line.balance/100)+'</td></tr>';}).join('')
                +'</tbody></table><div class="cbw-khata-total"><span>Balance to pay</span><strong>₹'+rupees(customer.total)+'</strong></div>';
            find('credit-khata-pay').onclick=()=>collect(customer.due);
            find('credit-khata-send').onclick=event=>sendKhata(customer,event.currentTarget);
            find('credit-khata-print').onclick=()=>printKhata(customer,state.shop);
            if(find('credit-khata-older'))find('credit-khata-older').onclick=()=>{state.older=true;paintKhata();};
        }
        // The address keeps the view, so Back, refresh and links work: #customers, #bills, #khata/<customer>.
        function show() {
            const bills=location.hash==='#bills', chosen=state.people.find(c=>khataHash(c.id)===location.hash);
            const person=chosen?.id||(state.people.some(c=>c.id===state.person)?state.person:state.people.find(c=>c.total>0)?.id||'');
            if(person!==state.person)state.older=false;
            state.person=person;
            root.classList.toggle('cbw--one',Boolean(chosen));
            find('credit-customers').hidden=bills;find('credit-bills-view').hidden=!bills;
            find('credit-tab-bills').setAttribute('aria-current',bills?'page':'false');find('credit-tab-customers').setAttribute('aria-current',bills?'false':'page');
            if(!bills){paintPeople();paintKhata();}
        }
        function paint() {
            closeMenu();
            const rows=filtered(), allUnpaid=state.data.filter(unpaid);
            find('credit-count').textContent=rows.length+' '+(rows.length===1?'bill':'bills');
            const late=allUnpaid.filter(b=>b.creditStatus==='Overdue'), lateCount=new Set(late.map(b=>saved(b)?b.customerPartyId:b.txId)).size;
            find('credit-stats').innerHTML=[['wallet','To collect',sum(allUnpaid,'outstanding')],['clock','Late, '+lateCount+(lateCount===1?' customer':' customers'),sum(late,'outstanding')],['check','Collected this month',state.collected]]
                .map(([name,label,value])=>'<div class="cbw-stat cbw-stat--'+name+'"><i>'+icon(name)+'</i><strong>₹'+rupees(value)+'</strong><span>'+label+'</span></div>').join('');
            // Resolve searches against the full scoped list so settling the last bill does not hide
            // the customer's zero balance. Names alone never combine distinct customer records.
            const term=state.search.toLowerCase();
            const matched=state.data.filter(b=>term && matches(term,[b.billNo,b.customer,b.phone]));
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
                find('credit-settle-customer').onclick=()=>collect(bills);
            }
            const active=[state.customer===NOBODY?'Bills without a saved customer':state.customer && customer?'Customer: '+customer.customer:'',({outstanding:'Outstanding',overdue:'Overdue',settled:'Settled'})[state.status]||'',state.from?'From '+state.from:'',state.to?'To '+state.to:''].filter(Boolean);
            find('credit-filter-count').hidden=!active.length;find('credit-filter-count').textContent=active.length;
            find('credit-applied').hidden=!active.length;find('credit-applied').textContent=active.join('  ·  ');
            find('credit-list-host').innerHTML=rows.length?'<table class="cbw-table"><colgroup><col class="cbw-col-bill"/><col class="cbw-col-customer"/><col class="cbw-col-due"/><col class="cbw-col-status"/><col class="cbw-col-amount"/><col class="cbw-col-paid"/><col class="cbw-col-balance"/><col class="cbw-col-actions"/></colgroup><thead><tr><th scope="col">Bill</th><th scope="col">Customer</th><th scope="col">Payment date</th><th scope="col">Status</th><th scope="col" class="cbw-num">Bill amount</th><th scope="col" class="cbw-num">Paid</th><th scope="col" class="cbw-num">Balance</th><th scope="col">Actions</th></tr></thead><tbody>'
                +rows.map((bill,index)=>{
                    const [label,tone]=status(bill);
                    const paymentDate=(bill.settledOn||bill.lastPayment||'').split(',');
                    return '<tr class="cbw-bill-row" data-tx="'+esc(bill.txId)+'"><td>'+(canOpen?'<a class="cbw-bill-number" href="'+editUrl(bill.txId)+'"':'<span class="cbw-bill-number"')+' title="'+esc(bill.billNo)+'">#'+esc(bill.billNo)+(canOpen?'</a>':'</span>')+'<small>'+esc(bill.date)+'</small></td>'
                        +'<td>'+(saved(bill)?'<a class="cbw-customer-name" href="'+esc(khataHash(bill.customerPartyId))+'" title="Open khata of '+esc(bill.customer)+'">'+esc(bill.customer)+'</a>':'<span class="cbw-customer-name cbw-muted">'+esc(bill.customer==='Walk-In'?'No name':bill.customer)+'</span>')+'<small>'+esc(bill.phone||'—')+'</small></td>'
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
                else billMenu(button,bill,canOpen);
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
                state.data=data.bills||[];state.people=customersOf(state.data);state.collected=data.paidMonthAmt;state.shop=data.shopName||'';
                const customers=new Map();state.data.forEach(b=>{if(saved(b)&&!customers.has(b.customerPartyId))customers.set(b.customerPartyId,b);});
                find('credit-customer').innerHTML='<option value="">All customers</option><option value="'+NOBODY+'">Bills without a saved customer</option>'+Array.from(customers.values()).sort((a,b)=>a.customer.localeCompare(b.customer))
                    .map(b=>'<option value="'+esc(b.customerPartyId)+'">'+esc(b.customer)+(b.phone?' · '+esc(b.phone):'')+'</option>').join('');
                if(state.customer!==NOBODY&&!customers.has(state.customer))state.customer='';
                find('credit-customer').value=state.customer;
                paint();show();
            }catch(cause){error(cause.message);if(!state.data.length)find('credit-list-host').innerHTML=find('credit-people').innerHTML='<div class="cbw-empty">Credit bills could not be loaded.</div>';}
            finally{button.disabled=false;root.removeAttribute('aria-busy');}
        }
        find('credit-refresh').onclick=refresh;
        find('credit-person-search').oninput=event=>{state.find=event.target.value.trim();paintPeople();};
        // Pressing the open tab or customer again is not a step back out of the page.
        root.addEventListener('click',event=>{const link=event.target.closest('a[href]');if(link&&link.hash&&link.hash===location.hash)event.preventDefault();});
        window.addEventListener('hashchange',()=>{show();if(root.classList.contains('cbw--one')&&root.getBoundingClientRect().top<0)root.scrollIntoView();});
        show();
        root._creditWorkspace={refresh};refresh();
    }
    window.PosCreditWorkspace={render};
})();
