(function () {
  'use strict';
  if (window.ideaOwnerAccounting) { window.ideaOwnerAccounting(); return; }
  const escape = value => String(value == null ? '' : value).replace(/[&<>"']/g, ch => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[ch]));
  const number = value => Number(value || 0);
  function mount(root) {
    if (root.dataset.ready) return;
    root.dataset.ready = 'true';
    const view = root.dataset.view;
    const descriptions = {
      overview:'Your money, dues and recent activity in one place',
      payments:'Record money received from customers or paid to suppliers',
      accounts:'Keep track of the cash and bank accounts you use every day',
      customers:'See who owes you money and record a collection',
      suppliers:'See what you owe and record a supplier payment',
      expenses:'Record the business costs you have already paid',
      reports:'See your profit, recorded costs and money movement'
    };
    root.querySelector('[data-page-description]').textContent = descriptions[view] || descriptions.payments;
    const base = new URL(root.dataset.read, location.origin).pathname.replace(/\/ownerData$/, '');
    const content = root.querySelector('[data-content]');
    const dialog = root.querySelector('[data-money-dialog]');
    const form = root.querySelector('[data-money-form]');
    const fields = root.querySelector('[data-form-fields]');
    const filter = root.querySelector('[data-search]');
    const dateForm = root.querySelector('[data-dates]');
    dateForm.hidden = ['customers','suppliers'].includes(view);
    let loadVersion = 0;
    let data, page = 0, filtered = [], currentKind, requestId, busy = false, automaticAllocation = true;
    const currency = value => {
      try { return new Intl.NumberFormat('en-IN', { style:'currency', currency:data.currency, maximumFractionDigits:2 }).format(number(value)); }
      catch (_) { return escape(data.currency) + ' ' + number(value).toFixed(2); }
    };
    const action = (kind, text, party) => data.canWrite ? '<button type="button" class="oa-button" data-action="' + kind + '"' + (party ? ' data-party="' + escape(party) + '"' : '') + '>' + text + '</button>' : '';
    const metric = (label, value, note) => '<article class="oa-metric"><span>' + label + '</span><strong>' + currency(value) + '</strong><small>' + note + '</small></article>';
    const section = (title, body, extra) => '<section class="oa-section"><header class="oa-section-head"><h2>' + title + '</h2>' + (extra || '') + '</header>' + body + '</section>';
    const empty = (title, text, button) => '<div class="oa-empty"><span class="material-icons" aria-hidden="true">receipt_long</span><h3>' + title + '</h3><p>' + text + '</p>' + (button || '') + '</div>';
    function notice(message, error) {
      const element = root.querySelector('[data-notice]');
      element.textContent = message;
      element.classList.toggle('oa-error', !!error);
      element.hidden = !message;
    }
    async function load() {
      const version = ++loadVersion;
      content.setAttribute('aria-busy', 'true');
      const query = { view, from:dateForm.elements.dashDate.value, to:dateForm.elements.dashDateTo.value };
      try {
        const url = new URL(root.dataset.read, location.origin);
        url.searchParams.set('queryJson', JSON.stringify(query));
        const response = await fetch(url, { cache:'no-store', credentials:'same-origin', headers:{ Accept:'application/json' } });
        const result = await response.json();
        if (!response.ok || result.error) throw new Error(result.error || 'Your records could not be loaded. Try again.');
        if (!root.isConnected || version !== loadVersion) return;
        data = result;
        dateForm.elements.dashDate.value = data.from;
        dateForm.elements.dashDateTo.value = data.to;
        root.querySelector('[data-write-actions]').hidden = !data.canWrite;
        page = 0;
        render();
        const params = new URLSearchParams(location.search);
        if (params.has('record') && !root.dataset.initialAction) {
          root.dataset.initialAction = 'true';
          if (['RECEIVE','PAY'].includes(params.get('record')) && data.canWrite) open(params.get('record'), params.get('partyId'));
        }
      } catch (error) {
        if (!root.isConnected) return;
        notice(error instanceof SyntaxError ? 'Your session may have expired. Reload this page to sign in again.' : error.message, true);
        if (!data) content.innerHTML = empty('Records could not be loaded', 'Your saved information has not changed.', '<button type="button" class="oa-button" data-retry>Try again</button>');
      } finally { if (version === loadVersion) content.setAttribute('aria-busy', 'false'); }
    }
    function search(rows) {
      const term = filter.value.trim().toLocaleLowerCase();
      return term ? rows.filter(row => Object.values(row).some(value => typeof value !== 'object' && String(value || '').toLocaleLowerCase().includes(term))) : rows;
    }
    function table(headers, rows, row, limit) {
      filtered = rows;
      if (!rows.length) return empty(filter.value ? 'No matching records' : 'No records yet', filter.value ? 'Try another name, account or reference.' : 'Recorded activity will appear here.');
      const size = limit || 20;
      page = Math.min(page, Math.max(0, Math.ceil(rows.length / size) - 1));
      const start = page * size;
      return '<div class="oa-table-wrap"><table class="oa-table"><thead><tr>' + headers.map(label => '<th scope="col"' + (['Amount','Outstanding','Due','Overdue'].includes(label) ? ' class="oa-number"' : '') + '>' + label + '</th>').join('') + '</tr></thead><tbody>' + rows.slice(start,start + size).map(row).join('') + '</tbody></table></div>' +
        (!limit ? '<div class="oa-pagination"><span>Showing ' + (start + 1) + '–' + Math.min(start + size, rows.length) + ' of ' + rows.length + '</span><div><button type="button" class="oa-button" data-page="-1" ' + (page === 0 ? 'disabled' : '') + '>Previous</button><button type="button" class="oa-button" data-page="1" ' + (start + size >= rows.length ? 'disabled' : '') + '>Next</button></div></div>' : '');
    }
    function movementRow(row) {
      const kind = { RECEIVE:'Receipt', PAY:'Supplier payment', EXPENSE:'Expense', ACCOUNT:'Opening balance', TRANSFER:'Transfer', MOVEMENT:'Account movement', REVERSAL:'Reversal' }[row.kind] || row.kind;
      return '<tr><td class="oa-date">' + escape(row.date || '—') + '</td><td><strong>' + escape(row.name || row.description) + '</strong><small>' + escape(row.reference || row.paymentId || row.id) + (number(row.advance) > 0 ? ' · Advance ' + currency(row.advance) : '') + '</small></td><td><span class="oa-badge">' + escape(kind) + '</span>' + (row.reversed ? '<small>Reversed</small>' : '') + '</td><td>' + escape(row.account) + '<small>' + escape(row.method) + '</small></td><td class="oa-number ' + (row.amount > 0 ? 'oa-positive' : 'oa-negative') + '">' + (row.amount > 0 ? '+' : '−') + currency(Math.abs(row.amount)) + '</td></tr>';
    }
    function duesAction(row, receive) {
      return (row.nativeTotal > 0 ? action(receive ? 'RECEIVE' : 'PAY', receive ? 'Receive payment' : 'Pay supplier',row.id) : '') +
        (receive && row.posTotal > 0 ? '<a class="oa-button" href="' + base.replace(/\/Accounting$/,'') + '/pos/CreditBills">Collect POS dues</a>' : '');
    }
    function duesRow(row, receive) {
      return '<tr><td><strong>' + escape(row.name) + '</strong></td><td>' + row.bills + '</td><td class="oa-number">' + currency(row.total) + '</td><td class="oa-number">' + (row.overdue > 0 ? '<span class="oa-badge oa-overdue">' + currency(row.overdue) + ' overdue</span>' : '—') + '</td><td>' + duesAction(row,receive) + '</td></tr>';
    }
    function cashFlow() {
      const rows = data.movements.filter(row => ['RECEIVE','PAY','EXPENSE'].includes(row.kind) && !row.reversed);
      const days = [...new Set(rows.map(row => row.date))].sort().slice(-7);
      if (!days.length) return empty('Your cashbook starts here','Record a customer payment or a paid expense to see money moving through your business.');
      const totals = days.map(date => ({ date,
        received:rows.filter(row => row.date === date && row.amount > 0).reduce((sum,row) => sum + number(row.amount),0),
        paid:-rows.filter(row => row.date === date && row.amount < 0).reduce((sum,row) => sum + number(row.amount),0)
      }));
      const max = Math.max(1,...totals.flatMap(row => [row.received,row.paid]));
      return '<div class="oa-flow"><div class="oa-flow-legend"><span><i class="oa-flow-in"></i>Received</span><span><i class="oa-flow-out"></i>Paid</span><small>Last ' + days.length + ' active days in the selected dates</small></div>' + totals.map(row =>
        '<div class="oa-flow-row"><time datetime="' + escape(row.date) + '">' + escape(new Intl.DateTimeFormat('en-IN',{day:'numeric',month:'short'}).format(new Date(row.date + 'T12:00:00'))) + '</time><div class="oa-flow-bars"><div class="oa-flow-bar"><span class="oa-flow-in" style="width:' + (row.received/max*100).toFixed(2) + '%"></span></div><div class="oa-flow-bar"><span class="oa-flow-out" style="width:' + (row.paid/max*100).toFixed(2) + '%"></span></div></div><div class="oa-flow-values"><span>' + currency(row.received) + '</span><small>' + currency(row.paid) + '</small></div></div>'
      ).join('') + '</div>';
    }
    function profitCard() {
      const p = data.profit;
      if (!p) return '';
      const label = p.estimated ? 'Estimated operating profit' : 'Operating profit';
      return '<article class="oa-metric" data-profit-card><span>' + label + '</span><strong data-profit-amount>' +
        (p.complete ? currency(p.netProfit) : 'Cost details needed') + '</strong><small>' +
        (p.complete ? 'Selected dates · updated automatically' : p.missingCostCount + ' items have no recorded purchase cost') + '</small></article>';
    }
    function profitBreakdown() {
      const p = data.profit;
      if (!p) return '';
      const values = [ ['Sales after discounts, excluding GST',p.sales],['Returns and credit notes',-p.returns],['Net sales',p.netSales],
        [p.complete ? 'Cost of items sold' : 'Known cost of items sold',-p.costOfGoods],
        ['Gross profit',p.complete ? p.grossProfit : null],['Recorded operating expenses',-p.operatingExpenses],
        ['Stock wastage',-p.stockLoss],['Operating profit',p.netProfit] ];
      let body = '<div class="oa-report-copy"><p>Calculated from your completed bills, item costs and recorded expenses for the selected dates</p></div>';
      body += '<div class="oa-table-wrap"><table class="oa-table oa-profit-table"><thead><tr><th scope="col">Profit calculation</th><th scope="col" class="oa-number">Amount</th></tr></thead><tbody>' + values.map(([label,value]) =>
        '<tr><td>' + label + '</td><td class="oa-number">' + (value == null ? 'Cost details needed' : currency(value)) + '</td></tr>').join('') + '</tbody></table></div>';
      if (!p.complete) body += '<div class="oa-notice oa-cost-notice" role="status"><strong>Some purchase costs are missing</strong><p>Add the cost through Products or Receiving. Profit will update automatically; missing costs are never treated as zero.</p><ul>' + p.missingCosts.map(row => '<li>' + escape(row.name) + '</li>').join('') + '</ul></div>';
      if (p.estimated) body += '<p class="oa-report-copy">Older sales without a cost snapshot use recorded stock or product purchase costs and are marked as estimates. Price-only credit notes reduce sales without assuming goods were restocked.</p>';
      body += '<p class="oa-report-copy">Customer collections, supplier payments, opening balances and transfers do not change profit. Expenses include Accounting, POS and approved employee claims. Record each expense once.</p>';
      return section('Profit & loss',body,'<button type="button" class="oa-button" data-export="profit">Download CSV</button>');
    }
    function render() {
      const s = data.summary;
      let html = '';
      if (view === 'overview') {
        html = '<div class="oa-metrics">' + profitCard() + metric('Cash & bank balance',s.balance,'Current tracked account balances') + metric('Customer dues',s.customerDues,'Still to collect') + metric('Supplier dues',s.supplierDues,'Still to pay') + '</div>';
        html += section('Money in & money out',cashFlow());
        html += '<div class="oa-two-columns">' + section('Recent money activity', table(['Date','Details','Type','Account','Amount'],search(data.movements),movementRow,5),'<a href="' + base + '/Payments">View all</a>') +
          section('Customers to follow up',data.customers.length ? '<div class="oa-followups">' + search(data.customers).slice(0,5).map(row => '<div class="oa-followup"><div><strong>' + escape(row.name) + '</strong><small>' + row.bills + ' open ' + (row.bills === 1 ? 'bill' : 'bills') + '</small></div><div class="oa-followup-action"><strong>' + currency(row.total) + '</strong>' + duesAction(row,true) + '</div></div>').join('') + '</div>' : empty('No customer dues','There is nothing outstanding to collect.'),'<a href="' + base + '/CustomerDues">View dues</a>') + '</div>';
        if (!data.accounts.length) html += section('Start your cash & bank book',empty('Add your first account','Choose Cash or Bank and enter its opening balance.',action('ACCOUNT','Add account')));
      } else if (view === 'accounts') {
        html = '<div class="oa-section-head"><p class="oa-subtle">UPI receipts belong to the bank account where the money arrives.</p><div class="oa-actions">' + action('ACCOUNT','Add account') + (data.accounts.length >= 2 ? action('TRANSFER','Move money') : '') + '</div></div>';
        const accounts = search(data.accounts);
        html += accounts.length ? '<div class="oa-account-grid">' + accounts.map(account => '<article class="oa-account"><span class="material-icons" aria-hidden="true">' + (account.type === 'CASH' ? 'payments' : 'account_balance') + '</span><h2>' + escape(account.name) + '</h2><p class="oa-subtle">' + (account.type === 'CASH' ? 'Cash account' : 'Bank account · UPI supported') + '</p><strong>' + currency(account.balance) + '</strong><span class="oa-subtle">Recorded balance</span></article>').join('') + '</div>' : empty('No accounts yet','Add the cash or bank account you use for business.',action('ACCOUNT','Add account'));
        html += section('Account movements',table(['Date','Details','Type','Account','Amount'],search(data.movements),movementRow),'<button type="button" class="oa-button" data-export>Export CSV</button>');
      } else if (view === 'customers' || view === 'suppliers') {
        const receive = view === 'customers';
        const rows = search(receive ? data.customers : data.suppliers);
        html = '<div class="oa-metrics">' + metric(receive ? 'To collect' : 'To pay',receive ? s.customerDues : s.supplierDues,'Current outstanding balances') + metric('Overdue',(receive ? data.customers : data.suppliers).reduce((sum,row) => sum + number(row.overdue),0),'Based on each bill’s due date') + '</div>';
        html += section(receive ? 'Customer dues' : 'Supplier dues',table([receive ? 'Customer' : 'Supplier','Open bills','Outstanding','Overdue',''],rows,row => duesRow(row,receive)),'<button type="button" class="oa-button" data-export>Export CSV</button>');
      } else if (view === 'expenses') {
        html = '<div class="oa-metrics">' + metric('Recorded expenses',s.expenses,'Selected date range') + metric('Number of expenses',0,'') .replace(/<strong>.*?<\/strong>/,'<strong>' + data.expenses.length + '</strong>') + '</div>';
        html += section('Paid expenses',table(['Date','Expense','Category','Paid from','Amount'],search(data.expenses),row => '<tr><td class="oa-date">' + escape(row.date) + '</td><td><strong>' + escape(row.description) + '</strong></td><td>' + escape(row.category) + '</td><td>' + escape(row.account) + '</td><td class="oa-number">' + currency(Math.abs(row.amount)) + '</td></tr>'),action('EXPENSE','Record expense'));
      } else if (view === 'reports') {
        const p = data.profit;
        html = '<div class="oa-metrics">' + profitCard() + metric('Net sales',p.netSales,'After discounts and returns · excluding GST') + metric(p.complete ? 'Cost of items sold' : 'Known item costs',p.costOfGoods,'Recorded sale costs') + metric('Operating expenses',p.operatingExpenses,'Recorded expenses for the selected dates') + '</div>';
        html += profitBreakdown();
        html += '<p class="oa-report-copy"><a class="oa-button" href="' + base + '/PaymentHistory">All payment records &amp; exports</a></p>';
        html += '<div class="oa-report-grid"><article class="oa-report-card"><h2>Money movement</h2><p>Receipts, supplier payments, expenses and transfers for the selected dates.</p><button type="button" class="oa-button" data-export="movements">Download CSV</button></article><article class="oa-report-card"><h2>Outstanding dues</h2><p>Current customer and supplier balances with their open bill counts.</p><button type="button" class="oa-button" data-export="dues">Download CSV</button></article></div>';
        html += '<p class="oa-report-copy">' + escape(data.reportNote) + '</p>';
      } else {
        html = '<div class="oa-metrics">' + metric('Money received',s.received,'Selected date range') + metric('Money paid',s.paid,'Selected date range') + '</div>';
        html += section('Receipts & payments',table(['Date','Details','Type','Account','Amount'],search(data.movements.filter(row => ['RECEIVE','PAY'].includes(row.kind))),movementRow),'<button type="button" class="oa-button" data-export>Export CSV</button>');
      }
      const mode = '<aside class="oa-notice oa-cashbook-mode" data-cashbook-mode><strong>Cashbook workspace</strong><p>Opening balances, transfers and expenses entered here are cashbook records and are not posted to the general ledger. Profit is calculated automatically from recorded sales, costs and expenses.</p>' + (!data.cashbookEnabled ? '<p>Money entry is view-only until support enables the cashbook for this business.</p>' : '') + '</aside>';
      content.innerHTML = mode + html;
      content.querySelectorAll('.oa-metrics').forEach(group => { if (group.children.length <= 2) group.classList.add('oa-metrics-compact'); });
      content.querySelectorAll('.oa-table').forEach(table => {
        const headings = [...table.querySelectorAll('th')].map(cell => cell.textContent);
        if (['Customer','Supplier'].includes(headings[0])) table.classList.add('oa-dues-table');
        table.querySelectorAll('tbody tr').forEach(row => [...row.cells].forEach((cell,index) => cell.dataset.label = headings[index]));
      });
    }
    const options = (rows, label, placeholder) => '<option value="">' + placeholder + '</option>' + rows.map(row => '<option value="' + escape(row.id) + '">' + escape(label(row)) + '</option>').join('');
    const input = (name,label,type,value,extra) => '<label>' + label + '<input name="' + name + '" type="' + type + '" value="' + escape(value || '') + '" ' + (extra || '') + '></label>';
    function open(kind, party) {
      if (!data.canWrite || busy) return;
      if (kind !== 'ACCOUNT' && !data.accounts.length) { notice('Add a cash or bank account first.'); open('ACCOUNT'); return; }
      currentKind = kind;
      automaticAllocation = true;
      requestId = window.crypto.randomUUID ? window.crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)),value => value.toString(16).padStart(2,'0')).join('');
      const titles = { RECEIVE:['Receive customer payment','Save receipt'], PAY:['Pay supplier','Save payment'], ACCOUNT:['Add cash or bank account','Add account'], TRANSFER:['Move money between accounts','Record transfer'], EXPENSE:['Record paid expense','Save expense'] };
      root.querySelector('#oa-form-title').textContent = titles[kind][0];
      root.querySelector('[data-save]').textContent = titles[kind][1];
      root.querySelector('[data-form-description]').textContent = kind === 'RECEIVE' ? 'Record money already received from your customer' : kind === 'PAY' ? 'Record money already paid to your supplier' : '';
      root.querySelector('[data-form-error]').hidden = true;
      let html = '';
      if (kind === 'RECEIVE' || kind === 'PAY') {
        const parties = data.parties.filter(p => p.roles.some(role => (kind === 'RECEIVE' ? ['Customer','CustomerBillTo'] : ['Supplier','Vendor']).includes(role)));
        html = '<label>' + (kind === 'RECEIVE' ? 'Customer' : 'Supplier') + '<select name="partyId" required>' + options(parties,row => row.name,'Choose a ' + (kind === 'RECEIVE' ? 'customer' : 'supplier')) + '</select></label>';
      }
      html += '<div class="oa-form-grid">';
      if (kind === 'ACCOUNT') html += input('accountName','Account name','text','','required maxlength="80" placeholder="e.g. Shop cash or Current account"') + '<label>Account type<select name="accountType" required><option value="CASH">Cash</option><option value="BANK">Bank / UPI</option></select></label>';
      html += input('amount',kind === 'ACCOUNT' ? 'Opening balance (' + escape(data.currency) + ')' : 'Amount (' + escape(data.currency) + ')','number',kind === 'ACCOUNT' ? '0' : '', 'required min="' + (kind === 'ACCOUNT' ? '0' : '0.01') + '" step="0.01" max="9999999999.99" inputmode="decimal"');
      html += input('date',kind === 'ACCOUNT' ? 'Opening balance date' : 'Payment date','date',data.today,'required max="' + escape(data.today) + '"');
      if (kind === 'RECEIVE' || kind === 'PAY') html += '<label>Payment method<select name="paymentMode" required><option value="CASH">Cash</option><option value="UPI">UPI</option><option value="BANK">Bank transfer</option></select></label>';
      if (kind !== 'ACCOUNT') html += '<label>' + (kind === 'RECEIVE' ? 'Receive into' : kind === 'TRANSFER' ? 'Move from' : 'Pay from') + '<select name="accountId" required data-account-options></select><span class="oa-help" data-account-help></span></label>';
      if (kind === 'TRANSFER') html += '<label>Move to<select name="otherAccountId" required>' + options(data.accounts,row => row.name,'Choose another account') + '</select></label>';
      if (kind === 'EXPENSE') html += '<label>Category<select name="category" required><option value="">Choose category</option>' + ['Rent','Utilities','Wages','Transport','Supplies','Other'].map(category => '<option>' + category + '</option>').join('') + '</select></label>';
      if (!['RECEIVE','PAY','ACCOUNT'].includes(kind)) html += '<label class="oa-wide">' + (kind === 'EXPENSE' ? 'What did you pay for?' : 'Note (optional)') + '<textarea name="description" rows="2" maxlength="250" ' + (kind === 'EXPENSE' ? 'required' : '') + '></textarea></label>';
      html += '</div>' + (['RECEIVE','PAY'].includes(kind) ? '<div data-bills></div>' : '') + '<div class="oa-payment-summary" data-payment-summary hidden></div>';
      if (['RECEIVE','PAY'].includes(kind)) html += '<details class="oa-optional"><summary>Add a reference or note</summary><div class="oa-form-grid">' + input('reference','Reference / UTR','text','','maxlength="100"') + '<label class="oa-wide">Note<textarea name="description" rows="2" maxlength="250"></textarea></label></div></details>';
      fields.innerHTML = html;
      if (form.elements.accountId) updateAccounts();
      if (party && form.elements.partyId) form.elements.partyId.value = party;
      if (form.elements.partyId) updateBills();
      dialog.showModal();
      root.querySelector('[data-form-eyebrow]').textContent = kind === 'RECEIVE' ? 'Money in' : kind === 'PAY' || kind === 'EXPENSE' ? 'Money out' : 'Cashbook';
      setTimeout(() => form.querySelector('select,input')?.focus(),0);
    }
    function updateAccounts() {
      const mode = form.elements.paymentMode?.value;
      const selected = form.elements.accountId.value;
      const accounts = data.accounts.filter(account => !mode || (mode === 'CASH' ? account.type === 'CASH' : account.type === 'BANK'));
      form.elements.accountId.innerHTML = options(accounts,row => row.name + ' · ' + currency(row.balance),'Choose account');
      if (accounts.some(account => account.id === selected)) form.elements.accountId.value = selected;
      else if (accounts.length === 1) form.elements.accountId.value = accounts[0].id;
      updateAccountHelp();
    }
    function updateAccountHelp() {
      const account = data.accounts.find(account => account.id === form.elements.accountId?.value);
      const hint = fields.querySelector('[data-account-help]');
      if (hint) hint.textContent = account ? 'Recorded balance: ' + currency(account.balance) : 'Select where this money is held.';
    }
    function updateBills() {
      const invoices = data.invoices.filter(invoice => invoice.partyId === form.elements.partyId.value && invoice.direction === currentKind);
      const holder = fields.querySelector('[data-bills]');
      holder.innerHTML = '<div class="oa-party-balance"><span>Outstanding balance</span><strong>' + currency(invoices.reduce((sum,bill) => sum + number(bill.due),0)) + '</strong></div>' +
        (invoices.length ? '<p class="oa-subtle" style="margin-bottom:8px">The amount is split across the bills below. You can change the split.</p><div class="oa-bill-list">' + invoices.map(invoice => '<div class="oa-bill"><div><strong>' + escape(invoice.number) + '</strong><small>' + currency(invoice.due) + ' due' + (invoice.dueDate ? ' · due ' + escape(invoice.dueDate) : '') + '</small></div><label><span class="oa-help">Pay against bill</span><input type="number" data-invoice-id="' + escape(invoice.id) + '" min="0" max="' + invoice.due + '" step="0.01" inputmode="decimal" value="" aria-label="Amount for bill ' + escape(invoice.number) + '"></label></div>').join('') + '</div>' : '<p class="oa-subtle">No open bills for this party. You can record this money as an advance.</p>') +
        '<label class="oa-check"><input type="checkbox" name="advance" ' + (!invoices.length ? 'checked' : '') + '>Record any unassigned amount as an advance</label>';
      updateSummary();
    }
    function allocate() {
      let remaining = Math.round(number(form.elements.amount?.value) * 100);
      fields.querySelectorAll('[data-invoice-id]').forEach(input => {
        const value = Math.min(remaining,Math.round(number(input.max) * 100));
        input.value = value > 0 ? (value / 100).toFixed(2) : '';
        remaining -= value;
      });
    }
    function updateSummary() {
      const element = fields.querySelector('[data-payment-summary]');
      if (!element || !['RECEIVE','PAY'].includes(currentKind)) return;
      const allocated = [...fields.querySelectorAll('[data-invoice-id]')].reduce((sum,input) => sum + number(input.value),0);
      const advance = Math.round((number(form.elements.amount.value) - allocated) * 100) / 100;
      element.hidden = false;
      element.innerHTML = '<span>Assigned to bills <strong>' + currency(allocated) + '</strong></span><span>' + (advance >= 0 ? 'Remaining / advance ' : 'Over-assigned ') + '<strong>' + currency(Math.abs(advance)) + '</strong></span>';
    }
    form.addEventListener('change', event => {
      if (event.target.name === 'partyId') { automaticAllocation = true; updateBills(); allocate(); updateSummary(); }
      if (event.target.name === 'paymentMode') updateAccounts();
      if (event.target.name === 'accountId') updateAccountHelp();
    });
    form.addEventListener('input', event => {
      if (event.target.hasAttribute('data-invoice-id')) automaticAllocation = false;
      if (event.target.name === 'amount' && automaticAllocation) allocate();
      updateSummary();
    });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (busy || !form.reportValidity()) return;
      const values = Object.fromEntries(new FormData(form));
      const payload = { ...values, kind:currentKind, requestId, name:values.accountName, method:values.paymentMode,
        advance:!!values.advance, allocations:[...fields.querySelectorAll('[data-invoice-id]')].filter(input => number(input.value) > 0).map(input => ({ invoiceId:input.dataset.invoiceId, amount:input.value })) };
      const errorBox = root.querySelector('[data-form-error]');
      const save = root.querySelector('[data-save]');
      const label = save.textContent;
      busy = true; save.disabled = true; save.textContent = 'Saving…'; errorBox.hidden = true;
      try {
        const response = await fetch(root.dataset.saveApi, { method:'POST',credentials:'same-origin',headers:{ Accept:'application/json' },body:new URLSearchParams({ payloadJson:JSON.stringify(payload),moquiSessionToken:root.dataset.token }) });
        const result = await response.json();
        if (!response.ok || !result.saved) throw new Error(result.error || 'The entry could not be saved. Check the details and try again.');
        if (!root.isConnected) return;
        dialog.close(); notice(result.message || 'This entry was already saved.'); await load();
      } catch (error) {
        errorBox.textContent = error instanceof SyntaxError ? 'The response was interrupted. Retry the same form to check whether it was saved.' : error.message;
        errorBox.hidden = false; errorBox.scrollIntoView({ block:'nearest' });
      } finally { busy = false; save.disabled = false; save.textContent = label; }
    });
    dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
    root.addEventListener('click', event => {
      const button = event.target.closest('button,a'); if (!button) return;
      if (button.hasAttribute('data-action')) open(button.dataset.action,button.dataset.party);
      if (button.hasAttribute('data-close') && !busy) dialog.close();
      if (button.hasAttribute('data-retry')) { notice(''); load(); }
      if (button.hasAttribute('data-page')) { page += number(button.dataset.page); render(); }
      if (button.hasAttribute('data-export')) download(button.dataset.export);
    });
    filter.addEventListener('input', () => { page = 0; if (data) render(); });
    dateForm.addEventListener('submit', event => { event.preventDefault(); notice(''); load(); });
    function download(type) {
      let rows;
      if (type === 'profit') {
        const p = data.profit;
        rows = [{ From:data.from,To:data.to,Currency:data.currency,Sales:p.sales,Returns:p.returns,NetSales:p.netSales,CostOfGoods:p.costOfGoods,OperatingExpenses:p.operatingExpenses,StockLoss:p.stockLoss,Profit:p.netProfit,Complete:p.complete,Estimated:p.estimated,MissingCosts:p.missingCostCount }];
      } else if (type === 'dues') rows = [...data.customers.map(row => ({ Type:'Customer',...row })),...data.suppliers.map(row => ({ Type:'Supplier',...row }))];
      else if (type === 'movements') rows = data.movements;
      else rows = filtered;
      if (!rows.length) { notice('There are no matching records to export.'); return; }
      const keys = Object.keys(rows[0]);
      const cell = value => { let text = value == null ? '' : String(value); if (typeof value === 'string' && /^[=+@\-\t\r]/.test(text)) text = "'" + text; return '"' + text.replace(/"/g,'""') + '"'; };
      const csv = '\ufeff' + [keys.map(cell).join(','),...rows.map(row => keys.map(key => cell(row[key])).join(','))].join('\r\n');
      const url = URL.createObjectURL(new Blob([csv],{ type:'text/csv;charset=utf-8' }));
      const link = document.createElement('a'); link.href = url; link.download = 'Accounting-' + view + '-' + data.today + '.csv'; link.click(); setTimeout(() => URL.revokeObjectURL(url),1000);
    }
    load();
    if (['overview','reports'].includes(view)) {
      const refresh = setInterval(() => {
        if (!root.isConnected) { clearInterval(refresh); return; }
        if (document.visibilityState === 'visible' && !dialog.open && !busy && !dateForm.contains(document.activeElement)) load();
      },60000);
    }
  }
  window.ideaOwnerAccounting = function () { document.querySelectorAll('[data-owner-accounting]').forEach(mount); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',window.ideaOwnerAccounting);
  else window.ideaOwnerAccounting();
  new MutationObserver(window.ideaOwnerAccounting).observe(document.documentElement,{ childList:true,subtree:true });
}());
