(function () {
  'use strict';
  window.zenithContactToolsInit = function () {
    var root = document.getElementById('zenithContactTools');
    if (!root || root.zenithContactToolsReady) return;
    root.zenithContactToolsReady = true;
    var $ = function (id) { return root.querySelector('#zct-' + id); };
    var model = JSON.parse(root.dataset.model), filters = model.filters, page = model.page, size = model.pageSize;
    var life = new AbortController(), request, timer, toastTimer, pending = false;
    var content = $('content'), dialog = $('dialog');
    var paths = {
      search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>',
      plus:'<path d="M12 5v14M5 12h14"/>', left:'<path d="m15 6-6 6 6 6"/>', right:'<path d="m9 6 6 6-6 6"/>',
      close:'<path d="m6 6 12 12M18 6 6 18"/>', download:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
      filter:'<path d="M4 6h16M7 12h10m-7 6h4"/>', columns:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16m6-16v16"/>',
      edit:'<path d="m14 5 5 5M4 20l5-1L20 8a2 2 0 0 0-5-5L4 14z"/>', sort:'<path d="m8 9 4-4 4 4m-8 6 4 4 4-4"/>',
      save:'<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h12l4 4v12a2 2 0 0 1-2 2Z"/><path d="M17 21v-8H7v8M7 3v5h8"/>',
      users:'<circle cx="9" cy="8" r="3"/><path d="M2 21v-3a7 7 0 0 1 14 0v3m1-17a3 3 0 0 1 0 6m2 5a6 6 0 0 1 3 5"/>',
      tag:'<path d="M3 3h7l11 11-7 7L3 10z"/><circle cx="7.5" cy="7.5" r=".8"/>',
      trash:'<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/>',
      info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10h.01"/>',
      warning:'<path d="m12 3 10 18H2zM12 9v5m0 3h.01"/>'
    };
    function ico(key) { return '<svg viewBox="0 0 24 24" aria-hidden="true">' + (paths[key] || '') + '</svg>'; }
    // Every interpolated ERP value is HTML escaped; SVG paths and class names are constants.
    function esc(value) { return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) { return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
    function money(value) { return Number(value || 0).toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2}); }
    function options(list, value, placeholder) {
      return (placeholder !== undefined ? '<option value="">' + esc(placeholder) + '</option>' : '') + list.map(function (o) {
        var id = typeof o === 'string' ? o : o.id, name = typeof o === 'string' ? o : o.name;
        return '<option value="' + esc(id) + '"' + (id === value ? ' selected' : '') + '>' + esc(name) + '</option>';
      }).join('');
    }
    function nav(screen, id) {
      var u = new URL(location.href); u.pathname = u.pathname.replace(/\/[^/]*\/?$/, '/' + screen); u.search = ''; u.hash = '';
      if (id) u.searchParams.set('customerGroupId', id); return u.pathname + u.search;
    }
    function endpoint(action) { var u = new URL(location.href); u.pathname = u.pathname.replace(/\/$/, '') + '/' + action; u.search = ''; u.hash = ''; return u; }
    function params() {
      var p = new URLSearchParams(filters); p.set('page', page); p.set('pageSize', size);
      if (model.kind === 'group' && model.group) p.set('customerGroupId', model.group.id); return p;
    }
    function error(message) { $('error').textContent = message || ''; $('error').hidden = !message; }
    function toast(message) { clearTimeout(toastTimer); $('toast').textContent = message; $('toast').hidden = false; toastTimer = setTimeout(function () { $('toast').hidden = true; }, 4000); }
    async function load() {
      clearTimeout(timer); if (request) request.abort(); request = new AbortController(); var current = request;
      content.setAttribute('aria-busy', 'true'); error('');
      try {
        var url = endpoint('toolData'); url.search = params();
        var response = await fetch(url, {credentials:'same-origin', signal:current.signal, headers:{Accept:'application/json'}});
        if (!response.ok) throw new Error('Could not load Contacts. Please try again.');
        var next = await response.json(); if (!root.isConnected || current.signal.aborted) return;
        if (!next.kind) throw new Error('Your session has expired. Sign in and reload this page.');
        var active = document.activeElement, searchFocus = active && active.id === 'zct-groupSearch', position = searchFocus ? active.selectionStart : 0;
        model = next; filters = model.filters; page = model.page; size = model.pageSize; render();
        if (searchFocus && $('groupSearch')) { $('groupSearch').focus(); $('groupSearch').setSelectionRange(position, position); }
      } catch (e) { if (e.name !== 'AbortError') error(e.message || 'Could not load Contacts.'); }
      finally { if (request === current) content.removeAttribute('aria-busy'); }
    }
    async function post(action, values) {
      var body = new URLSearchParams(Object.assign({}, values, {action:action, moquiSessionToken:root.dataset.token}));
      var response = await fetch(endpoint('apply'), {method:'POST',credentials:'same-origin',signal:life.signal,headers:{'Content-Type':'application/x-www-form-urlencoded',Accept:'application/json'},body:body});
      if (!response.ok) throw new Error('The action could not be completed. Reload and try again.');
      var result = await response.json(); if (!result.success) throw new Error(result.error || 'The action could not be completed.'); return result;
    }
    function showDialog(title, body, foot) {
      if (dialog.open) dialog.close();
      dialog.innerHTML = '<div class="dialog-head"><h2 id="zct-dialogTitle">' + esc(title) + '</h2><button type="button" class="iconbtn" data-close aria-label="Close dialog">' + ico('close') + '</button></div><div class="dialog-body"><div id="zct-dialogError" class="dialog-error" role="alert" hidden></div>' + body + '</div><div class="dialog-foot">' + foot + '</div>';
      dialog.showModal();
    }
    function cancel(label) { return '<button type="button" class="btn" data-close>' + (label || 'Cancel') + '</button>'; }
    async function save(action, values, message, reset) {
      if (pending) return; pending = true;
      var controls = Array.from(root.querySelectorAll('button[type="submit"],#zct-confirmMergeBtn,#zct-confirmRemove'));
      controls.forEach(function (b) { b.disabled = true; });
      try {
        await post(action, values); if (!root.isConnected) return;
        if (dialog.open) dialog.close();
        if (reset) { filters = {search:'',type:'',status:'',price:'',order:'asc'}; page = 1; }
        await load(); toast(message);
      } catch (e) {
        if (e.name !== 'AbortError') {
          if (dialog.open) { $('dialogError').textContent = e.message; $('dialogError').hidden = false; }
          else error(e.message);
        }
      } finally { pending = false; controls.forEach(function (b) { if (b.isConnected) b.disabled = false; }); }
    }
    var columnNames = {type:'Type',discount:'Discount %',days:'Credit days',limit:'Credit limit (₹)',terms:'Terms',active:'Status'};
    function groupCell(g, key) {
      if (key === 'type') return '<span class="pill group-type ' + (g.type === 'CgtRetail' ? 'retail-type' : g.type === 'CgtVip' ? 'vip-type' : '') + '">' + esc(g.typeName) + '</span>';
      if (key === 'discount') return Number(g.discount) ? esc(g.discount) + '%' : '<span class="muted">—</span>';
      if (key === 'days') return esc(g.days);
      if (key === 'limit') return money(g.limit);
      if (key === 'terms') return g.terms ? esc(g.terms) : '<span class="muted">—</span>';
      return '<span class="status ' + (g.active ? '' : 'disabled') + '">' + (g.active ? 'Active' : 'Disabled') + '</span>';
    }
    function renderGroups() {
      var count = ['type','status','price'].filter(function (k) { return filters[k]; }).length;
      var colors = [['#e9f1ff','#1268df'],['#fff0d2','#ba7900'],['#f2eaff','#8050be'],['#e0f7ee','#07996d'],['#ffe5e5','#c84141']];
      content.innerHTML = '<div class="heading extra-title"><div><h1>Customer Groups</h1><div class="sub">' + model.total + ' ' + (model.total === 1 ? 'group' : 'groups') + '</div></div><div class="heading-actions extra-heading-actions"><button class="btn" id="zct-groupCsv">' + ico('download') + ' Export CSV</button><button class="btn" id="zct-groupExcel">' + ico('download') + ' Export Excel</button>' + (model.canWrite ? '<button class="btn primary" id="zct-addGroup">' + ico('plus') + ' Add Group</button>' : '') + '</div></div><section class="card"><div class="toolbar group-toolbar"><div class="search">' + ico('search') + '<input id="zct-groupSearch" aria-label="Search customer groups" placeholder="Search by group name or ID…" value="' + esc(filters.search) + '"></div><div class="toolbar-actions"><button class="btn" id="zct-groupColumnBtn">' + ico('columns') + ' Columns</button><button class="btn filterbutton ' + (count ? 'on' : '') + '" id="zct-groupFilterBtn">' + ico('filter') + ' Filters ' + (count ? '<span class="countbadge">' + count + '</span>' : '') + '</button></div></div><div class="activefilters" ' + (count ? '' : 'hidden') + '>' + ['type','status','price'].filter(function (k) { return filters[k]; }).map(function (k) {
        var list = k === 'type' ? model.types : model.prices, found = list.find(function (x) { return x.id === filters[k]; });
        return '<span class="chip">' + (k === 'price' ? 'Price list' : k === 'type' ? 'Type' : 'Status') + ': ' + esc(found ? found.name : filters[k]) + '<button data-clear="' + k + '" aria-label="Remove ' + k + ' filter">×</button></span>';
      }).join('') + '<button class="plain" id="zct-groupClearAll">Clear all</button></div><div class="tablewrap"><table class="group-table"><thead><tr><th aria-sort="' + (filters.order === 'desc' ? 'descending' : 'ascending') + '"><button class="sort" id="zct-groupSort">Group name ' + ico('sort') + '</button></th>' + model.columns.map(function (k) { return '<th>' + columnNames[k] + '</th>'; }).join('') + '<th>Actions</th></tr></thead><tbody>' + model.groups.map(function (g) {
        var hash = Array.from(g.id).reduce(function (n, c) { return n + c.charCodeAt(0); }, 0), color = colors[hash % colors.length];
        return '<tr><td><a class="profile group-name" href="' + esc(nav('EditCustomerGroup', g.id)) + '"><div class="initial" style="background:' + color[0] + ';color:' + color[1] + '">' + esc(g.name.charAt(0).toUpperCase()) + '</div><div class="profile-text"><div class="name">' + esc(g.name) + '</div><div class="meta">ID: ' + esc(g.id) + '</div></div></a></td>' + model.columns.map(function (k) { return '<td>' + groupCell(g, k) + '</td>'; }).join('') + '<td><a class="iconbtn" href="' + esc(nav('EditCustomerGroup', g.id)) + '" title="Edit customer group" aria-label="Edit ' + esc(g.name) + '">' + ico('edit') + '</a></td></tr>';
      }).join('') + '</tbody></table>' + (model.total ? '' : '<div class="empty"><strong>No customer groups found</strong><div style="margin-top:6px">Try another search or change your filters.</div></div>') + '</div><div class="tablefoot"><span>' + (model.total ? 'Showing ' + ((page - 1) * size + 1) + '–' + Math.min(page * size, model.total) + ' of ' + model.total + ' groups' : 'Showing 0 groups') + '</span><div class="paging"><label for="zct-groupSize">Rows per page</label><select id="zct-groupSize">' + [10,20,50].map(function (n) { return '<option' + (n === size ? ' selected' : '') + '>' + n + '</option>'; }).join('') + '</select><button id="zct-groupPrev" aria-label="Previous page" ' + (page === 1 ? 'disabled' : '') + '>' + ico('left') + '</button><button class="current" aria-label="Current page">' + page + '</button><button id="zct-groupNext" aria-label="Next page" ' + (page === model.pages ? 'disabled' : '') + '>' + ico('right') + '</button></div></div></section>';
    }
    function groupFields(g) {
      var prices = model.prices.filter(function (p) { return p.active || p.id === g.price; });
      return '<div class="group-form-grid"><div class="field"><label for="zct-gName">Group Name *</label><input id="zct-gName" name="groupName" required maxlength="100" placeholder="Enter group name" value="' + esc(g.name) + '"></div><div class="field"><label for="zct-gType">Type *</label><select id="zct-gType" name="groupTypeEnumId" required>' + options(model.types, g.type) + '</select></div><div class="field"><label for="zct-gPrice">Price List</label><select id="zct-gPrice" name="priceListId">' + options(prices, g.price, 'Select price list') + '</select></div><div class="field"><label for="zct-gDiscount">Default Discount (%)</label><input id="zct-gDiscount" name="defaultDiscountPercent" type="number" min="0" max="100" step="0.01" placeholder="0" value="' + esc(g.discount) + '"></div><div class="field"><label for="zct-gDays">Credit Term (days)</label><input id="zct-gDays" name="creditTermDays" type="number" min="0" max="2147483647" step="1" placeholder="0" value="' + esc(g.days) + '"></div><div class="field"><label for="zct-gLimit">Default Credit Limit (₹)</label><input id="zct-gLimit" name="creditLimitDefault" type="number" min="0" step="0.01" placeholder="0.00" value="' + (g.limit == null ? '' : Number(g.limit).toFixed(2)) + '"></div><div class="field wide payment-field"><label for="zct-gTerms">Payment Terms</label><input id="zct-gTerms" name="paymentTerms" maxlength="255" placeholder="e.g. Net 30, Immediate" value="' + esc(g.terms) + '"></div><div class="field wide"><label for="zct-gDescription">Description</label><textarea id="zct-gDescription" name="description" maxlength="4000" placeholder="Enter description (optional)">' + esc(g.description) + '</textarea></div></div>';
    }
    function addGroup() { showDialog('Add Customer Group', '<div class="small-note" style="margin-bottom:16px">Group details &amp; pricing</div><form id="zct-createGroupForm">' + groupFields({type:'CgtWholesale'}) + '</form>', cancel() + '<button class="btn primary" type="submit" form="zct-createGroupForm">' + ico('plus') + ' Create Group</button>'); }
    function filterDialog() { showDialog('Filter customer groups', '<form id="zct-groupFilterForm" class="group-form-grid"><div class="field"><label for="zct-gfType">Type</label><select name="type" id="zct-gfType">' + options(model.types, filters.type, 'All types') + '</select></div><div class="field"><label for="zct-gfStatus">Status</label><select name="status" id="zct-gfStatus">' + options(['Active','Disabled'], filters.status, 'All statuses') + '</select></div><div class="field wide"><label for="zct-gfPrice">Price list</label><select name="price" id="zct-gfPrice">' + options(model.prices, filters.price, 'All price lists') + '</select></div></form>', '<button class="plain" id="zct-clearGroupParameters">Clear parameters</button>' + cancel() + '<button class="btn primary" form="zct-groupFilterForm" type="submit">Apply filters</button>'); }
    function columnsDialog() { showDialog('Customer group columns', '<p class="small-note" style="margin-top:0">Group name and Actions are always visible.</p><form id="zct-groupColumnsForm"><div class="columns-list">' + Object.keys(columnNames).map(function (k) { return '<label><input type="checkbox" name="columns" value="' + k + '"' + (model.columns.includes(k) ? ' checked' : '') + '> ' + columnNames[k] + '</label>'; }).join('') + '</div></form>', cancel() + '<button class="btn primary" type="submit" form="zct-groupColumnsForm">Apply columns</button>'); }
    function renderGroup() {
      var g = model.group;
      if (!g) { content.innerHTML = '<div class="empty"><h1>Customer group unavailable</h1><a class="btn" href="' + esc(nav('CustomerGroups')) + '">Back to Customer Groups</a></div>'; return; }
      content.innerHTML = '<div class="group-edit"><div class="heading"><div><h1>Edit Customer Group</h1><div class="sub">Update group details and manage members.</div></div><a class="btn violet-outline" href="' + esc(nav('CustomerGroups')) + '">' + ico('left') + ' Back to Customer Groups</a></div><div class="group-edit-grid"><section class="card"><h2>Group Details</h2><form id="zct-editGroupForm">' + groupFields(g) + '<div class="edit-foot"><label class="switchlabel"><input id="zct-groupActive" type="checkbox" role="switch" aria-label="Group active" ' + (g.active ? 'checked' : '') + '><span class="switchtrack"></span><span id="zct-groupActiveText">' + (g.active ? 'Yes' : 'No') + '</span></label>' + (model.canWrite ? '<button class="btn violet" type="submit">' + ico('save') + ' Update Group</button>' : '') + '</div></form></section><div class="group-edit-side"><section class="card"><h2>Group Summary</h2><div class="group-summary"><div class="summary-item"><span class="summary-icon">' + ico('users') + '</span><div><span class="small-note">Members</span><strong>' + g.members.length + '</strong></div></div><div class="summary-item"><span class="summary-icon">' + ico('tag') + '</span><div><span class="small-note">Type</span><strong>' + esc(g.typeName) + '</strong></div></div></div></section><section class="card"><div class="member-head"><h2>Members (' + g.members.length + ')</h2>' + (model.canWrite ? '<button class="btn violet-outline" id="zct-addMember">' + ico('plus') + ' Add Member</button>' : '') + '</div><div class="member-wrap"><table class="member-table"><thead><tr><th>Customer</th><th>Since</th><th>Actions</th></tr></thead><tbody>' + g.members.map(function (m) { return '<tr><td>' + esc(m.name) + '</td><td>' + esc(m.since) + '</td><td>' + (model.canWrite ? '<button type="button" class="iconbtn remove-member" data-remove="' + esc(m.id) + '" title="Remove member" aria-label="Remove ' + esc(m.name) + ' from group">' + ico('trash') + '</button>' : '—') + '</td></tr>'; }).join('') + '</tbody></table>' + (g.members.length ? '' : '<div class="merge-empty">No members yet.</div>') + '</div></section></div></div></div>';
      if (!model.canWrite) $('editGroupForm').querySelectorAll('input,select,textarea').forEach(function (f) { f.disabled = true; });
    }
    function addMember() {
      var eligible = model.contacts.filter(function (c) { return c.types.includes('Customer') && !model.group.members.some(function (m) { return m.id === c.id; }); });
      showDialog('Add member', eligible.length ? '<form id="zct-addMemberForm"><div class="field"><label for="zct-memberContact">Customer *</label><select id="zct-memberContact" name="partyId" required>' + options(eligible.map(function (c) { return {id:c.id,name:c.name + ' · ' + c.id}; }), '', 'Choose a customer') + '</select></div></form>' : '<p class="small-note">No eligible customers available. Add an active customer to the contacts directory first.</p>', cancel() + (eligible.length ? '<button class="btn primary" form="zct-addMemberForm" type="submit">Add Member</button>' : ''));
    }
    function removeMember(id) {
      var member = model.group.members.find(function (m) { return m.id === id; }); if (!member) return;
      showDialog('Remove member', '<p style="margin-top:0">Remove <strong>' + esc(member.name) + '</strong> from <strong>' + esc(model.group.name) + '</strong>?</p><p class="small-note">The customer record will not be deleted.</p>', cancel() + '<button class="btn primary" id="zct-confirmRemove" data-party="' + esc(id) + '">Remove member</button>');
    }
    function historyTable(list) {
      return '<div class="tablewrap"><table><thead><tr><th>When</th><th>Kept</th><th>Merged (disabled)</th></tr></thead><tbody>' + list.map(function (h) { return '<tr><td>' + esc(new Date(h.when).toLocaleString('en-IN', {dateStyle:'medium',timeStyle:'short'})) + '</td><td><strong>' + esc(h.keepName) + '</strong><div class="small-note">' + esc(h.keep) + '</div></td><td>' + esc(h.duplicateName) + '<div class="small-note">' + esc(h.duplicate) + '</div></td></tr>'; }).join('') + '</tbody></table>' + (list.length ? '' : '<div class="merge-empty">No merges recorded yet.</div>') + '</div>';
    }
    function renderMerge() {
      var opts = options(model.contacts.map(function (c) { return {id:c.id,name:c.name + ' · ' + c.id}; }), '', 'Select a contact');
      content.innerHTML = '<div class="heading extra-title"><div><h1>Merge Contacts</h1><div class="sub">Combine a duplicate contact into the one you want to keep.</div></div><a class="btn" href="' + esc(nav('FindContact')) + '">' + ico('left') + ' Back to Contacts</a></div><div class="merge-grid"><section class="card"><h2>Merge contacts</h2><div class="merge-info"><strong>' + ico('info') + ' How merging works</strong>Choose the contact to keep and the duplicate to disable. Missing primary contact details, roles and customer group memberships are transferred. Existing primary details on the kept contact are retained. Linked transaction references move to the kept contact.</div><form id="zct-mergeForm"><div class="merge-selects"><div class="field"><label for="zct-keepContact">Contact to keep *</label><select id="zct-keepContact" required>' + opts + '</select></div><div class="field"><label for="zct-duplicateContact">Duplicate to merge &amp; disable *</label><select id="zct-duplicateContact" required>' + opts + '</select></div></div><div class="merge-preview" id="zct-mergePreview" hidden></div><div class="merge-warning">' + ico('warning') + '<span>The duplicate will be disabled and hidden from active contact lists. Review both records before continuing. This action cannot be undone.</span></div><div class="merge-footer"><button class="btn primary" id="zct-mergeSubmit" type="submit" disabled>Merge Contacts</button></div></form></section><section class="card merge-history"><h2>Recent merges</h2>' + historyTable(model.history.slice(0, 5)) + '<div class="history-foot"><button class="plain" id="zct-allMerges">View all merges →</button></div></section></div>';
      if (!model.canWrite) $('mergeForm').querySelectorAll('select').forEach(function (s) { s.disabled = true; });
    }
    function mergeSelection() { return [model.contacts.find(function (c) { return c.id === $('keepContact').value; }), model.contacts.find(function (c) { return c.id === $('duplicateContact').value; })]; }
    function syncMerge() {
      var a = $('keepContact'), b = $('duplicateContact'), pair = mergeSelection(), keep = pair[0], dup = pair[1], valid = keep && dup && keep.id !== dup.id;
      Array.from(a.options).forEach(function (o) { o.disabled = !!o.value && o.value === b.value; });
      Array.from(b.options).forEach(function (o) { o.disabled = !!o.value && o.value === a.value; });
      $('mergeSubmit').disabled = !valid || !model.canWrite; $('mergePreview').hidden = !valid;
      if (valid) $('mergePreview').innerHTML = [keep,dup].map(function (c, i) { return '<div><span class="status ' + (i ? 'disabled' : '') + '">' + (i ? 'Disable' : 'Keep') + '</span><strong>' + esc(c.name) + '</strong><span class="small-note">' + esc(c.id) + ' · ' + esc(c.types.join(' / ')) + '</span></div>'; }).join('');
    }
    function confirmMerge() {
      var pair = mergeSelection(), keep = pair[0], dup = pair[1]; if (!keep || !dup || keep.id === dup.id || !model.canWrite) return;
      var conflicts = ['email','phone','gstin','pan','cin'].filter(function (k) { return keep[k] && dup[k] && keep[k] !== dup[k]; });
      showDialog('Confirm merge', '<p style="margin-top:0">Merge <strong>' + esc(dup.name) + ' (' + esc(dup.id) + ')</strong> into <strong>' + esc(keep.name) + ' (' + esc(keep.id) + ')</strong>?</p><p class="small-note">The duplicate will be disabled. Existing primary details on the kept contact stay unchanged. ' + (conflicts.length ? 'Review different ' + esc(conflicts.join(', ').toUpperCase()) + ' values before continuing. ' : '') + 'Tax registrations and linked transaction references move to the kept contact; document numbers are unchanged.</p><div class="merge-warning">' + ico('warning') + '<span>This action cannot be undone.</span></div>', cancel() + '<button class="btn primary" id="zct-confirmMergeBtn" data-keep="' + esc(keep.id) + '" data-duplicate="' + esc(dup.id) + '">Confirm merge</button>');
    }
    function exportGroups(format) {
      var form = document.createElement('form'); form.method = 'POST'; form.action = endpoint('export').href;
      var p = params(); p.set('format', format); p.set('moquiSessionToken', root.dataset.token);
      p.forEach(function (value, key) { var input = document.createElement('input'); input.type = 'hidden'; input.name = key; input.value = value; form.appendChild(input); });
      document.body.appendChild(form); form.submit(); form.remove();
    }
    function render() { if (model.kind === 'group') renderGroup(); else if (model.kind === 'merge') renderMerge(); else renderGroups(); }
    root.addEventListener('click', function (event) {
      var b = event.target.closest('button'); if (!b || b.disabled || !root.contains(b)) return;
      if (b.hasAttribute('data-close')) { if (!pending) dialog.close(); return; }
      if (b.dataset.clear) { filters[b.dataset.clear] = ''; page = 1; load(); return; }
      if (b.dataset.remove) { removeMember(b.dataset.remove); return; }
      var id = b.id.replace('zct-', '');
      if (id === 'addGroup') addGroup(); else if (id === 'groupFilterBtn') filterDialog(); else if (id === 'groupColumnBtn') columnsDialog();
      else if (id === 'clearGroupParameters') $('groupFilterForm').querySelectorAll('select').forEach(function (s) { s.value = ''; });
      else if (id === 'groupClearAll') { filters.type = filters.status = filters.price = ''; page = 1; load(); }
      else if (id === 'groupPrev' || id === 'groupNext') { page += id === 'groupNext' ? 1 : -1; load(); }
      else if (id === 'groupSort') { filters.order = filters.order === 'desc' ? 'asc' : 'desc'; page = 1; load(); }
      else if (id === 'groupCsv' || id === 'groupExcel') exportGroups(id === 'groupCsv' ? 'csv' : 'xlsx');
      else if (id === 'addMember') addMember();
      else if (id === 'confirmRemove') save('removeMember', {customerGroupId:model.group.id,partyId:b.dataset.party}, 'Member removed');
      else if (id === 'allMerges') showDialog('Merge history', '<div class="merge-history">' + historyTable(model.history) + '</div>', cancel('Close'));
      else if (id === 'confirmMergeBtn') save('mergeContacts', {survivingPartyId:b.dataset.keep,mergedPartyId:b.dataset.duplicate}, 'Contacts merged successfully');
    }, {signal:life.signal});
    root.addEventListener('input', function (event) {
      if (event.target.id === 'zct-groupSearch') { filters.search = event.target.value; page = 1; clearTimeout(timer); timer = setTimeout(load, 250); }
    }, {signal:life.signal});
    root.addEventListener('change', function (event) {
      var id = event.target.id;
      if (id === 'zct-groupSize') { size = Number(event.target.value); page = 1; load(); }
      else if (id === 'zct-groupActive') $('groupActiveText').textContent = event.target.checked ? 'Yes' : 'No';
      else if (id === 'zct-keepContact' || id === 'zct-duplicateContact') syncMerge();
    }, {signal:life.signal});
    root.addEventListener('submit', function (event) {
      var form = event.target; if (!form.id.startsWith('zct-')) return; event.preventDefault(); if (pending) return;
      var values = Object.fromEntries(new FormData(form));
      if (form.id === 'zct-createGroupForm') save('saveGroup', values, 'Customer group created', true);
      else if (form.id === 'zct-editGroupForm') save('saveGroup', Object.assign(values, {customerGroupId:model.group.id,isActive:$('groupActive').checked ? 'Y' : 'N'}), 'Customer group updated');
      else if (form.id === 'zct-addMemberForm') save('addMember', Object.assign(values, {customerGroupId:model.group.id}), 'Member added');
      else if (form.id === 'zct-groupFilterForm') { Object.assign(filters, values); page = 1; dialog.close(); load(); }
      else if (form.id === 'zct-groupColumnsForm') save('saveColumns', {columns:JSON.stringify(new FormData(form).getAll('columns'))}, 'Columns updated');
      else if (form.id === 'zct-mergeForm') confirmMerge();
    }, {signal:life.signal});
    dialog.addEventListener('cancel', function (event) { if (pending) event.preventDefault(); }, {signal:life.signal});
    dialog.addEventListener('click', function (event) {
      if (event.target !== dialog || pending) return;
      var r = dialog.getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dialog.close();
    }, {signal:life.signal});
    var observer = new MutationObserver(function () {
      if (!root.isConnected) { root.zenithContactToolsReady = false; life.abort(); if (request) request.abort(); clearTimeout(timer); clearTimeout(toastTimer); if (dialog.open) dialog.close(); observer.disconnect(); }
    }); observer.observe(document.body, {childList:true,subtree:true});
    window.addEventListener('pageshow', function (event) { if (event.persisted) load(); }, {signal:life.signal});
    render(); load();
  };
  window.zenithContactToolsInit();
})();
