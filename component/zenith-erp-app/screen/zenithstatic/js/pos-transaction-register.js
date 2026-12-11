(() => {
'use strict';

const icons = {
    "grid": "<rect x=\"3\" y=\"3\" width=\"7\" height=\"7\"/><rect x=\"14\" y=\"3\" width=\"7\" height=\"7\"/><rect x=\"3\" y=\"14\" width=\"7\" height=\"7\"/><rect x=\"14\" y=\"14\" width=\"7\" height=\"7\"/>",
    "receipt": "<path d=\"M5 3h14v18l-3-2-4 2-4-2-3 2zM8 7h8M8 11h8M8 15h4\"/>",
    "sliders": "<path d=\"M3 6h18M3 12h18M3 18h18M8 3v6M16 9v6M9 15v6\"/>",
    "search": "<circle cx=\"10\" cy=\"10\" r=\"6.5\"/><path d=\"m15 15 5 5\"/>",
    "print": "<path d=\"M6 8V3h12v5M6 17H3V9h18v8h-3M6 14h12v7H6z\"/>",
    "download": "<path d=\"M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5\"/>"
};

const defs = {
    tx: [['id','ID'],['bill','Bill Number'],['type','Type'],['source','Source'],['datetime','Date & Time'],
        ['terminal','Terminal'],['customer','Customer'],['tax','Tax (₹)',true],['total','Payable (₹)',true],['status','Status']],
    reg: [['bill','Bill Number'],['status','Status'],['datetime','Date & Time'],['terminal','Terminal'],
        ['total','Sales Value before rounding (₹)',true],['ref','Transaction'],['action','Action']]
};
const blank = () => ({q:'',from:'',to:'',terminal:'',status:'',type:'',source:'',min:'',max:''});
const escape = value => String(value ?? '').replace(/[&<>"']/g, char =>
    ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const filterLabels = {from:'From',to:'To',terminal:'Terminal',status:'Status',type:'Type',source:'Source',min:'Min amount',max:'Max amount'};
function mount(root) {
    const $ = id => root.querySelector('#' + id);
    const states = Object.fromEntries(['tx','reg'].map(key => [key,{
        f:blank(),page:1,size:20,sort:key === 'tx' ? 'datetime' : 'bill',dir:key === 'tx' ? -1 : 1,
        cols:defs[key].map(column => column[0])
    }]));
    const request = new AbortController();
    const modal = $('modal');
    let data = {terminals:[],currency:'INR',scope:'',sequences:[]}, tx = [], reg = [], saved = [], printing = false, toastTimer, loadVersion = 0;
    const requestedView = new URLSearchParams(location.search).get('view');
    let view = ['tx','reg'].includes(requestedView) ? requestedView : root.dataset.initialView;
    let formatter;
    const state = () => states[view];
    const money = value => formatter.format(value);
    const icon = name => '<svg viewBox="0 0 24 24" aria-hidden="true">' + (icons[name] || icons.grid) + '</svg>';
    root.querySelectorAll('[data-i]').forEach(element => { element.innerHTML = icon(element.dataset.i); });
    const dateLabel = row => row.date ? row.date.split('-').reverse().join('-') + (row.time ? ' ' + row.time : '') : '—';
    const match = (row, f, ignoreStatus = false) => {
        const query = f.q.trim().toLocaleLowerCase();
        return (!query || [row.bill,row.id,row.ref,row.customer,row.terminal,row.status,row.source].join(' ').toLocaleLowerCase().includes(query)) &&
            (row.status === 'Unused' || ((!f.from || row.date && row.date >= f.from) && (!f.to || row.date && row.date <= f.to))) &&
            (!f.terminal || row.terminalId === f.terminal) &&
            (ignoreStatus || !f.status || (f.status === 'Gaps' ? row.status === 'Unused' : row.status === f.status)) &&
            (!f.type || row.type === f.type) && (!f.source || row.source === f.source) &&
            (f.min === '' || row.total != null && row.total >= Number(f.min)) &&
            (f.max === '' || row.total != null && row.total <= Number(f.max));
    };
    function rows() {
        const s = state();
        return (view === 'tx' ? tx : reg).filter(row => match(row,s.f)).sort((a,b) => {
            const value = row => s.sort === 'datetime' ? row.date + ' ' + row.time : row[s.sort] ?? '';
            const x = value(a), y = value(b);
            return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y),undefined,{numeric:true})) * s.dir;
        });
    }
    function status(row) {
        const tone = {Completed:'green',Issued:'green',Credit:'blue',Held:'amber',Voided:'red',Cancelled:'red',Unused:'amber'}[row.status] || '';
        return '<span class="statuspill ' + tone + '">' + escape(row.status === 'Credit' ? 'Credit · Due ' + money(row.due) : row.status) + '</span>';
    }
    function cell(row,key) {
        if (key === 'status') return status(row);
        if (key === 'datetime') return escape(dateLabel(row));
        if (['total','tax'].includes(key)) return row[key] == null ? '—' : money(row[key]);
        if (key === 'bill' || key === 'id') return '<button class="id" data-detail="' + escape(row.key) + '">' + escape(row[key] || 'Unnumbered') + '</button>';
        if (key === 'ref') return row.ref ? '<a class="id" href="' + root.dataset.posRoot + 'EditTransaction?transactionId=' + encodeURIComponent(row.ref) + '">' + escape(row.ref) + '</a>' : '—';
        if (key === 'action') return '<button class="detail-link" data-detail="' + escape(row.key) + '">View details</button>';
        return escape(row[key] || '—');
    }
    function render() {
        const s = state(), f = s.f, list = rows(), pages = Math.max(1,Math.ceil(list.length / s.size));
        s.page = Math.min(Math.max(1,s.page),pages);
        ['tx','reg'].forEach(key => {
            $(key === 'tx' ? 'txTab' : 'regTab').classList.toggle('active',view === key);
            $(key === 'tx' ? 'txTab' : 'regTab').setAttribute('aria-pressed',String(view === key));
        });
        $('viewNote').textContent = view === 'tx' ? 'Sales and payment records' : 'Bill number audit';
        $('search').placeholder = view === 'tx' ? 'Search bill no., ID or customer...' : 'Search bill number or transaction ID...';
        $('search').value = f.q;
        $('size').value = s.size;
        $('registerSummary').hidden = view !== 'reg';
        const chips = Object.entries(filterLabels).filter(([key]) => f[key] !== '');
        $('filterCount').hidden = !chips.length;
        $('filterCount').textContent = chips.length;
        $('chips').innerHTML = chips.map(([key,label]) => '<button class="chip" data-clear="' + key + '">' +
            label + ': ' + escape(key === 'terminal' ? data.terminals.find(t => t.id === f[key])?.name : f[key]) + ' ×</button>').join('');
        if (view === 'reg') {
            const base = reg.filter(row => match(row,f,true));
            const stats = [['',data.completeScope ? 'Total numbers' : 'Recorded numbers','blue'],['Issued','Issued','green'],['Held','Held','amber'],
                ['Voided','Voided','red'],['Unused','Unused','amber']];
            $('stats').innerHTML = stats.map(([key,label,tone]) => '<button class="stat ' + (f.status === key ? 'active' : '') +
                '" data-status="' + key + '" ' + (key === 'Unused' && !data.completeScope ? 'disabled' : '') + '><span>' + label + '</span><b class="' + tone + '">' +
                (key === 'Unused' && !data.completeScope ? '—' : (key ? base.filter(row => row.status === key) : base).reduce((sum,row) => sum + BigInt(row.count || 1),0n).toString()) + '</b></button>').join('');
            $('gaps').textContent = f.status === 'Gaps' ? 'Show all numbers' : 'Gaps only';
            $('gaps').classList.toggle('primary',f.status === 'Gaps');
            $('gaps').disabled = !data.completeScope;
        }
        const columns = defs[view].filter(([key]) => s.cols.includes(key));
        $('thead').innerHTML = '<tr>' + columns.map(([key,label,numeric]) => '<th class="' + (numeric ? 'num' : '') + '">' +
            (key === 'action' ? label : '<button data-sort="' + key + '">' + label + '<span class="sortmark ' +
            (s.sort === key ? 'on' : '') + '">' + (s.sort === key ? s.dir === 1 ? '▲' : '▼' : '↕') + '</span></button>') + '</th>').join('') + '</tr>';
        const subset = printing ? list : list.slice((s.page-1) * s.size,s.page * s.size);
        $('tbody').innerHTML = subset.length ? subset.map(row => '<tr>' + columns.map(([key,label,numeric]) =>
            '<td class="' + (numeric ? 'num' : '') + '">' + cell(row,key) + '</td>').join('') + '</tr>').join('') :
            '<tr><td colspan="' + columns.length + '" class="empty">No records match your filters. <button class="detail-link" data-reset>Reset filters</button></td></tr>';
        const start = list.length ? (s.page-1) * s.size + 1 : 0;
        $('showing').textContent = 'Showing ' + start + '–' + Math.min(s.page * s.size,list.length) + ' of ' + list.length + (view === 'tx' ? ' transactions' : ' register rows (unused ranges summarized)');
        $('pageNum').textContent = s.page;
        $('pageNum').disabled = true;
        $('first').disabled = $('prev').disabled = s.page === 1;
        $('next').disabled = $('last').disabled = s.page === pages;
        $('printhead').textContent = (view === 'tx' ? 'Transactions' : 'Bill Register') + ' · ' + data.scope + ' · ' + list.length + ' records · ' +
            (f.from || 'All dates') + (f.to ? ' to ' + f.to : '');
    }
    function notify(message) {
        $('toast').textContent = message;
        $('toast').hidden = false;
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => { $('toast').hidden = true; },2300);
    }
    function openModal(title,body,footer = '<button class="btn" data-dismiss>Close</button>') {
        $('modalTitle').textContent = title;
        $('modalBody').innerHTML = body;
        $('modalFoot').innerHTML = footer;
        if (!modal.open) modal.showModal();
    }
    const options = (values,chosen) => values.map(([key,label]) => '<option value="' + escape(key) + '" ' +
        (key === chosen ? 'selected' : '') + '>' + escape(label) + '</option>').join('');
    function field(key,label,type,values = []) {
        const value = state().f[key];
        return '<label class="field">' + label + (type === 'select' ? '<select name="' + key + '" aria-label="' + label + '">' +
            options([['','All'],...values],value) + '</select>' : '<input name="' + key + '" aria-label="' + label + '" type="' + type + '" value="' +
            escape(value) + '" ' + (type === 'number' ? 'step="0.01"' : '') + '>') + '</label>';
    }
    function openFilters() {
        const statuses = [...new Set((view === 'tx' ? tx : reg).map(row => row.status))].sort();
        const terminalOptions = data.terminals.map(t => [t.id,t.name]);
        openModal('Filters','<form id="filterForm"><div class="fieldgrid">' +
            field('from','From date','date') + field('to','To date','date') +
            field('terminal','Terminal','select',terminalOptions) + field('status','Status','select',[...statuses.map(s => [s,s]),...(view === 'reg' ? [['Gaps','Gaps']] : [])]) +
            (view === 'tx' ? field('type','Transaction type','select',[...new Set(tx.map(t => t.type))].sort().map(t => [t,t])) +
                field('source','Source','select',[['POS','POS'],['KOT','KOT']]) : '') +
            field('min','Minimum amount (' + escape(data.currency) + ')','number') + field('max','Maximum amount (' + escape(data.currency) + ')','number') +
            '</div><div class="error" id="filterError" role="alert"></div></form>',
            '<button class="btn left" data-clear-form>Clear parameters</button><button class="btn" data-dismiss>Cancel</button><button class="btn primary" data-apply-filters>Apply filters</button>');
    }
    function openColumns() {
        openModal('Customize columns','<div class="checklist">' + defs[view].map(([key,label]) =>
            '<label><input type="checkbox" value="' + key + '" ' + (state().cols.includes(key) ? 'checked ' : '') +
            (key === 'bill' ? 'disabled' : '') + '>' + label + '</label>').join('') + '</div>',
            '<button class="btn left" data-default-cols>Restore defaults</button><button class="btn" data-dismiss>Cancel</button><button class="btn primary" data-apply-cols>Apply</button>');
    }
    function saveStorage() {
        try { localStorage.setItem(data.storageKey,JSON.stringify(saved)); }
        catch (error) { notify('Browser storage is unavailable. Saved finds will last for this visit.'); }
    }
    function openSaved() {
        const list = saved.map((find,index) => ({...find,index})).filter(find => find.view === view);
        openModal('Saved finds','<label class="field">Save current search and filters<input id="findName" maxlength="60" placeholder="e.g. Credit bills"></label>' +
            '<button class="btn primary" style="margin-top:9px" data-save-find>Save current view</button><div style="margin-top:14px">' +
            (list.length ? list.map(find => '<div class="savedrow"><strong>' + escape(find.name) + '</strong><div><button class="btn small" data-use="' +
                find.index + '">Apply</button><button class="btn small" data-delete="' + find.index + '">Remove</button></div></div>').join('') :
                '<span class="muted">No saved finds for this view.</span>') + '</div>');
    }
    function detail(key,currentView = view) {
        const row = (currentView === 'tx' ? tx : reg).find(item => item.key === key);
        if (!row) return;
        const fields = currentView === 'tx' ? [['Transaction ID',row.id],['Date & time',dateLabel(row)],['Customer',row.customer],
            ['Terminal',row.terminal],['Source',row.source],['Type',row.type],['Tax',money(row.tax)],['Bill total',money(row.total)],
            ['Collected',money(row.paid)],['Outstanding',money(row.due)]] : [['Sequence',row.sequence],['Store',data.scope],
            ['Date & time',dateLabel(row)],['Terminal',row.terminal || '—'],['Sales value before rounding',row.total == null ? '—' : money(row.total)],['Transaction ID',row.ref || '—']];
        const cross = currentView === 'tx' ? reg.find(item => item.ref === row.id) : tx.find(item => item.id === row.ref);
        const transactionId = currentView === 'tx' ? row.id : row.ref;
        openModal(currentView === 'tx' ? 'Transaction details' : 'Bill number details',
            '<div class="detail-title"><strong>' + escape(row.bill || 'Unnumbered transaction') + '</strong>' + status(row) +
            '</div><div class="details">' + fields.map(([label,value]) => '<div class="detail"><span>' + label + '</span><b>' +
            escape(value) + '</b></div>').join('') + '</div>' + (row.reason ? '<div class="callout">' + escape(row.reason) + '</div>' : ''),
            '<button class="btn left" data-cross="' + escape(cross?.key || '') + '" data-view="' + (currentView === 'tx' ? 'reg' : 'tx') + '" ' + (!cross ? 'disabled' : '') + '>' +
            (currentView === 'tx' ? 'View bill register entry' : 'View transaction') + '</button>' +
            (transactionId ? '<a class="btn primary" href="' + root.dataset.posRoot + 'EditTransaction?transactionId=' + encodeURIComponent(transactionId) + '">Open transaction</a>' : '') +
            '<button class="btn" data-dismiss>Close</button>');
    }
    function exportCsv() {
        const columns = defs[view].filter(([key]) => state().cols.includes(key) && key !== 'action');
        const quote = value => {
            let text = String(value ?? '');
            if (typeof value === 'string' && /^[\s]*[=+@-]/.test(text)) text = "'" + text;
            return '"' + text.replace(/"/g,'""') + '"';
        };
        const content = [columns.map(c => quote(c[1])).join(','),...rows().map(row => columns.map(([key]) =>
            quote(key === 'datetime' ? dateLabel(row) : key === 'status' && row.status === 'Credit' ? 'Credit - Due ' + money(row.due) : row[key] ?? '')).join(','))].join('\r\n');
        const url = URL.createObjectURL(new Blob(['\ufeff' + content],{type:'text/csv;charset=utf-8'}));
        const anchor = Object.assign(document.createElement('a'),{href:url,download:view === 'tx' ? 'POS_Transactions.csv' : 'POS_Bill_Register.csv'});
        anchor.click();
        setTimeout(() => URL.revokeObjectURL(url),1000);
        notify('CSV exported');
    }
    function reset() { state().f = blank(); state().page = 1; load(); }
    root.addEventListener('click',event => {
        const button = event.target.closest('button');
        if (!button) return;
        const d = button.dataset, s = state();
        if ('dismiss' in d) modal.close();
        if ('clear' in d) { s.f[d.clear] = ''; s.page = 1; if (['from','to'].includes(d.clear)) load(); else render(); }
        if ('sort' in d) { s.dir = s.sort === d.sort ? -s.dir : 1; s.sort = d.sort; s.page = 1; render(); }
        if ('status' in d) { s.f.status = s.f.status === d.status ? '' : d.status; s.page = 1; render(); }
        if ('detail' in d) detail(d.detail);
        if ('cross' in d) detail(d.cross,d.view);
        if ('reset' in d) reset();
        if ('clearForm' in d) { const q = s.f.q; s.f = {...blank(),q}; openFilters(); render(); }
        if ('applyFilters' in d) {
            const form = $('filterForm');
            if (!form.reportValidity()) return;
            const f = {...blank(),q:s.f.q,...Object.fromEntries(new FormData(form))};
            if (f.from && f.to && f.from > f.to || f.min !== '' && f.max !== '' && Number(f.min) > Number(f.max)) {
                $('filterError').textContent = 'Enter a valid date or amount range.'; return;
            }
            s.f = f; s.page = 1; modal.close(); load();
        }
        if ('defaultCols' in d) $('modalBody').querySelectorAll('input').forEach(input => { input.checked = true; });
        if ('applyCols' in d) { s.cols = [...$('modalBody').querySelectorAll('input:checked')].map(input => input.value); modal.close(); render(); }
        if ('saveFind' in d) {
            const name = $('findName').value.trim();
            if (!name) { $('findName').focus(); return; }
            saved.push({name,view,f:{...s.f}}); saveStorage(); openSaved(); notify('Find saved');
        }
        if ('use' in d) { s.f = {...blank(),...Object.fromEntries(Object.entries(saved[Number(d.use)].f).filter(([key,value]) => key in blank() && typeof value === 'string'))}; s.page = 1; modal.close(); load(); }
        if ('delete' in d) { saved.splice(Number(d.delete),1); saveStorage(); openSaved(); }
    });
    function switchView(next) {
        view = next;
        const url = new URL(location.href); url.searchParams.set('view',view);
        history.replaceState(history.state,'',url);
        load();
    }
    $('txTab').onclick = () => switchView('tx');
    $('regTab').onclick = () => switchView('reg');
    $('search').oninput = event => { state().f.q = event.target.value; state().page = 1; render(); };
    $('filter').onclick = openFilters;
    $('cols').onclick = openColumns;
    $('saved').onclick = openSaved;
    $('reset').onclick = reset;
    $('csv').onclick = exportCsv;
    $('gaps').onclick = () => { state().f.status = state().f.status === 'Gaps' ? '' : 'Gaps'; state().page = 1; render(); };
    $('size').onchange = event => { state().size = Number(event.target.value); state().page = 1; render(); };
    $('first').onclick = () => { state().page = 1; render(); };
    $('prev').onclick = () => { state().page--; render(); };
    $('next').onclick = () => { state().page++; render(); };
    $('last').onclick = () => { state().page = Math.ceil(rows().length / state().size); render(); };
    $('close').onclick = () => modal.close();
    $('print').onclick = () => window.print();
    const beforePrint = () => { if (data) { printing = true; render(); } };
    const afterPrint = () => { if (data) { printing = false; render(); } };
    window.addEventListener('beforeprint',beforePrint);
    window.addEventListener('afterprint',afterPrint);
    async function load() {
        const version = ++loadVersion;
        $('loadStatus').hidden = false;
        $('loadStatus').textContent = 'Loading records…';
        $('retry').hidden = true;
        root.querySelectorAll('button,input,select').forEach(control => { control.disabled = true; });
        try {
            const params = new URLSearchParams();
            if (state().f.from) params.set('fromDate',state().f.from);
            if (state().f.to) params.set('thruDate',state().f.to);
            const response = await fetch(root.dataset.snapshot + '?' + params,{cache:'no-store',signal:request.signal});
            const result = await response.json();
            if (version !== loadVersion) return;
            if (!response.ok || result.error) throw new Error(result.error || 'Could not load records.');
            data = result;
            formatter = new Intl.NumberFormat('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
            tx = data.tx;
            // Server emits one bounded row per unused range, never one row per missing number.
            reg = data.reg;
            state().f.from = data.fromDate;
            state().f.to = data.thruDate;
            try {
                const stored = JSON.parse(localStorage.getItem(data.storageKey) || '[]');
                saved = Array.isArray(stored) ? stored.filter(find => typeof find.name === 'string' && ['tx','reg'].includes(find.view) && find.f && typeof find.f === 'object') : [];
            } catch (error) { saved = []; }
            $('scopeLabel').textContent = data.scope + ' · ' + data.shop;
            $('currencyLabel').textContent = data.currency;
            $('sequenceLabel').textContent = (data.sequences.length === 1 ? 'Bill sequence · ' + data.sequences[0] : data.sequences.length + ' bill sequences') +
                ' · ' + data.scope + ' · ' + data.auditNote;
            root.querySelectorAll('button,input,select').forEach(control => { control.disabled = false; });
            $('loadStatus').hidden = true;
            render();
        } catch (error) {
            if (error.name === 'AbortError' || version !== loadVersion) return;
            $('loadStatus').textContent = error.message || 'Records could not be loaded. Check your connection and organization access.';
            $('retry').hidden = false; $('retry').disabled = false;
            $('filter').disabled = $('reset').disabled = false;
        }
    }
    $('retry').onclick = load;
    load();
    return () => {
        request.abort(); clearTimeout(toastTimer);
        window.removeEventListener('beforeprint',beforePrint); window.removeEventListener('afterprint',afterPrint);
    };
}
let mounted, cleanup;
window.ideaPosRegisterInit = () => {
    const root = document.getElementById('idea-pos-register');
    if (root === mounted) return;
    if (cleanup) cleanup();
    mounted = root;
    cleanup = root ? mount(root) : null;
};
new MutationObserver(window.ideaPosRegisterInit).observe(document.body,{childList:true,subtree:true});
window.ideaPosRegisterInit();
})();
