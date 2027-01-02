/* Owner Accounting pages. The server works out every figure (ownerData) and stores every entry (ownerSave);
   this file shows them and runs the money form. The look follows the CRM screens (accounting-owner.css). */
(function () {
  'use strict';
  if (window.ideaOwnerAccounting) { window.ideaOwnerAccounting(); return; }
  const escape = value => String(value == null ? '' : value).replace(/[&<>"']/g, ch => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[ch]));
  const number = value => Number(value || 0);
  const iso = date => date.toISOString().slice(0,10);
  const count = (total,one,many) => total + ' ' + (total === 1 ? one : many || one + 's');
  // Dates arrive as yyyy-MM-dd and are shown as 5 Mar 2026.
  const when = (value,style) => {
    const date = new Date(value || NaN);
    return isNaN(date) ? escape(value || '—') : new Intl.DateTimeFormat('en-IN',Object.assign({ timeZone:'UTC' },style || { day:'numeric', month:'short', year:'numeric' })).format(date);
  };
  // Each kind of record: its name and the colour of its label.
  const kinds = { RECEIVE:['Receipt','green'], PAY:['Supplier payment','amber'], EXPENSE:['Expense','amber'], ACCOUNT:['Opening balance','grey'],
    TRANSFER:['Transfer','blue'], MOVEMENT:['Account movement','blue'], REVERSAL:['Reversal','grey'] };
  const methods = { CASH:'Cash', UPI:'UPI', BANK:'Bank transfer' };
  // Each entry form: button text, form title, save button, help line.
  const cashbookOnly = 'Saved in your cashbook only, not posted to the general ledger.';
  const entries = {
    RECEIVE:['Receive payment','Receive customer payment','Save payment','Note down money a customer gave you.'],
    PAY:['Pay supplier','Pay supplier','Save payment','Note down money you gave a supplier.'],
    EXPENSE:['Record expense','Record paid expense','Save expense',cashbookOnly],
    TRANSFER:['Move money','Move money between accounts','Record transfer',cashbookOnly],
    REVERSE:['Undo','Undo this entry?','Undo entry','Use this when an entry is wrong. Then enter it again.'],
    ACCOUNT:['Add account','Add cash or bank account','Add account','The opening balance is saved in your cashbook only, not posted to the general ledger.']
  };
  const buttonsOn = { overview:['RECEIVE','PAY','EXPENSE','TRANSFER','ACCOUNT'], payments:['RECEIVE','PAY'], accounts:['ACCOUNT','TRANSFER'], customers:['RECEIVE'], suppliers:['PAY'], expenses:['EXPENSE'], reports:[] };

  function mount(root) {
    if (root.dataset.ready) return;
    root.dataset.ready = 'true';
    const view = root.dataset.view;
    const base = new URL(root.dataset.read, location.origin).pathname.replace(/\/ownerData$/, '');
    const home = base.replace(/\/Accounting$/, '');
    const content = root.querySelector('[data-content]');
    const dialog = root.querySelector('[data-money-dialog]');
    const form = root.querySelector('[data-money-form]');
    const fields = root.querySelector('[data-form-fields]');
    const periods = root.querySelector('[data-periods]');
    const custom = periods.querySelector('details');
    const dateForm = root.querySelector('[data-dates]');
    const from = dateForm.elements.dashDate, to = dateForm.elements.dashDateTo;
    let today = root.dataset.today, period = root.dataset.period, shown, received = '', loadVersion = 0;
    // The dates in use. The Custom box can hold other dates until Show is pressed. `chosen`: someone picked dates on this page.
    let range, chosen = false;
    // The list on the page: search words, chosen filter, page number, and the rows left (what Export CSV saves).
    let term = '', pick = '', page = 0, filtered = [];
    let data, currentKind, requestId, resume = null, busy = false, automaticAllocation = true, filledInFull = false;

    const currency = (value,short) => {
      const style = { style:'currency', currency:data.currency, maximumFractionDigits:2 };
      if (short) style.trailingZeroDisplay = 'stripIfInteger';
      try { return new Intl.NumberFormat('en-IN',style).format(number(value)).replace('-','−'); }
      catch (_) { return escape(data.currency) + ' ' + number(value).toFixed(2); }
    };
    const inPeriod = () => ({ today:'today', week:'this week', month:'this month', year:'this year', all:'so far' }[period] || 'on these dates');
    const query = () => '?dateMode=' + period + (period === 'custom' ? '&dashDate=' + range[0] + '&dashDateTo=' + range[1] : '');
    const link = screen => base + '/' + screen + escape(query());
    const action = (kind,style,party) => data.canWrite ? '<button type="button" class="' + style + '" data-action="' + kind + '"' + (party ? ' data-party="' + escape(party) + '"' : '') + '>' + entries[kind][0] + '</button>' : '';
    // Number card, as on the CRM dashboard: label, figure, one line, icon tile. A card with a link is clickable as a whole.
    const long = text => text.replace(/<[^>]*>/g,'').length > 13 ? ' class="oa-long"' : '';
    const kpi = (label,value,note,icon,href,more,attributes) => '<article class="oa-kpi"' + (attributes || '') + '><span class="oa-ic" aria-hidden="true"><i class="fa fa-' + icon + '"></i></span><span class="oa-label">' + label + '</span><strong' + long(value) + '>' + value + '</strong><p>' + note + '</p>' + (href ? '<a href="' + href + '">' + more + '</a>' : '') + '</article>';
    const card = (title,tools,body,note) => '<section class="oa-card"><header><h2>' + title + (note ? '<small>' + note + '</small>' : '') + '</h2>' + (tools || '') + '</header>' + body + '</section>';
    const empty = (title,text,more) => '<div class="oa-empty"><strong>' + title + '</strong><p>' + text + '</p>' + (more || '') + '</div>';
    const pill = (text,tone) => '<span class="oa-pill oa-' + tone + '">' + text + '</span>';
    const kindOf = row => kinds[row.kind] || [row.kind,'grey'];
    const late = rows => rows.reduce((sum,row) => sum + number(row.overdue),0);
    const widen = () => period === 'today' ? '<button type="button" class="oa-link" data-period="month">Show this month</button>' : '';
    const css = name => getComputedStyle(root).getPropertyValue(name).trim();

    function notice(message, error) {
      const element = root.querySelector('[data-notice]');
      element.textContent = message;
      element.classList.toggle('oa-error', !!error);
      element.hidden = !message;
    }

    /* Dates: every tab ends today, and weeks start on Monday as in CRM and Purchase. */
    function showPeriod() {
      if (period !== 'custom') {
        const day = new Date(today);
        if (period === 'week') day.setUTCDate(day.getUTCDate() - (day.getUTCDay() + 6) % 7);
        // All Time keeps the last start date until the server answers with the first record's.
        if (period !== 'all') from.value = period === 'month' ? today.slice(0,8) + '01' : period === 'year' ? today.slice(0,5) + '01-01' : iso(day);
        to.value = today;
      }
      range = [from.value,to.value];
      periods.querySelectorAll('button[data-period]').forEach(tab => tab.setAttribute('aria-current', tab.dataset.period === period));
      custom.firstElementChild.setAttribute('aria-current', period === 'custom');
      periods.querySelector('[data-period-label]').textContent = period !== 'custom' ? 'Custom' : from.value === to.value ? when(from.value) : when(from.value) + ' to ' + when(to.value);
    }
    function choosePeriod(name) {
      period = name;
      chosen = true;
      // Keep the keyboard's place: the date box closes and the page body is drawn again.
      if (custom.contains(document.activeElement)) custom.firstElementChild.focus();
      else if (content.contains(document.activeElement)) periods.querySelector('button[data-period="' + name + '"]').focus();
      custom.open = false;
      notice('');
      showPeriod();
      load();
    }

    async function load(quiet) {
      const version = ++loadVersion;
      if (!quiet) content.setAttribute('aria-busy', 'true');
      try {
        const url = new URL(root.dataset.read, location.origin);
        url.searchParams.set('queryJson', JSON.stringify(period === 'all' ? { view, all:true } : { view, from:range[0], to:range[1] }));
        const response = await fetch(url, { cache:'no-store', credentials:'same-origin', headers:{ Accept:'application/json' } });
        const text = await response.text();
        const result = JSON.parse(text);
        if (!response.ok || result.error) throw new Error(result.error || 'Your records could not be loaded. Try again.');
        if (!root.isConnected || version !== loadVersion) return;
        // The business was changed in another tab. Keep this page as it is: a form filled in here belongs to the business it shows.
        if (data && result.organizationPartyId !== data.organizationPartyId) throw new Error('You are now in another business. Reload this page.');
        if (result.today !== today) { // a page left open overnight moves on to the new day
          today = result.today;
          if (period !== 'custom') { showPeriod(); return load(quiet); }
        }
        if (root.querySelector('[data-notice].oa-error')) notice('');
        if (!shown && period === 'custom' && !(range[0] && range[1])) { [from.value,to.value] = [result.from,result.to]; showPeriod(); } // the address held an impossible date
        if (period === 'all') range = [from.value,to.value] = [result.from,result.to];
        if (chosen) history.replaceState(history.state,'',location.pathname + query()); // a reload keeps the chosen dates
        shown = [period,result.from,result.to];
        if (received === period + text) return; // the minute-by-minute refresh found nothing new
        received = period + text;
        data = result;
        page = 0;
        render();
        const params = new URLSearchParams(location.search);
        if (params.has('record') && !root.dataset.initialAction) {
          root.dataset.initialAction = 'true';
          if (['RECEIVE','PAY'].includes(params.get('record')) && data.canWrite) open(params.get('record'), params.get('partyId'));
        }
      } catch (error) {
        if (!root.isConnected || version !== loadVersion) return;
        notice(error.name === 'SyntaxError' ? 'Your session may have expired. Reload this page to sign in again.' : error.message, true);
        if (shown) { [period,from.value,to.value] = shown; showPeriod(); } // the figures on the page are still for these dates
        else content.innerHTML = empty('Records could not be loaded','Your saved information has not changed.','<button type="button" class="oa-button" data-retry>Try again</button>');
      } finally { if (version === loadVersion) content.setAttribute('aria-busy', 'false'); }
    }

    /* Lists */
    const currencySign = () => { try { return new Intl.NumberFormat('en-IN',{ style:'currency', currency:data.currency }).formatToParts(0).find(part => part.type === 'currency').value; } catch (_) { return data.currency; } };
    const signed = row => (row.amount > 0 ? '+' : row.amount < 0 ? '−' : '') + currency(Math.abs(row.amount));
    const amountClass = row => 'oa-num' + (row.reversed ? ' oa-void' : row.amount > 0 ? ' oa-plus' : '');
    const undo = row => '<td class="oa-do oa-undo">' + (row.recordId ? action('REVERSE','oa-link',row.recordId) : '') + '</td>';
    function movementRow(row) {
      const [label,tone] = kindOf(row), account = escape(row.account);
      const about = [escape(row.reference || (row.kind === 'EXPENSE' ? row.category : '')),number(row.advance) > 0 ? currency(row.advance) + ' kept as advance' : ''].filter(Boolean).join(', ');
      return '<tr><td class="oa-name"><strong>' + escape(row.name || row.description || label) + '</strong>' + (about ? '<small>' + about + '</small>' : '') + '<small class="oa-phone">' + [escape(label),when(row.date),account].join(', ') + (row.reversed ? ', reversed' : '') + '</small></td>' +
        '<td>' + day(row.date) + '</td><td>' + pill(escape(label),tone) + (row.reversed ? ' ' + pill('Reversed','grey') : '') + '</td><td>' + account + (row.method ? '<small>' + escape(methods[row.method] || row.method) + '</small>' : '') + '</td><td class="' + amountClass(row) + '">' + signed(row) + '</td>' + undo(row) + '</tr>';
    }
    const collect = (row,receive,style) => (row.nativeTotal > 0 ? action(receive ? 'RECEIVE' : 'PAY',style,row.id) : '') +
      (receive && row.posTotal > 0 ? '<a class="' + style + '" href="' + home + '/pos/CreditBills">Collect POS dues</a>' : '');
    const duesRow = (row,receive) => '<tr><td class="oa-name"><div class="oa-who"><span class="oa-avatar" aria-hidden="true">' + escape((Array.from(String(row.name || '').trim())[0] || '?').toUpperCase()) + '</span><div><strong>' + escape(row.name) + '</strong>' +
      '<small class="oa-phone">' + count(row.bills,'open bill') + (row.overdue > 0 ? ', ' + currency(row.overdue,true) + ' overdue' : '') + '</small></div></div></td>' +
      '<td class="oa-num oa-x">' + row.bills + '</td><td class="oa-num">' + currency(row.total) + '</td><td class="oa-num oa-x">' + (row.overdue > 0 ? '<span class="oa-late">' + currency(row.overdue) + '</span>' : '—') + '</td><td class="oa-do">' + collect(row,receive,'oa-soft') + '</td></tr>';
    const expenseRow = row => '<tr><td class="oa-name"><strong>' + escape(row.description) + '</strong><small class="oa-phone">' + [escape(row.category),when(row.date),escape(row.account)].filter(Boolean).join(', ') + '</small></td>' +
      '<td>' + day(row.date) + '</td><td>' + escape(row.category) + '</td><td>' + escape(row.account) + '</td><td class="oa-num">' + currency(Math.abs(row.amount)) + '</td>' + undo(row) + '</tr>';
    const day = value => '<span class="oa-day">' + when(value) + '</span>';
    const movementHeads = ['Details','Date','Type','Account','Amount',''];
    // Per page: card title, what one row is called, search hint, column names, the rows, one row, and the filter (first choice, the others, a row's value).
    const lists = {
      payments:{ title:'Money received and paid', noun:'record', hint:'Search name, reference or account', heads:movementHeads, rows:() => data.movements.filter(row => ['RECEIVE','PAY'].includes(row.kind)), row:movementRow,
        all:'All types', picks:() => [['RECEIVE','Received'],['PAY','Paid']], value:row => row.kind },
      accounts:{ title:'Account movements', noun:'record', hint:'Search name, reference or type', heads:movementHeads, rows:() => data.movements, row:movementRow,
        all:'All accounts', picks:() => data.accounts.map(account => [account.id,account.name]), value:row => row.accountId },
      customers:{ title:'Open dues', noun:'customer', hint:'Search customer', heads:['Customer','Open bills','Outstanding','Overdue',''], rows:() => data.customers, row:row => duesRow(row,true),
        all:'All customers', picks:() => [['late','Overdue only']], value:row => row.overdue > 0 ? 'late' : '' },
      suppliers:{ title:'Open dues', noun:'supplier', hint:'Search supplier', heads:['Supplier','Open bills','Outstanding','Overdue',''], rows:() => data.suppliers, row:row => duesRow(row,false),
        all:'All suppliers', picks:() => [['late','Overdue only']], value:row => row.overdue > 0 ? 'late' : '' },
      expenses:{ title:'Paid expenses', noun:'expense', hint:'Search expense, category or account', heads:['Expense','Date','Category','Paid from','Amount',''], rows:() => data.expenses, row:expenseRow,
        all:'All categories', picks:() => [...new Set(data.expenses.map(row => row.category).filter(Boolean))].sort().map(name => [name,name]), value:row => row.category }
    };
    const list = lists[view];
    function listCard() {
      const picks = list.picks();
      if (!picks.some(item => item[0] === pick)) pick = '';
      return '<section class="oa-card oa-list"><header><h2>' + list.title + '<small data-count></small></h2><button type="button" class="oa-link" data-export>Export CSV</button></header>' +
        '<div class="oa-bar"><input type="search" data-search value="' + escape(term) + '" aria-label="' + list.hint + '" placeholder="' + list.hint + '">' +
        (picks.length ? '<select data-pick aria-label="Show">' + [['',list.all]].concat(picks).map(item => '<option value="' + escape(item[0]) + '"' + (item[0] === pick ? ' selected' : '') + '>' + escape(item[1]) + '</option>').join('') + '</select>' : '') +
        '</div><div data-list></div></section>';
    }
    function renderList() {
      const holder = content.querySelector('[data-list]');
      if (!holder) return;
      const all = list.rows(), size = 20, words = term.trim().toLocaleLowerCase();
      const text = row => Object.values(row).concat(row.kind ? kindOf(row)[0] : '',row.date ? when(row.date) : '',row.reversed ? 'Reversed' : '').filter(value => value && !['object','boolean'].includes(typeof value)).join('\n').toLocaleLowerCase();
      filtered = all.filter(row => (!pick || list.value(row) === pick) && (!words || text(row).includes(words)));
      page = Math.max(0,Math.min(page,Math.ceil(filtered.length / size) - 1));
      const start = page * size, end = Math.min(start + size,filtered.length), paged = filtered.length > size;
      content.querySelector('[data-count]').textContent = count(filtered.length,list.noun) + (filtered.length < all.length ? ' of ' + all.length : '');
      if (!filtered.length) {
        holder.innerHTML = all.length ? empty('No matching records','Try another name, account or reference.') :
          view === 'customers' ? empty('No customer dues','Nobody owes you money right now.') :
          view === 'suppliers' ? empty('No supplier dues','You owe nothing to your suppliers right now.') :
          empty('Nothing recorded ' + inPeriod(),'Choose other dates to see older records.',widen());
        return;
      }
      holder.innerHTML = '<div class="oa-scroll"><table class="oa-table"><thead><tr>' + list.heads.map((head,index) => '<th scope="col"' + (['Amount','Outstanding','Overdue','Open bills'].includes(head) ? ' class="oa-num"' : '') + '>' + (head || '<span class="oa-hide">Action</span>') + '</th>').join('') + '</tr></thead><tbody>' + filtered.slice(start,end).map(list.row).join('') + '</tbody></table></div>' +
        '<footer class="oa-pages"><span>' + (paged ? (start + 1) + ' to ' + end + ' of ' + filtered.length : count(filtered.length,list.noun)) + '</span>' +
        (paged ? '<button type="button" class="oa-button" data-page="-1"' + (page ? '' : ' disabled') + '>Previous</button><button type="button" class="oa-button" data-page="1"' + (end < filtered.length ? '' : ' disabled') + '>Next</button>' : '') + '</footer>';
    }

    /* Money in and out: day by day, week by week or month by month, whichever keeps the chart readable. */
    function flowPoints() {
      const start = new Date(data.from), end = new Date(data.to), days = Math.round((end - start) / 864e5) + 1;
      const bucket = date => {
        if (days > 92) return date.slice(0,8) + '01';
        const day = new Date(date);
        if (days > 31) day.setUTCDate(day.getUTCDate() - (day.getUTCDay() + 6) % 7);
        return iso(day);
      };
      const sums = new Map();
      for (const day = new Date(start); day <= end; day.setUTCDate(day.getUTCDate() + 1)) sums.set(bucket(iso(day)),[0,0]);
      data.movements.filter(row => ['RECEIVE','PAY','EXPENSE'].includes(row.kind) && !row.reversed).forEach(row => {
        const sum = sums.get(bucket(row.date));
        if (sum) sum[row.amount > 0 ? 0 : 1] += Math.abs(row.amount);
      });
      const style = days <= 92 ? { day:'numeric', month:'short' } : data.from.slice(0,4) === data.to.slice(0,4) ? { month:'short' } : { month:'short', year:'2-digit' };
      return { step:days > 92 ? 'month' : days > 31 ? 'week' : 'day', labels:[...sums.keys()].map(date => when(date,style)), received:[...sums.values()].map(sum => sum[0]), paid:[...sums.values()].map(sum => sum[1]) };
    }
    function flow() {
      const s = data.summary, most = Math.max(s.received,s.paid);
      if (!most) return card('Money in &amp; money out','',empty('Nothing recorded ' + inPeriod(),'Payments and expenses recorded in Accounting show here. POS sales are not included.',widen()));
      const points = flowPoints(), many = points.labels.length > 1;
      const total = (label,value,tone) => '<div' + (tone ? ' class="oa-' + tone + '"' : '') + '><small>' + (tone ? '<i></i>' : '') + label + '</small><strong' + long(currency(value,true)) + '>' + currency(value,true) + '</strong>' +
        (tone && !many ? '<span class="oa-meter">' + (value ? '<i style="width:' + (value / most * 100).toFixed(1) + '%"></i>' : '') + '</span>' : '') + '</div>';
      return card('Money in &amp; money out','','<div class="oa-flow">' + total('Money in',s.received,'in') + total('Money out',s.paid,'out') + total('Left over',s.net) + '</div>' +
        (many ? '<div class="oa-chart" data-flow role="img" aria-label="Money in and money out by ' + points.step + '. The table below has the same amounts."></div>' +
          '<details class="oa-more"><summary>View amounts by ' + points.step + '</summary><table><thead><tr><th scope="col">' + points.step.charAt(0).toUpperCase() + points.step.slice(1) + '</th><th scope="col">Money in</th><th scope="col">Money out</th></tr></thead><tbody>' +
          points.labels.map((label,index) => '<tr><th scope="row">' + label + '</th><td>' + currency(points.received[index]) + '</td><td>' + currency(points.paid[index]) + '</td></tr>').join('') + '</tbody></table></details>' : ''),many ? 'By ' + points.step : '');
    }
    function drawFlow() {
      const holder = content.querySelector('[data-flow]');
      if (!holder || !window.zChart || !window.zInventoryFitChart) return;
      const points = flowPoints(), text = { style:{ colors:css('--oa-muted') } }, line = css('--oa-line');
      const brief = value => { try { return new Intl.NumberFormat('en-IN',{ style:'currency', currency:data.currency, notation:'compact', maximumFractionDigits:1 }).format(value); } catch (_) { return currency(value,true); } };
      // Same chart helpers and settings as the Inventory dashboard. The totals above the chart name the two colours.
      window.zChart(holder,() => holder.isConnected && window.zInventoryFitChart(holder,{
        chart:{ type:'bar', height:230, toolbar:{ show:false }, fontFamily:'Inter, sans-serif', background:'transparent' },
        series:[{ name:'Money in', data:points.received },{ name:'Money out', data:points.paid }], colors:[css('--oa-in'),css('--oa-out')],
        plotOptions:{ bar:{ columnWidth:Math.min(80,points.labels.length * 9 + 4) + '%', borderRadius:2 } }, stroke:{ show:true, width:2, colors:['transparent'] },
        dataLabels:{ enabled:false }, legend:{ show:false }, grid:{ borderColor:line, strokeDashArray:3 },
        xaxis:{ categories:points.labels, tickAmount:Math.min(8,Math.max(2,Math.floor(holder.clientWidth / 75))), labels:Object.assign({ rotate:0, hideOverlappingLabels:true },text), axisTicks:{ show:false }, axisBorder:{ color:line } },
        yaxis:{ min:0, forceNiceScale:true, labels:Object.assign({ formatter:brief },text) },
        tooltip:{ theme:document.body.classList.contains('body--dark') ? 'dark' : 'light', shared:true, intersect:false, y:{ formatter:value => currency(value) } }
      }));
    }

    /* Pages */
    function actions() {
      if (!buttonsOn[view].length) return '';
      if (!data.canWrite) return data.cashbookEnabled ? '' : '<p class="oa-viewonly">' + escape(data.cashbookNote) + '</p>';
      // Nothing can be recorded before an account exists, so that is the only button until then.
      const buttons = data.accounts.length ? buttonsOn[view].filter(kind => kind !== 'TRANSFER' || data.accounts.length > 1) : ['ACCOUNT'];
      return '<div class="oa-actions" data-write-actions>' + buttons.map((kind,index) => action(kind,index ? 'oa-button' : 'oa-button oa-primary')).join('') + '</div>';
    }
    function profitCard(href) {
      const p = data.profit;
      return kpi(p.estimated ? 'Estimated profit' : 'Operating profit','<span data-profit-amount' + (p.complete ? '>' + currency(p.netProfit,true) : ' class="oa-missing">Cost details needed') + '</span>',
        p.complete ? 'Sales minus costs and expenses' : count(p.missingCostCount,'item has','items have') + ' no purchase cost','line-chart',href,'View profit report',' data-profit-card');
    }
    const views = {
      overview() {
        const s = data.summary, all = (href,what) => '<a class="oa-link" href="' + href + '">View all ' + what + '</a>';
        const dueNote = (rows,none) => late(rows) > 0 ? '<span class="oa-late">' + currency(late(rows),true) + ' overdue</span>' : rows.length ? 'Nothing is overdue' : none;
        const people = (rows,receive) => '<ul class="oa-rows">' + rows.slice().sort((a,b) => b.overdue - a.overdue || b.total - a.total).slice(0,5).map(row => '<li><div><strong>' + escape(row.name) + '</strong><small>' + count(row.bills,'open bill') + (row.overdue > 0 ? '<span class="oa-phone oa-late">, overdue</span>' : '') + '</small></div>' +
          (row.overdue > 0 ? pill(row.overdue < row.total ? currency(row.overdue,true) + ' overdue' : 'Overdue','red') : '<span></span>') + '<div class="oa-num"><strong>' + currency(row.total) + '</strong>' + collect(row,receive,'oa-link') + '</div></li>').join('') + '</ul>';
        const recent = data.movements.slice(0,6).map(row => { const [label,tone] = kindOf(row); return '<li><div><strong>' + escape(row.name || row.description || label) + '</strong><small>' + escape(row.account) + '</small></div>' + pill(escape(label),tone) +
          '<div class="' + amountClass(row) + '"><strong>' + signed(row) + '</strong><small>' + when(row.date) + (row.reversed ? ', reversed' : '') + '</small></div></li>'; }).join('');
        return '<div class="oa-kpis">' + profitCard(link('OwnerReports')) +
            kpi('Cash &amp; bank balance',currency(s.balance,true),data.accounts.length ? 'In ' + count(data.accounts.length,'account') + ' now' : 'No accounts added yet','university',link('CashBank'),'View accounts') +
            kpi('Customer dues',currency(s.customerDues,true),dueNote(data.customers,'Nobody owes you money'),'users',base + '/CustomerDues','View customer dues') +
            kpi('Supplier dues',currency(s.supplierDues,true),dueNote(data.suppliers,'You owe nothing'),'truck',base + '/SupplierDues','View supplier dues') + '</div>' + actions() +
          '<div class="oa-two">' + flow() + card('Recent money activity',recent ? all(link('CashBank'),'activity') : '',recent ? '<ul class="oa-rows">' + recent + '</ul>' : empty('Nothing recorded ' + inPeriod(),'Payments, expenses and transfers recorded in Accounting show here.',widen())) + '</div>' +
          '<div class="oa-two">' + card('Customers to follow up',data.customers.length ? all(base + '/CustomerDues','customers') : '',data.customers.length ? people(data.customers,true) : empty('No customer dues','Nobody owes you money right now.')) +
            card('Suppliers to pay',data.suppliers.length ? all(base + '/SupplierDues','suppliers') : '',data.suppliers.length ? people(data.suppliers,false) : empty('No supplier dues','You owe nothing to your suppliers right now.')) + '</div>';
      },
      payments() {
        const s = data.summary;
        return '<div class="oa-kpis">' + kpi('Money received',currency(s.received,true),'Recorded in Accounting ' + inPeriod(),'arrow-down') +
          kpi('Money paid',currency(s.paid,true),currency(s.paid - s.expenses,true) + ' to suppliers, ' + currency(s.expenses,true) + ' on expenses','arrow-up') +
          kpi('Left over',currency(s.net,true),'Received minus paid','balance-scale') + '</div>' + actions() + listCard();
      },
      accounts() {
        if (!data.accounts.length) return actions() + card('Your accounts','',empty('No accounts yet','Add the cash drawer or bank account you use for business.')) + (data.movements.length ? listCard() : '');
        return '<div class="oa-kpis">' + kpi('Cash &amp; bank balance',currency(data.summary.balance,true),'In ' + count(data.accounts.length,'account') + ' now','university') +
          data.accounts.map(row => kpi(escape(row.name),currency(row.balance,true),row.type === 'CASH' ? 'Cash' : 'Bank and UPI',row.type === 'CASH' ? 'money' : 'credit-card')).join('') + '</div>' + actions() + listCard();
      },
      customers:() => dues(true),
      suppliers:() => dues(false),
      expenses() {
        const groups = {}, biggest = data.expenses.reduce((top,row) => !top || row.amount < top.amount ? row : top,null);
        data.expenses.forEach(row => { groups[row.category] = (groups[row.category] || 0) + Math.abs(row.amount); });
        const sum = Object.values(groups).reduce((total,value) => total + value,0);
        const bars = Object.entries(groups).sort((a,b) => b[1] - a[1]).map(([name,value]) => '<li><span>' + escape(name || 'Other') + '</span><strong>' + currency(value) + '</strong><span class="oa-meter"><i style="width:' + (sum ? value / sum * 100 : 0).toFixed(1) + '%"></i></span></li>').join('');
        return '<div class="oa-kpis">' + kpi('Recorded expenses',currency(data.summary.expenses,true),'Recorded in Accounting ' + inPeriod(),'file-text-o') + kpi('Number of expenses',String(data.expenses.length),'Paid ' + inPeriod(),'list-ol') +
          kpi('Biggest expense',biggest ? currency(Math.abs(biggest.amount),true) : '—',biggest ? escape(biggest.description) : 'Nothing recorded ' + inPeriod(),'arrow-up') + '</div>' + actions() +
          (bars ? '<div class="oa-side">' + listCard() + card('By category','','<ul class="oa-cats">' + bars + '</ul>') + '</div>' : listCard());
      },
      reports() {
        const p = data.profit;
        const lines = [ ['Sales after discounts, excluding GST',p.sales],['Returns and credit notes',-p.returns],['Net sales',p.netSales,true],
          [p.complete ? 'Cost of items sold' : 'Known cost of items sold',-p.costOfGoods],['Gross profit',p.complete ? p.grossProfit : null,true],
          ['Recorded operating expenses',-p.operatingExpenses],['Stock wastage',-p.stockLoss],['Operating profit',p.netProfit,true] ];
        const statement = '<table class="oa-statement"><tbody>' + lines.map(([label,value,sum]) => '<tr' + (sum ? ' class="oa-sum"' : '') + '><th scope="row">' + label + '</th><td>' + (value == null ? '<span class="oa-missing">Cost details needed</span>' : currency(value)) + '</td></tr>').join('') + '</tbody></table>' +
          '<details class="oa-more"><summary>How profit is worked out</summary><p>' + escape(data.reportNote) + '</p>' +
          (p.estimated ? '<p>Older sales without a saved cost use recorded stock or product purchase costs and are marked as estimates. Price-only credit notes reduce sales without assuming goods were restocked.</p>' : '') +
          '<p>Customer collections, supplier payments, opening balances and transfers do not change profit. Expenses include Accounting, POS and approved employee claims. Record each expense once.</p></details>';
        const file = (title,text,tool) => '<li><div><strong>' + title + '</strong><small>' + text + '</small></div>' + tool + '</li>';
        const csv = type => '<button type="button" class="oa-link" data-export="' + type + '">Download CSV</button>';
        return '<div class="oa-kpis">' + profitCard() + kpi('Net sales',currency(p.netSales,true),'After returns, excluding GST','shopping-cart') +
            kpi(p.complete ? 'Cost of items sold' : 'Known item costs',currency(p.costOfGoods,true),p.complete ? 'What the sold items cost you' : 'Leaves out ' + count(p.missingCostCount,'item') + ' with no cost','cubes') + kpi('Operating expenses',currency(p.operatingExpenses,true),'Accounting, POS and employee claims','file-text-o') + '</div>' +
          '<div class="oa-side">' + card('Profit &amp; loss',csv('profit'),statement) + '<div>' +
          (p.complete ? '' : card('Items without a purchase cost','<a class="oa-link" href="' + home + '/Inventory/FindProduct">Open products</a>','<p class="oa-hint">Profit shows once each of these has a cost. A missing cost is never counted as zero.</p><ul class="oa-names" role="status">' + p.missingCosts.map(row => '<li>' + escape(row.name) + '</li>').join('') + '</ul>',count(p.missingCostCount,'item'))) +
          card('Files to download','','<ul class="oa-files">' + file('Money movement','Receipts, payments, expenses and transfers for these dates',csv('movements')) +
            file('Outstanding dues','What customers owe you and what you owe suppliers now',csv('dues')) +
            file('All payment records','Every payment and POS tender, as CSV or Excel','<a class="oa-link" href="' + base + '/PaymentHistory">Open</a>') + '</ul>') + '</div></div>';
      }
    };
    function dues(receive) {
      const rows = receive ? data.customers : data.suppliers, overdue = late(rows);
      return '<div class="oa-kpis">' + kpi(receive ? 'To collect' : 'To pay',currency(receive ? data.summary.customerDues : data.summary.supplierDues,true),
          rows.length ? (receive ? 'From ' : 'To ') + count(rows.length,receive ? 'customer' : 'supplier') : receive ? 'Nobody owes you money' : 'You owe nothing',receive ? 'users' : 'truck') +
        kpi('Overdue',currency(overdue,true),overdue ? 'Past the due date on the bill' : 'Nothing is overdue','clock-o') +
        kpi('Open bills',String(rows.reduce((sum,row) => sum + row.bills,0)),'Not fully paid yet','file-text-o') + '</div>' + actions() + listCard();
    }
    function render() {
      content.innerHTML = views[view]() + '<p class="oa-foot" data-cashbook-mode>Opening balances, transfers and expenses recorded here are cashbook entries and are not posted to the general ledger. Profit is worked out from your recorded sales, costs and expenses.</p>';
      renderList();
      drawFlow();
    }

    /* The money form */
    const options = (rows, label, placeholder) => '<option value="">' + placeholder + '</option>' + rows.map(row => '<option value="' + escape(row.id) + '">' + escape(label(row)) + '</option>').join('');
    const input = (name,label,type,value,extra) => '<label>' + label + '<input name="' + name + '" type="' + type + '" value="' + escape(value || '') + '" ' + (extra || '') + '></label>';
    function open(kind, party) {
      if (!data.canWrite || busy) return;
      const first = kind !== 'ACCOUNT' && !data.accounts.length; // no account to put the money in yet, so that comes first
      resume = first ? [kind,party] : null; // opened again once the account is saved
      if (first) kind = 'ACCOUNT';
      currentKind = kind;
      automaticAllocation = true;
      filledInFull = false;
      requestId = window.crypto.randomUUID ? window.crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)),value => value.toString(16).padStart(2,'0')).join('');
      root.querySelector('#oa-form-title').textContent = entries[kind][1];
      root.querySelector('[data-save]').textContent = entries[kind][2];
      root.querySelector('[data-form-description]').textContent = first ? 'Add the cash drawer or bank account you use first. Then you can record payments.' : entries[kind][3];
      root.querySelector('[data-form-error]').hidden = true;
      const receive = kind === 'RECEIVE', payment = receive || kind === 'PAY';
      let html = '';
      if (kind === 'REVERSE') {
        const row = data.movements.find(row => row.recordId === party), account = '<strong>' + escape(row.account) + '</strong>';
        fields.innerHTML = '<input type="hidden" name="recordId" value="' + escape(party) + '"><p class="oa-owed"><span>' + escape(kindOf(row)[0]) + ' of <strong>' + currency(Math.abs(row.amount)) + '</strong>' + (row.name || row.kind === 'EXPENSE' ? ', ' + escape(row.name || row.description) : '') + ', ' + when(row.date) + '</span></p><p class="oa-hint">' +
          ({ RECEIVE:'The money comes out of ' + account + '. Any bill it paid is open again.', PAY:'The money goes back into ' + account + '. Any bill it paid is open again.', EXPENSE:'The money goes back into ' + account + '.',
            TRANSFER:'The money goes back to the account it came from.', ACCOUNT:account + ' is removed.' }[row.kind]) + '</p>';
        dialog.showModal();
        return;
      }
      if (payment) {
        const parties = data.parties.filter(p => p.roles.some(role => (receive ? ['Customer','CustomerBillTo'] : ['Supplier','Vendor']).includes(role)));
        html = '<label>' + (receive ? 'Customer' : 'Supplier') + '<select name="partyId" required>' + options(parties,row => row.name,'Choose a ' + (receive ? 'customer' : 'supplier')) + '</select></label><p class="oa-owed" data-owed hidden></p>';
      }
      html += '<div class="oa-form-grid">';
      if (kind === 'ACCOUNT') html += input('accountName','Account name','text','','required maxlength="80" placeholder="e.g. Shop cash or Current account"') + '<label>Account type<select name="accountType" required><option value="CASH">Cash</option><option value="BANK">Bank / UPI</option></select></label>';
      html += input('amount',kind === 'ACCOUNT' ? 'Opening balance (' + escape(data.currency) + ')' : 'Amount (' + escape(currencySign()) + ')','number',kind === 'ACCOUNT' ? '0' : '', 'required min="' + (kind === 'ACCOUNT' ? '0' : '0.01') + '" step="0.01" max="9999999999.99" inputmode="decimal"');
      if (kind !== 'ACCOUNT') html += '<label>' + (receive ? 'Money went into' : kind === 'TRANSFER' ? 'Move from' : 'Paid from') + '<select name="accountId" required>' + options(data.accounts,row => row.name,'Choose cash or bank') + '</select></label>';
      if (kind === 'TRANSFER') html += '<label>Move to<select name="otherAccountId" required>' + options(data.accounts,row => row.name,'Choose another account') + '</select></label>';
      if (!payment) html += input('date',kind === 'ACCOUNT' ? 'Opening balance date' : 'Date','date',data.today,'required max="' + escape(data.today) + '"');
      // A cash account always means cash, so the method is asked only for a bank account.
      if (payment) html += '<label data-method hidden>' + 'UPI or bank transfer?' + '<select name="paymentMode"><option value="UPI">UPI</option><option value="BANK">Bank transfer</option></select></label>';
      if (kind === 'EXPENSE') html += '<label>Category<select name="category" required><option value="">Choose category</option>' + ['Rent','Utilities','Wages','Transport','Supplies','Other'].map(category => '<option>' + category + '</option>').join('') + '</select></label>';
      if (!payment && kind !== 'ACCOUNT') html += '<label class="oa-wide">' + (kind === 'EXPENSE' ? 'What did you pay for?' : 'Note (optional)') + '<textarea name="description" rows="2" maxlength="250" ' + (kind === 'EXPENSE' ? 'required' : '') + '></textarea></label>';
      html += '</div>' + (payment ? '<div data-bills></div>' : '');
      if (payment) html += '<details class="oa-optional"><summary data-when>Paid today. Change date or add a note</summary><div class="oa-form-grid">' + input('date','Date','date',data.today,'required max="' + escape(data.today) + '"') + input('reference','UPI or bank number (if any)','text','','maxlength="100"') + '<label class="oa-wide">Note (if any)<textarea name="description" rows="2" maxlength="250"></textarea></label></div></details>';
      fields.innerHTML = html;
      if (form.elements.accountId && data.accounts.length === 1) form.elements.accountId.value = data.accounts[0].id;
      if (form.elements.accountId) updateAccount();
      if (party && form.elements.partyId) form.elements.partyId.value = party;
      if (form.elements.partyId) updateBills();
      dialog.showModal();
      setTimeout(() => (party ? form.elements.amount : form.querySelector('select,input'))?.focus(),0);
    }
    const chosenAccount = () => data.accounts.find(account => account.id === form.elements.accountId?.value);
    function updateAccount() {
      const account = chosenAccount(), method = fields.querySelector('[data-method]'), other = form.elements.otherAccountId;
      if (method) method.hidden = account?.type !== 'BANK';
      if (other) {
        [...other.options].forEach(option => { option.disabled = !!option.value && option.value === account?.id; });
        if (other.value && other.value === account?.id) other.value = '';
        const left = data.accounts.filter(row => row.id !== account?.id);
        if (account && left.length === 1) other.value = left[0].id;
      }
    }
    const billInputs = () => [...fields.querySelectorAll('[data-invoice-id]:not(:disabled)')];
    const canPayNow = () => billInputs().reduce((sum,input) => sum + Math.round(number(input.max) * 100),0) / 100;
    function updateBills() {
      const id = form.elements.partyId.value, receive = currentKind === 'RECEIVE', owed = fields.querySelector('[data-owed]');
      const invoices = data.invoices.filter(invoice => invoice.partyId === id && invoice.direction === currentKind);
      const blocked = invoices.filter(invoice => invoice.needsApproval), pos = receive ? number(data.customers.find(row => row.id === id)?.posTotal) : 0;
      fields.querySelector('[data-bills]').innerHTML = '<p class="oa-split" data-payment-summary hidden></p><label class="oa-check" data-advance hidden><input type="checkbox" name="advance" required disabled' + (invoices.length || pos ? '' : ' checked') + '><span></span></label>' + (invoices.length ? '<details class="oa-optional" data-split><summary>Choose bills yourself</summary><div class="oa-bill-list">' + invoices.map(invoice =>
        '<label class="oa-bill"><span><strong>' + escape(invoice.number) + '</strong><small>' + currency(invoice.due) + ' due' + (invoice.dueDate ? ' by ' + when(invoice.dueDate) : '') + (invoice.needsApproval ? ', not approved yet' : '') + '</small></span><input type="number" data-invoice-id="' + escape(invoice.id) + '" min="0" max="' + invoice.due + '" step="0.01" inputmode="decimal" placeholder="0" aria-label="Amount for bill ' + escape(invoice.number) + '"' + (invoice.needsApproval ? ' disabled' : '') + '></label>').join('') + '</div></details>' : '');
      const total = invoices.reduce((sum,bill) => sum + Math.round(number(bill.due) * 100),0) / 100, now = canPayNow();
      owed.hidden = !id;
      owed.innerHTML = !id ? '' : '<span>' + (invoices.length ? (receive ? 'Owes you ' : 'You owe ') + '<strong>' + currency(total) + '</strong> on ' + count(invoices.length,'bill') + '.' : 'No open bills' + (pos ? ' here.' : '.')) + '</span>' +
        (now ? '<button type="button" class="oa-link" data-pay-full>' + (now < total ? 'Pay now ' : 'Full amount ') + currency(now) + '</button>' : '') +
        (blocked.length ? '<small>' + count(blocked.length,'bill is','bills are') + ' not approved yet, so you cannot pay ' + (blocked.length === 1 ? 'it' : 'them') + ' now. Approve ' + (blocked.length === 1 ? 'it' : 'them') + ' in Purchase first.</small>' : '') +
        (pos ? '<small>' + currency(pos) + ' is for POS credit bills. Take that money in POS.</small>' : '');
    }
    // The oldest bill is paid first, until the money runs out.
    function allocate() {
      let remaining = Math.round(number(form.elements.amount.value) * 100);
      billInputs().forEach(input => {
        const value = Math.min(remaining,Math.round(number(input.max) * 100));
        input.value = value > 0 ? (value / 100).toFixed(2) : '';
        remaining -= Math.max(0,value);
      });
    }
    const split = () => {
      const used = billInputs().filter(input => number(input.value) > 0), assigned = used.reduce((sum,input) => sum + Math.round(number(input.value) * 100),0);
      return { used, assigned:assigned / 100, extra:(Math.round(number(form.elements.amount.value) * 100) - assigned) / 100 };
    };
    function updateSummary() {
      const element = fields.querySelector('[data-payment-summary]');
      if (!element) return;
      const { used, assigned, extra } = split();
      element.hidden = !form.elements.partyId.value || (number(form.elements.amount.value) <= 0 && !assigned);
      element.classList.toggle('oa-late',extra < 0);
      element.innerHTML = extra < 0 ? 'You put <strong>' + currency(-extra) + '</strong> too much on the bills. Make it less.' :
        (assigned ? '<strong>' + currency(assigned) + '</strong> goes to ' + (used.length === 1 ? 'bill ' + escape(data.invoices.find(row => row.id === used[0].dataset.invoiceId).number) : count(used.length,'bill') + (automaticAllocation ? ', oldest first' : '')) + '.' : '');
      // Money beyond the bills is kept only when the owner says so. This also catches a mistyped amount.
      const box = fields.querySelector('[data-advance]'), show = !element.hidden && extra > 0;
      box.hidden = !show; box.firstElementChild.disabled = !show;
      const waiting = fields.querySelector('[data-invoice-id]:disabled');
      box.lastElementChild.textContent = currency(extra) + ' is extra' + (waiting ? ' and does not pay any bill that is not approved' : '') + '. Keep it for the next bill.';
      element.hidden = element.hidden || !element.textContent;
    }
    form.addEventListener('input', event => {
      const name = event.target.name;
      if (event.target.hasAttribute('data-invoice-id')) automaticAllocation = false;
      if (name === 'amount') filledInFull = false;
      const paidWhen = name === 'date' && fields.querySelector('[data-when]');
      if (paidWhen) paidWhen.textContent = (event.target.value === data.today ? 'Paid today' : event.target.value ? 'Paid on ' + when(event.target.value) : 'Choose the date') + '. Change date or add a note';
      if (name === 'partyId') {
        if (filledInFull) form.elements.amount.value = ''; // that amount belonged to the other customer or supplier
        automaticAllocation = true; filledInFull = false; updateBills();
      }
      if (form.elements.partyId && automaticAllocation) allocate();
      if (form.elements.accountId) updateAccount();
      updateSummary();
    });
    fields.addEventListener('click', event => {
      if (!event.target.closest('[data-pay-full]')) return;
      form.elements.amount.value = canPayNow().toFixed(2);
      automaticAllocation = true; filledInFull = true;
      allocate(); updateAccount(); updateSummary();
      form.elements.amount.focus();
    });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (busy || !form.reportValidity()) return;
      const values = Object.fromEntries(new FormData(form));
      const parts = form.elements.partyId ? split() : { used:[], extra:0 };
      if (parts.extra < 0) { fields.querySelector('[data-split]').open = true; parts.used[0].focus(); return; }
      const payload = { ...values, organizationPartyId:data.organizationPartyId, kind:currentKind, requestId, name:values.accountName, method:!form.elements.partyId ? undefined : chosenAccount()?.type === 'CASH' ? 'CASH' : values.paymentMode,
        advance:parts.extra > 0, allocations:parts.used.map(input => ({ invoiceId:input.dataset.invoiceId, amount:input.value })) };
      const errorBox = root.querySelector('[data-form-error]');
      const save = root.querySelector('[data-save]');
      const label = save.textContent;
      let next = null;
      busy = true; save.disabled = true; save.textContent = 'Saving…'; errorBox.hidden = true;
      try {
        const response = await fetch(root.dataset.saveApi, { method:'POST',credentials:'same-origin',headers:{ Accept:'application/json' },body:new URLSearchParams({ payloadJson:JSON.stringify(payload),moquiSessionToken:root.dataset.token }) });
        const result = await response.json();
        if (!response.ok || !result.saved) throw new Error(result.error || 'The entry could not be saved. Check the details and try again.');
        if (!root.isConnected) return;
        dialog.close(); notice(result.message || 'This entry was already saved.'); next = resume; await load();
      } catch (error) {
        // Pressing Save again is safe: the server keeps one entry for each opened form.
        errorBox.textContent = error instanceof TypeError ? 'The internet was cut. Press ' + label + ' again. It will not be saved twice.' :
          error.name === 'SyntaxError' ? 'We could not check if this was saved. Reload the page, sign in if asked, and look for it in the list before you enter it again.' : error.message;
        errorBox.hidden = false; errorBox.scrollIntoView({ block:'nearest' });
      } finally { busy = false; save.disabled = false; save.textContent = label; }
      if (next && data.accounts.length) open(...next);
    });
    form.addEventListener('invalid', event => { const box = event.target.closest('details'); if (box) box.open = true; }, true);
    dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });

    /* Clicks, search and dates */
    root.addEventListener('click', event => {
      const button = event.target.closest('button,a');
      if (!button || !root.contains(button)) return;
      if (button.dataset.period) choosePeriod(button.dataset.period);
      if (button.dataset.action) open(button.dataset.action,button.dataset.party);
      if (button.hasAttribute('data-close') && !busy) dialog.close();
      if (button.hasAttribute('data-retry')) { notice(''); load(); }
      if (button.hasAttribute('data-export')) download(button.dataset.export);
      if (button.dataset.page) {
        page += number(button.dataset.page);
        renderList();
        (content.querySelector('[data-page="' + button.dataset.page + '"]:not(:disabled)') || content.querySelector('[data-page]:not(:disabled)'))?.focus();
      }
    });
    // Typing or picking a filter redraws only the rows, so the search box keeps its place.
    content.addEventListener('input', event => { if (event.target.matches('[data-search]')) { term = event.target.value; page = 0; renderList(); } });
    content.addEventListener('change', event => { if (event.target.matches('[data-pick]')) { pick = event.target.value; page = 0; renderList(); } });
    custom.addEventListener('toggle', () => { if (!custom.open) [from.value,to.value] = range; }); // dates typed but not shown are dropped
    // Safari gives focus to the page around the box, not to the button that was tapped. That is not leaving the box.
    custom.addEventListener('focusout', event => { const next = event.relatedTarget; if (next && !custom.contains(next) && !next.contains(custom)) custom.open = false; });
    custom.addEventListener('keydown', event => { if (event.key === 'Escape' && custom.open) { custom.open = false; custom.firstElementChild.focus(); } });
    dateForm.addEventListener('submit', event => {
      event.preventDefault();
      if (from.value > to.value) [from.value,to.value] = [to.value,from.value];
      choosePeriod('custom');
    });
    function download(type) {
      // Plain column names for a spreadsheet, without the record numbers this page works with.
      const due = type => row => ({ Type:type,Name:row.name,'Open bills':row.bills,Outstanding:row.total,Overdue:row.overdue });
      const movement = row => ({ Date:row.date,Type:kindOf(row)[0],Name:row.name,Details:row.description,Category:row.kind === 'EXPENSE' ? row.category : '',Account:row.account,Method:methods[row.method] || '',
        Reference:row.reference,Amount:row.amount,'Kept as advance':row.advance,Status:row.reversed ? 'Reversed' : '' });
      const expense = row => ({ Date:row.date,Expense:row.description,Category:row.category,'Paid from':row.account,Amount:Math.abs(row.amount) });
      let rows;
      if (type === 'profit') {
        const p = data.profit, yes = value => value ? 'Yes' : 'No';
        rows = [{ From:data.from,To:data.to,Currency:data.currency,Sales:p.sales,Returns:p.returns,'Net sales':p.netSales,'Cost of items sold':p.costOfGoods,'Operating expenses':p.operatingExpenses,'Stock wastage':p.stockLoss,'Operating profit':p.netProfit,'All costs known':yes(p.complete),Estimated:yes(p.estimated),'Items without a cost':p.missingCostCount }];
      } else if (type === 'dues') rows = [...data.customers.map(due('Customer')),...data.suppliers.map(due('Supplier'))];
      else if (type === 'movements') rows = data.movements.map(movement);
      else rows = filtered.map({ customers:due('Customer'),suppliers:due('Supplier'),expenses:expense }[view] || movement);
      if (!rows.length) { notice('There are no matching records to export.'); return; }
      const keys = Object.keys(rows[0]);
      const cell = value => { let text = value == null ? '' : String(value); if (typeof value === 'string' && /^[=+@\-\t\r]/.test(text)) text = "'" + text; return '"' + text.replace(/"/g,'""') + '"'; };
      const csv = '\ufeff' + [keys.map(cell).join(','),...rows.map(row => keys.map(key => cell(row[key])).join(','))].join('\r\n');
      const url = URL.createObjectURL(new Blob([csv],{ type:'text/csv;charset=utf-8' }));
      const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'Accounting-' + view + '-' + data.today + '.csv'; anchor.click(); setTimeout(() => URL.revokeObjectURL(url),1000);
    }
    showPeriod();
    load();
    if (['overview','reports'].includes(view)) {
      const refresh = setInterval(() => {
        if (!root.isConnected) { clearInterval(refresh); return; }
        // All Time reads every record, so it refreshes only when asked.
        if (period !== 'all' && document.visibilityState === 'visible' && !dialog.open && !busy && !custom.open) load(true);
      },60000);
    }
  }
  window.ideaOwnerAccounting = function () { document.querySelectorAll('[data-owner-accounting]').forEach(mount); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',window.ideaOwnerAccounting);
  else window.ideaOwnerAccounting();
  new MutationObserver(window.ideaOwnerAccounting).observe(document.documentElement,{ childList:true,subtree:true });
  // A click anywhere else closes the custom dates box.
  document.addEventListener('click', event => document.querySelectorAll('.oa-custom[open]').forEach(box => { if (!box.contains(event.target)) box.open = false; }));
}());
