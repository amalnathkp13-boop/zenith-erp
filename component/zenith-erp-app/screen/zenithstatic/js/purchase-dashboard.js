(() => {
    'use strict';

    const dayMs = 86400000;
    const pageSize = 5;
    const date = value => new Date(value + 'T00:00:00Z');
    const shift = (value, days) => new Date(date(value).getTime() + days * dayMs).toISOString().slice(0,10);
    const difference = (a, b) => (date(a) - date(b)) / dayMs;
    const calendar = new Intl.DateTimeFormat('en-IN', { day:'numeric', month:'short', year:'numeric', timeZone:'UTC' });
    const monthLabel = new Intl.DateTimeFormat('en-IN', { month:'short', timeZone:'UTC' });
    const number = new Intl.NumberFormat('en-IN', { maximumFractionDigits:6 });
    const fmtDate = value => value ? calendar.format(date(value)) : '—';
    const fmtNumber = value => number.format(value);
    const sum = (rows, value) => rows.reduce((result,row) => result + Number(value(row) || 0),0);
    const escape = value => window.ZenithReportTools.escapeHtml(value);
    const empty = columns => `<tr><td colspan="${columns}" class="pd-empty">No matching records</td></tr>`;
    const pill = (label, tone) => `<span class="pd-pill pd-${tone}">${escape(label)}</span>`;
    const agingLabels = ['Not overdue','1–15 days','16–30 days','31–60 days','60+ days','No due date'];
    const agingColors = ['#43b49b','#f4bd64','#f29a5b','#e87475','#b96b8c','#a1aab8'];
    const iconPaths = {
        wallet:'<path d="M3 6h16a2 2 0 0 1 2 2v11H5a2 2 0 0 1-2-2zM3 6l13-3v3m5 5h-6v5h6"/>',
        clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
        calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18m5 5h2"/>',
        cart:'<path d="M2 3h3l3 12h11l3-8H6"/><circle cx="9" cy="20" r="1"/><circle cx="18" cy="20" r="1"/>',
        file:'<path d="M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h6"/>',
        box:'<path d="M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 5 9-5m-9 5v9"/>',
        alert:'<path d="M12 3l10 18H2zM12 9v5m0 3v1"/>',
        check:'<circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/>'
    };
    const icon = key => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPaths[key]}</svg>`;
    const table = (headers, body) => `<div class="pd-table"><table><thead><tr>${headers.map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>${body || empty(headers.length)}</tbody></table></div>`;
    const bar = (part, total, color = '#60a5fa') => `<div class="pd-mini-bar"><i style="width:${total > 0 ? Math.min(100,Math.max(0,part / total * 100)) : 0}%;background:${color}"></i></div>`;
    const viewButton = (label, view, filter = 'all', css = 'pd-btn') =>
        `<button type="button" class="${css}" data-pd-view="${view}" data-filter="${escape(filter)}">${escape(label)}</button>`;

    function mount(root) {
        const $ = selector => root.querySelector(selector);
        const node = key => $(`[data-pd-${key}]`);
        const purchase = root.dataset.purchaseRoot;
        const zenith = root.dataset.zenithRoot;
        const request = new AbortController();
        const canWrite = root.dataset.canWrite === 'true';
        const currency = node('currency'), filter = node('bill-filter'), search = node('bill-search');
        const dialog = node('dialog'), dialogBody = $('.pd-dialog-body'), dialogFooter = $('.pd-dialog-footer');
        const billHeaders = ['Bill / Supplier','Due date','Bill amount','Paid','Pending amount','Payment status','Match status','Action'];
        const periods = node('periods'), custom = periods.querySelector('details'), dates = node('dates').elements;
        let state, range = { from:'',to:'' }, formatter, compactFormatter, reportOpener, period = 'today', page = 1, pages = 1, loads = 0;
        let shownBills = [], scopedBills = [], scopedOrders = [], scopedPayments = [], open = [], activityBills = [], activityPayments = [];
        const money = value => formatter.format(value);
        const short = value => compactFormatter.format(value);
        const vendor = id => state.vendors[id] || id || '—';
        const facility = id => state.facilities[id] || 'Unassigned';
        const sameShop = row => !state.activeShop || row.shop === state.activeShop;
        const late = bill => bill.due ? difference(state.today,bill.due) : null;
        const overdue = bill => late(bill) > 0;
        const dueSoon = bill => bill.due && late(bill) <= 0 && late(bill) >= -7;
        const mismatch = bill => ['QuantityMismatch','PriceMismatch','NotMatched'].includes(bill.match);
        const approvedPending = order => ['OrderProposed','OrderPlaced','OrderProcessing'].includes(order.status);
        const age = bill => {
            if (!bill.due) return 5;
            const days = late(bill);
            return days <= 0 ? 0 : days <= 15 ? 1 : days <= 30 ? 2 : days <= 60 ? 3 : 4;
        };
        const matchesQuery = (row, query) => [row.reference,row.id,vendor(row.vendor),facility(row.shop)].join(' ').toLocaleLowerCase().includes(query);
        const link = (label, route, css = 'pd-idlink') => `<a class="${css}" href="${escape(route)}">${escape(label)}</a>`;
        const billLink = (bill, label = bill.reference) => link(label,purchase + 'EditPurchaseInvoice?invoiceId=' + encodeURIComponent(bill.id));
        const orderLink = order => link(order.reference,purchase + 'EditPurchaseOrder?orderId=' + encodeURIComponent(order.id));
        const billStatus = bill => bill.balance <= 0 ? ['Settled','green'] : overdue(bill) ? ['Overdue','red'] : dueSoon(bill) ? ['Due soon','amber'] :
            bill.paid > 0 ? ['Part paid','blue'] : ['Open','gray'];
        const matchStatus = bill => bill.match === 'FullMatch' ? ['Matched','green'] :
            mismatch(bill) ? ['Exception','amber'] : ['Not checked','gray'];

        function activityStart() {
            const today = state.today;
            if (period === 'today') return today;
            if (period === 'custom') return range.from;
            // All Time starts with the first bill, payment or completed order in view.
            if (period === 'all') return [today,...scopedBills.map(b => b.issued),...scopedPayments.map(p => p.date),...scopedOrders.map(o => o.completed)].filter(Boolean).sort()[0];
            if (period === 'week') return shift(today,-((date(today).getUTCDay() + 6) % 7));
            return period === 'year' ? today.slice(0,4) + '-01-01' : today.slice(0,7) + '-01';
        }

        const activityEnd = () => period === 'custom' ? range.to : state.today;

        function filterBills(key, query = '') {
            const term = query.trim().toLocaleLowerCase();
            const choices = { overdue, soon:dueSoon, later:bill => bill.due && late(bill) < -7, mismatch };
            const source = key === 'period' ? activityBills : key === 'all' ? scopedBills : open;
            return source.filter(bill => matchesQuery(bill,term) && (choices[key] ? choices[key](bill) :
                key.startsWith('age:') ? age(bill) === Number(key.slice(4)) : key.startsWith('vendor:') ? bill.vendor === key.slice(7) : true))
                .sort((a,b) => (a.due || '9999').localeCompare(b.due || '9999') || a.reference.localeCompare(b.reference));
        }

        function billRow(bill) {
            const days = late(bill);
            const due = !bill.due ? 'No due date' : bill.balance <= 0 ? 'Settled' : days > 0 ? `${days} days late` : days === 0 ? 'Due today' : `${-days} days left`;
            return `<tr><td>${billLink(bill)}<div class="pd-subtle">${escape(vendor(bill.vendor))} · ${escape(facility(bill.shop))}</div></td>
                <td>${fmtDate(bill.due)}<div class="pd-subtle ${overdue(bill) && bill.balance > 0 ? 'pd-red' : ''}">${due}</div></td>
                <td class="pd-num">${money(bill.amount)}</td><td class="pd-num">${money(bill.paid)}</td><td class="pd-num"><strong>${money(bill.balance)}</strong></td>
                <td>${pill(...billStatus(bill))}</td><td>${pill(...matchStatus(bill))}</td><td>${billLink(bill,'Review →')}</td></tr>`;
        }

        function renderBills() {
            shownBills = filterBills(filter.value,search.value);
            pages = Math.max(1,Math.ceil(shownBills.length / pageSize));
            page = Math.max(1,Math.min(page,pages));
            const start = (page - 1) * pageSize;
            node('bill-rows').innerHTML = shownBills.slice(start,start + pageSize).map(billRow).join('') || empty(8);
            node('bill-count').textContent = shownBills.length ? `Showing ${start + 1}–${Math.min(page * pageSize,shownBills.length)} of ${shownBills.length} bills` : '0 bills';
            node('page').textContent = `${page} / ${pages}`;
            $('[data-pd-action="prev"]').disabled = page === 1;
            $('[data-pd-action="next"]').disabled = page === pages;
        }

        function supplierRows() {
            const rows = new Map();
            for (const bill of open) {
                const row = rows.get(bill.vendor) || { id:bill.vendor, total:0, overdue:0 };
                row.total += Number(bill.balance);
                if (overdue(bill)) row.overdue += Number(bill.balance);
                rows.set(bill.vendor,row);
            }
            return [...rows.values()].sort((a,b) => b.total - a.total || vendor(a.id).localeCompare(vendor(b.id)));
        }

        function performanceRows() {
            const rows = new Map(), start = activityStart(), end = activityEnd();
            for (const order of scopedOrders.filter(o => o.completed && o.completed >= start && o.completed <= end)) {
                const row = rows.get(order.vendor) || { id:order.vendor, count:0, scheduled:0, onTime:0, lead:0, withLead:0 };
                row.count++;
                if (order.expected) { row.scheduled++; if (order.completed <= order.expected) row.onTime++; }
                if (order.created && order.completed >= order.created) { row.withLead++; row.lead += difference(order.completed,order.created); }
                rows.set(order.vendor,row);
            }
            return [...rows.values()].sort((a,b) => b.count - a.count || vendor(a.id).localeCompare(vendor(b.id)));
        }

        function orderRow(order) {
            const isLate = order.expected && order.expected < state.today && order.pending;
            const status = approvedPending(order) ? ['Approval pending','amber'] : isLate ? ['Late','red'] :
                order.pending ? ['Expected','blue'] : order.completed ? ['Received','green'] : ['Open','gray'];
            const label = order.mixedUnits ? ' lines' : '';
            return `<tr><td>${orderLink(order)}<div class="pd-subtle">${escape(vendor(order.vendor))}</div></td><td>${fmtDate(order.expected)}</td>
                <td class="pd-num">${fmtNumber(order.received)} / ${fmtNumber(order.qty)}${label}${bar(order.received,order.qty)}</td><td>${pill(...status)}</td></tr>`;
        }
        const supplierRow = (row,total) => `<tr><td>${viewButton(vendor(row.id),'bills','vendor:' + row.id,'pd-idlink')}${bar(row.total,total)}</td>
            <td class="pd-num"><strong>${money(row.total)}</strong></td><td class="pd-num"><span class="pd-red">${money(row.overdue)}</span></td></tr>`;
        const performanceRow = row => `<tr><td>${escape(vendor(row.id))}</td><td class="pd-num">${row.count}</td>
            <td class="pd-num">${row.scheduled ? Math.round(100 * row.onTime / row.scheduled) + '%' : '—'}</td>
            <td class="pd-num">${row.withLead ? (row.lead / row.withLead).toFixed(1) + ' days' : '—'}</td></tr>`;

        function drawTrend() {
            const start = activityStart(), end = activityEnd(), days = difference(end,start) + 1;
            // One bar pair a day up to a month, then a month each up to a year, then a year each.
            const cut = days <= 31 && period !== 'year' ? 10 : days <= 366 ? 7 : 4;
            const key = value => value.slice(0,cut);
            const keys = cut === 4 ? Array.from({length:end.slice(0,4) - start.slice(0,4) + 1},(_,index) => String(Number(start.slice(0,4)) + index)) :
                [...new Set(Array.from({length:days},(_,index) => key(shift(start,index))))];
            const totals = new Map(keys.map(value => [value,[0,0]]));
            for (const bill of activityBills) totals.get(key(bill.issued))[0] += Number(bill.amount);
            for (const payment of activityPayments) totals.get(key(payment.date))[1] += Number(payment.amount);
            const peak = Math.max(1,...[...totals.values()].flat());
            const unit = 10 ** Math.floor(Math.log10(peak));
            const cap = Math.ceil(peak / unit) * unit;
            const step = 475 / keys.length, width = Math.min(17,step * .32);
            let svg = '';
            for (let i=0;i<=3;i++) {
                const y = 123 - i * 35;
                svg += `<line x1="48" x2="523" y1="${y}" y2="${y}" stroke="#edf0f3"/><text x="43" y="${y + 3}" text-anchor="end">${escape(short(cap * i / 3))}</text>`;
            }
            keys.forEach((value,index) => {
                const [billed,paid] = totals.get(value);
                const label = cut === 4 ? value : cut === 7 ? monthLabel.format(date(value + '-01')) : period === 'today' ? 'Today' : value.slice(8);
                const x = 48 + step * (index + .5);
                const heights = [billed,paid].map(amount => Math.max(0,amount) / cap * 105);
                svg += `<g><title>${label}: Billed ${escape(money(billed))} · Paid ${escape(money(paid))}</title>` +
                    heights.map((height,i) => `<rect x="${i === 0 ? x - width - 1 : x + 1}" y="${123 - height}" width="${width}" height="${height}" rx="2" fill="${i === 0 ? '#60a5fa' : '#34b399'}"/>`).join('') +
                    `<text x="${x}" y="142" text-anchor="middle">${label}</text></g>`;
            });
            node('trend').innerHTML = svg;
        }

        function render() {
            const sameScope = row => row.currency === currency.value && sameShop(row);
            scopedBills = state.bills.filter(sameScope);
            scopedOrders = state.orders.filter(sameScope);
            scopedPayments = state.payments.filter(sameScope);
            open = scopedBills.filter(bill => bill.balance > 0);
            const today = state.today, start = activityStart(), end = activityEnd();
            activityBills = scopedBills.filter(bill => bill.issued && bill.issued >= start && bill.issued <= end);
            activityPayments = scopedPayments.filter(payment => payment.date >= start && payment.date <= end);
            const between = (rows,field,a,b) => rows.filter(row => row[field] && row[field] >= a && row[field] <= b);
            const payable = rows => sum(rows,bill => bill.balance), billed = rows => sum(rows,bill => bill.amount);
            const due = open.filter(dueSoon), outstanding = payable(open);
            // Same span of the previous period (Dec 1-24 vs Nov 1-24), clamped so it never runs into the current one.
            const back = new Date(date(start).getTime());
            if (period === 'month') back.setUTCMonth(back.getUTCMonth() - 1);
            else if (period === 'year') back.setUTCFullYear(back.getUTCFullYear() - 1);
            else back.setUTCDate(back.getUTCDate() - (period === 'week' ? 7 : 1));
            const prevStart = back.toISOString().slice(0,10), prevEnd = [shift(prevStart,difference(today,start)),shift(start,-1)].sort()[0];
            const spend = billed(activityBills), prevSpend = billed(between(scopedBills,'issued',prevStart,prevEnd));
            const change = prevSpend > 0 && !['all','custom'].includes(period) ? Math.round((spend - prevSpend) / prevSpend * 100) : null;
            const prevName = { today:'yesterday', week:'last week', month:'last month', year:'last year' }[period];
            const kpis = [
                ['Total purchases',money(spend),change === null ? `${activityBills.length} posted bills · selected period` :
                    `${change >= 0 ? '▲' : '▼'} ${Math.abs(change)}% vs ${prevName} · ${activityBills.length} posted bills`,'yellow','cart','period'],
                ['Total credit bill payable',money(outstanding),`${open.length} unpaid bills · all periods`,'red','wallet','open'],
                ['Due within 7 days',money(payable(due)),`${due.length} bills · includes today`,'blue','calendar','soon'],
                ['Credit bill count',open.length,'Unpaid / partially paid · all periods','green','file','open']
            ];
            node('kpis').innerHTML = kpis.map(([label,value,caption,color,glyph,key]) =>
                `<button class="pd-kpi" type="button" data-pd-view="bills" data-filter="${key}"><i class="pd-kpi-icon ${color}">${icon(glyph)}</i>
                <span class="pd-kpi-label">${escape(label)}</span><strong class="pd-kpi-value">${escape(value)}</strong><span class="pd-subtle">${escape(caption)}</span></button>`).join('');
            const aging = agingLabels.map((label,index) => [label,payable(open.filter(bill => age(bill) === index)),agingColors[index]]);
            let stop = 0;
            const gradient = aging.filter(([,amount]) => amount > 0).map(([,amount,color]) => {
                const begin = stop;
                stop += amount / outstanding * 100;
                return `${color} ${begin}% ${stop}%`;
            });
            node('donut').style.background = gradient.length ? 'conic-gradient(' + gradient.join(',') + ')' : '#edf0f4';
            node('outstanding').textContent = short(outstanding);
            node('aging').innerHTML = aging.map(([label,amount,color],index) => index === 5 && !amount ? '' :
                `<button class="pd-age" type="button" data-pd-view="bills" data-filter="age:${index}"><i class="pd-dot" style="background:${color}"></i><span>${label}</span><strong>${money(amount)}</strong></button>`).join('');
            node('billed').textContent = money(billed(activityBills));
            node('paid').textContent = money(sum(activityPayments,payment => payment.amount));
            drawTrend();
            const pending = scopedOrders.filter(o => o.pending).sort((a,b) => (a.expected || '9999').localeCompare(b.expected || '9999'));
            const queue = [
                ['Overdue bills',open.filter(overdue).length,'clock','red','bills','overdue'],
                ['RFQs awaiting quote',state.restricted || state.activeShop ? '—' : state.rfqs.length,'file','blue','rfqs','waiting'],
                ['POs to approve',scopedOrders.filter(approvedPending).length,'check','blue','orders','approval'],
                ['Pending receipts',pending.length,'box','amber','orders','receipt'],
                ['Received, not billed',scopedOrders.filter(o => o.unbilled).length,'file','green','orders','unbilled'],
                ['Bill match exceptions',open.filter(mismatch).length,'alert','red','bills','mismatch']
            ];
            const zero = count => !count || count === '—';
            node('queue').innerHTML = (queue.every(([,count]) => zero(count)) ? '<p class="pd-all-done">No pending work.</p>' : '') +
                queue.map(([label,count,glyph,tone,view,key]) =>
                `<button class="pd-row-action${zero(count) ? ' pd-zero' : ''}" type="button" data-pd-view="${view}" data-filter="${key}"><i class="pd-queue-icon pd-${tone}">${icon(glyph)}</i>
                <span><strong class="pd-${tone}">${count}</strong><small>${label}</small></span></button>`).join('');
            renderBills();
            node('suppliers').innerHTML = supplierRows().slice(0,5).map(row => supplierRow(row,outstanding)).join('') || empty(3);
            node('incoming').innerHTML = pending.slice(0,5).map(orderRow).join('') || empty(4);
            node('performance').innerHTML = performanceRows().map(performanceRow).join('') || empty(4);
            const spending = new Map(), colors = ['#60a5fa','#34b399','#f4bd64','#94a3b8'];
            for (const bill of activityBills) for (const [name,amount] of Object.entries(bill.categories || {})) {
                spending.set(name,(spending.get(name) || 0) + Number(amount));
            }
            node('categories').innerHTML = [...spending.entries()].sort((a,b) => b[1] - a[1]).map(([name,amount],index) =>
                `<div class="pd-category"><div><span>${escape(name)}</span><strong>${money(amount)}</strong></div>${bar(amount,billed(activityBills),colors[index % colors.length])}</div>`).join('') ||
                '<p class="pd-empty">No posted purchases in this period</p>';
        }

        function openReport(view, key) {
            if (!dialog.open) reportOpener = document.activeElement;
            let title, body, footer = '';
            if (view === 'bills') {
                const labels = { all:'Supplier bills',open:'Outstanding supplier bills',overdue:'Overdue supplier bills',soon:'Bills due within 7 days',
                    later:'Bills due later',mismatch:'Bill match exceptions',period:'Purchases in selected period' };
                const rows = filterBills(key);
                title = key.startsWith('age:') ? 'Payable aging · ' + agingLabels[Number(key.slice(4))] :
                    key.startsWith('vendor:') ? vendor(key.slice(7)) + ' · Unpaid bills' : labels[key];
                body = `<div class="pd-report-summary"><span><strong>${rows.length}</strong> bills</span><span>Outstanding <strong>${money(sum(rows,bill => bill.balance))}</strong></span></div>` + table(billHeaders,rows.map(billRow).join(''));
                footer = link('Purchase Invoices',purchase + 'PurchaseInvoices','pd-btn') + (canWrite ? link('New Purchase Invoice',purchase + 'CreatePurchaseInvoice','pd-btn pd-primary') : '') +
                    `<button class="pd-btn" type="button" data-pd-action="export-bill-report" data-filter="${escape(key)}">↓ CSV</button>`;
            } else if (view === 'aging') {
                title = 'Supplier payable aging report';
                const rows = agingRows();
                const totals = agingLabels.map((_,index) => sum(open.filter(bill => age(bill) === index),bill => bill.balance));
                body = `<div class="pd-report-summary"><span><strong>${open.length}</strong> bills</span><span>Total outstanding <strong>${money(sum(open,bill => bill.balance))}</strong></span></div>` +
                    '<div class="pd-aging-totals">' + agingLabels.map((label,index) => `<div><span>${label}</span><strong>${money(totals[index])}</strong></div>`).join('') + '</div>' +
                    table(['Supplier',...agingLabels,'Total'],rows.map(row => `<tr><td>${escape(vendor(row.id))}</td>` +
                        [...row.buckets,row.total].map(amount => `<td class="pd-num">${money(amount)}</td>`).join('') + '</tr>').join(''));
                footer = link('Purchase Invoices',purchase + 'PurchaseInvoices','pd-btn') + (canWrite ? link('New Purchase Invoice',purchase + 'CreatePurchaseInvoice','pd-btn pd-primary') : '') +
                    '<button class="pd-btn" type="button" data-pd-action="export-aging">↓ CSV</button>';
            } else if (view === 'orders') {
                const rows = scopedOrders.filter(o => key === 'approval' ? approvedPending(o) : key === 'receipt' ? o.pending : key === 'unbilled' ? o.unbilled : true);
                title = ({approval:'Purchase orders awaiting approval',receipt:'Pending goods receipts',unbilled:'Orders received, not fully billed'})[key] || 'Purchase orders';
                body = table(['Purchase order / Supplier','Expected','Received','Status'], rows.map(orderRow).join(''));
                footer = link('Purchase Orders',purchase + 'FindPurchaseOrder','pd-btn') + link('Goods Receipts',purchase + 'GoodsReceipt','pd-btn') +
                    (canWrite ? link('New Purchase Order',purchase + 'CreatePurchaseOrder','pd-btn') : '');
            } else if (view === 'rfqs') {
                title = 'RFQs awaiting quote';
                body = state.restricted || state.activeShop ? '<p>RFQs are tracked at organization level. Open RFQs to review them.</p>' :
                    table(['RFQ','Description','Closing date'],state.rfqs.map(row => `<tr><td>${link(row.reference,purchase + 'EditRfq?rfqId=' + encodeURIComponent(row.id))}</td>
                        <td>${escape(row.description)}</td><td>${fmtDate(row.closing)}</td></tr>`).join(''));
                footer = link('Open RFQs',purchase + 'RfqList','pd-btn');
            } else if (view === 'payments') {
                title = 'Payment history';
                const rows = [...activityPayments].sort((a,b) => b.date.localeCompare(a.date));
                body = table(['Payment','Bill','Supplier','Date','Amount'],rows.map(row => `<tr><td>${escape(row.id)}</td>
                    <td>${billLink({id:row.bill,reference:row.reference})}</td><td>${escape(vendor(row.vendor))}</td><td>${fmtDate(row.date)}</td><td>${money(row.amount)}</td></tr>`).join(''));
                footer = link('Accounting Payments',zenith + 'Accounting/Payments','pd-btn');
            } else if (view === 'suppliers') {
                title = 'Supplier outstanding summary';
                const total = sum(open,bill => bill.balance);
                body = table(['Supplier','Outstanding','Overdue'],supplierRows().map(row => supplierRow(row,total)).join(''));
                footer = link('Supplier Directory',zenith + 'Contacts/Vendors','pd-btn');
            } else if (view === 'performance') {
                title = 'Supplier delivery performance';
                body = table(['Supplier','Completed orders','On-time receipt','Average lead time'],performanceRows().map(performanceRow).join(''));
                footer = link('Vendor Evaluation',purchase + 'VendorEvaluation','pd-btn') + link('Goods Receipts',purchase + 'GoodsReceipt','pd-btn');
            } else if (view === 'reports') {
                title = 'Purchase reports';
                body = '<p class="pd-notice">Activity reports follow the selected period. Payable balances are current.</p><div class="pd-report-links">' +
                    [viewButton('Payable aging','aging'),viewButton('Supplier balances','suppliers'),viewButton('Purchases by bill','bills','period'),
                        viewButton('Payment history','payments'),viewButton('Open purchase orders','orders','receipt'),viewButton('Supplier performance','performance')].join('') + '</div>';
                footer = '<button class="pd-btn" type="button" data-pd-action="export-report">↓ CSV</button>';
            } else {
                title = 'Metric definitions';
                body = `<p><strong>Payables and aging</strong> use posted supplier bills and applied payments. Due within seven days includes today through the next seven days. Bills without a due date are shown separately.</p>
                    <p><strong>Activity</strong> uses vendor bill dates and confirmed payment dates. Weeks start Monday. Confirmed payments are counted only when linked or applied to eligible supplier bills. Amounts are shown for the selected currency.</p>
                    <p><strong>Purchase orders and receipts</strong> are based on accepted receipts against order lines. Billing links and posted linked bills offset accepted quantities. Mixed units are reported as completed lines. On-time rates use orders with an expected date.</p>
                    <p><strong>Shop scope</strong> follows the recorded bill, order, or linked receipt facility. Unassigned records are included in All Shops for users who can see that scope. RFQs are organization-wide.</p>
                    <p><strong>Match exceptions</strong> use recorded three-way matches. Product groups are read from the catalog. Ungrouped items and remaining bill charges use Unclassified.</p>`;
            }
            $('#pd-dialog-title').textContent = title;
            dialogBody.innerHTML = body;
            dialogFooter.innerHTML = footer + '<form method="dialog"><button class="pd-btn">Close</button></form>';
            if (!dialog.open) dialog.showModal();
            $('.pd-close').focus();
        }

        // Use the same eligible bills and age() boundaries as the dashboard and its CSV totals.
        function agingRows() {
            const rows = new Map();
            for (const bill of open) {
                const row = rows.get(bill.vendor) || {id:bill.vendor,buckets:agingLabels.map(() => 0),total:0};
                row.buckets[age(bill)] += Number(bill.balance);
                row.total += Number(bill.balance);
                rows.set(bill.vendor,row);
            }
            return [...rows.values()].sort((a,b) => b.total - a.total || vendor(a.id).localeCompare(vendor(b.id)));
        }

        function csv(filename, rows) {
            const quote = value => {
                const data = typeof value === 'string' && /^[\s]*[=+@-]|^[\t\r\n]/.test(value) ? "'" + value : String(value ?? '');
                return '"' + data.replace(/"/g,'""') + '"';
            };
            const url = URL.createObjectURL(new Blob(['\ufeff' + rows.map(row => row.map(quote).join(',')).join('\r\n')],{ type:'text/csv;charset=utf-8' }));
            const anchor = Object.assign(document.createElement('a'),{ href:url,download:filename });
            anchor.click();
            setTimeout(() => URL.revokeObjectURL(url),1000);
        }
        const exportBills = rows => csv('supplier-bills.csv',[['Bill','Supplier','Shop','Issued','Due','Currency','Amount','Paid','Outstanding','Payment status','Match'],
            ...rows.map(b => [b.reference,vendor(b.vendor),facility(b.shop),b.issued,b.due,b.currency,b.amount,b.paid,b.balance,billStatus(b)[0],matchStatus(b)[0]])]);
        function exportReport() {
            const shopName = state.shops.find(shop => shop.id === state.activeShop)?.name || (state.restricted ? 'No assigned shops' : 'All Shops');
            csv('purchase-dashboard.csv',[['Metric','Value','Currency'],['As of',state.today,''],['Activity period',period === 'custom' ? activityStart() + ' to ' + activityEnd() : period,''],
                ['Shop',shopName,''],['Purchases',sum(activityBills,b => b.amount),currency.value],
                ['Payments',sum(activityPayments,p => p.amount),currency.value],['Outstanding',sum(open,b => b.balance),currency.value],
                ['Overdue',sum(open.filter(overdue),b => b.balance),currency.value],['Due within 7 days',sum(open.filter(dueSoon),b => b.balance),currency.value],
                ...agingLabels.map((label,i) => [label,sum(open.filter(b => age(b) === i),b => b.balance),currency.value]),
                ['Pending receipts',scopedOrders.filter(o => o.pending).length,''],['Received, not billed',scopedOrders.filter(o => o.unbilled).length,'']]);
        }

        function setCurrency() {
            const options = { style:'currency',currency:currency.value };
            formatter = new Intl.NumberFormat('en-IN',options);
            compactFormatter = new Intl.NumberFormat('en-IN',{...options,notation:'compact',maximumFractionDigits:1});
        }
        // Activity since the start of last year always comes; older dates are asked for when chosen.
        const wanted = () => period === 'all' ? '1900-01-01' : period === 'custom' ? range.from : '';
        const lacking = (since = state?.since) => Boolean(wanted()) && wanted() < since;
        const ready = () => Boolean(state?.available) && !lacking();
        async function load(quiet = false) {
            const status = node('status'), retry = $('[data-pd-action="retry"]'), version = ++loads;
            if (!quiet) {
                status.hidden = false;
                status.textContent = 'Loading purchase activity…';
                retry.hidden = true;
                if (lacking()) node('content').hidden = true; // never show part of the chosen period as all of it
            }
            try {
                const since = wanted();
                const response = await fetch(purchase + 'Dashboard/snapshot' + (since ? '?since=' + since : ''),{signal:request.signal,cache:'no-store'});
                if (!response.ok) throw new Error();
                const result = await response.json();
                if (version !== loads) return; // another period was chosen meanwhile
                // An older period was chosen while this answer was on its way.
                if (wanted() !== since && lacking(result.since)) return load();
                state = result;
                if (!state.available) {
                    status.textContent = 'Select an active organization to see purchase activity.';
                    status.hidden = false;
                    node('content').hidden = true;
                    return;
                }
                const currencies = [...new Set([state.currency,...[...state.bills,...state.payments,...state.orders].map(row => row.currency)])]
                    .filter(code => /^[A-Z]{3}$/.test(code));
                const picked = currency.value;
                currency.replaceChildren(...(currencies.length ? currencies : ['INR']).map(code => new Option(code,code)));
                if (currencies.includes(picked)) currency.value = picked;
                currency.hidden = currencies.length <= 1;
                setCurrency();
                node('as-of').textContent = 'Updated ' + new Date().toLocaleTimeString('en-IN',{ hour:'numeric', minute:'2-digit' });
                node('as-of').classList.add('pd-live');
                root.querySelectorAll('[data-period]').forEach(control => { control.disabled = false; });
                for (const day of [dates.from,dates.to]) { if (!day.value) day.value = state.today; day.max = state.today.slice(0,4) + '-12-31'; }
                currency.disabled = currency.hidden;
                node('content').hidden = false;
                render();
                status.hidden = retry.hidden = true;
            } catch (error) {
                if (error.name === 'AbortError' || version !== loads || (quiet && state?.available && status.hidden)) return;
                status.textContent = 'Purchase activity could not be loaded.';
                retry.hidden = false;
            }
        }
        function choosePeriod(name) {
            period = name;
            const tab = custom.querySelector('summary'), { from, to } = range;
            for (const item of [...periods.querySelectorAll('button[data-period]'),tab]) {
                if ((item.dataset.period || 'custom') === name) item.setAttribute('aria-current','true'); else item.removeAttribute('aria-current');
            }
            tab.querySelector('span').textContent = name !== 'custom' ? 'Custom' : fmtDate(from) + (to === from ? '' : ' to ' + fmtDate(to));
            custom.open = false;
            page = 1;
            if (!ready()) { load(); return; }
            if (!node('status').hidden) loads++; // drop the load of the period just left, but let a background refresh land
            node('content').hidden = false;
            node('status').hidden = true;
            $('[data-pd-action="retry"]').hidden = true;
            render();
        }
        node('dates').addEventListener('submit',event => {
            event.preventDefault();
            const { from, to } = dates;
            if (from.value > to.value) [from.value,to.value] = [to.value,from.value];
            range = { from:from.value,to:to.value };
            choosePeriod('custom');
        });
        search.addEventListener('input',() => { page = 1; renderBills(); });
        filter.addEventListener('change',() => { page = 1; renderBills(); });
        currency.addEventListener('change',() => { page = 1; setCurrency(); if (ready()) render(); });
        dialog.addEventListener('close',() => { if (reportOpener?.isConnected) reportOpener.focus(); });
        root.addEventListener('click',event => {
            if (event.target === dialog) { dialog.close(); return; }
            const button = event.target.closest('button');
            if (!button) return;
            if (button.dataset.period) {
                choosePeriod(button.dataset.period);
            } else if (button.dataset.pdView && state?.available) {
                openReport(button.dataset.pdView,button.dataset.filter || 'all');
            } else {
                switch (button.dataset.pdAction) {
                    case 'prev': page--; renderBills(); break;
                    case 'next': page++; renderBills(); break;
                    case 'retry': load(); break;
                    case 'export-bills': exportBills(shownBills); break;
                    case 'export-bill-report': exportBills(filterBills(button.dataset.filter)); break;
                    case 'export-report': if (ready()) exportReport(); break;
                    case 'export-aging': csv('supplier-payable-aging.csv',[['Supplier',...agingLabels,'Total','Currency'],
                        ...agingRows().map(row => [vendor(row.id),...row.buckets,row.total,currency.value])]); break;
                }
            }
        });
        load();
        // ponytail: polls the full snapshot; switch to a delta endpoint if the payload grows large.
        // All Time reads the whole history, so it does not refresh by itself.
        const refresh = () => { if (!document.hidden && !dialog.open && period !== 'all') load(true); };
        const timer = setInterval(refresh,60000);
        document.addEventListener('visibilitychange',refresh);
        return () => { clearInterval(timer); document.removeEventListener('visibilitychange',refresh); request.abort(); };
    }

    let current, cleanup;
    function refresh() {
        const root = document.getElementById('zc-purchase-dashboard');
        if (root === current) return;
        cleanup?.();
        current = root;
        cleanup = root ? mount(root) : null;
    }
    new MutationObserver(refresh).observe(document.body,{childList:true,subtree:true});
    refresh();
})();
