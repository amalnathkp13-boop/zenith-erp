(function () {
  'use strict';
  window.zenithContactsDirectoryInit = function () {
    var root = document.getElementById('zenithContactsDirectory');
    if (!root || root.zenithDirectoryReady) return;
    root.zenithDirectoryReady = true;
    var $ = function (id) { return root.querySelector('#zcd-' + id); };
    var model = JSON.parse(root.dataset.model), filters = model.filters, page = model.page, size = model.pageSize;
    var selected = new Set(), timer, request, toastTimer;
    var life = new AbortController();
    var paths = {
      search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>',
      filter: '<path d="M4 6h16M7 12h10m-7 6h4"/>', plus: '<path d="M12 5v14M5 12h14"/>',
      down: '<path d="m6 9 6 6 6-6"/>', left: '<path d="m15 6-6 6 6 6"/>', right: '<path d="m9 6 6 6-6 6"/>',
      download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
      user: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>',
      building: '<rect x="5" y="3" width="14" height="18" rx="1"/><path d="M9 7h1m4 0h1M9 11h1m4 0h1M9 15h1m4 0h1M10 21v-3h4v3"/>',
      mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 7 9-7"/>',
      phone: '<path d="M7 3H4a1 1 0 0 0-1 1c0 9 8 17 17 17a1 1 0 0 0 1-1v-3l-5-2-2 2c-3-1-6-4-7-7l2-2-2-5Z"/>',
      edit: '<path d="m14 5 5 5M4 20l5-1L20 8a2 2 0 0 0-5-5L4 14z"/>',
      more: '<circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/>',
      close: '<path d="m6 6 12 12M18 6 6 18"/>', sort: '<path d="m8 9 4-4 4 4m-8 6 4 4 4-4"/>'
    };
    function icon(name) { return '<svg viewBox="0 0 24 24" aria-hidden="true">' + (paths[name] || '') + '</svg>'; }
    function icons(el) { el.querySelectorAll('[data-icon]').forEach(function (e) { e.innerHTML = icon(e.dataset.icon); }); }
    // Only constant SVG markup reaches innerHTML; all contact values use textContent.
    function node(tag, cls, text) {
      var e = document.createElement(tag); if (cls) e.className = cls;
      if (text !== undefined) e.textContent = text; return e;
    }
    function button(label, cls, action) {
      var e = node('button', cls, label); e.type = 'button'; if (action) e.dataset.action = action; return e;
    }
    function endpoint(action) {
      var url = new URL(location.href); url.pathname = url.pathname.replace(/\/$/, '') + '/' + action; url.search = ''; url.hash = ''; return url;
    }
    function params() {
      var p = new URLSearchParams();
      Object.keys(filters).forEach(function (key) { p.set(key, String(filters[key])); });
      p.set('page', page); p.set('pageSize', size); return p;
    }
    function error(message) { $('error').textContent = message || ''; $('error').hidden = !message; }
    function toast(message) {
      clearTimeout(toastTimer); $('toast').textContent = message; $('toast').hidden = false;
      toastTimer = setTimeout(function () { $('toast').hidden = true; }, 4000);
    }
    function closeMenus() { $('newMenu').hidden = true; $('newContact').setAttribute('aria-expanded', 'false'); $('rowMenu').hidden = true; }
    async function load(resetSelection) {
      clearTimeout(timer); if (resetSelection) { selected.clear(); page = 1; }
      if (request) request.abort(); request = new AbortController();
      var current = request; $('rows').setAttribute('aria-busy', 'true'); error(''); closeMenus();
      try {
        var url = endpoint('directoryData'); url.search = params();
        var response = await fetch(url, {signal: current.signal, credentials: 'same-origin', headers: {Accept: 'application/json'}});
        if (!response.ok) throw new Error('Could not load contacts. Please try again.');
        var data = await response.json(); if (!Array.isArray(data.rows)) throw new Error(data.error || 'Please sign in again to load contacts.');
        model = data; filters = data.filters; page = data.page; size = data.pageSize; render();
        var locationUrl = new URL(location.href); locationUrl.search = params(); history.replaceState(null, '', locationUrl);
      } catch (e) { if (e.name !== 'AbortError') error(e.message); }
      finally { if (request === current) $('rows').removeAttribute('aria-busy'); }
    }
    async function post(action, values) {
      var p = new URLSearchParams(values); p.set('moquiSessionToken', root.dataset.token);
      var response = await fetch(endpoint(action), {method: 'POST', credentials: 'same-origin', body: p, headers: {Accept: 'application/json'}});
      if (!response.ok) throw new Error('The change could not be saved. Please try again.');
      var result = await response.json(); if (!result.success) throw new Error(result.error || 'The change could not be saved.'); return result;
    }
    function editUrl(id) {
      var url = new URL(location.href); url.pathname = url.pathname.replace(/\/[^/]+\/?$/, '/EditContact');
      url.search = new URLSearchParams({partyId: id}); url.hash = ''; return url.href;
    }
    function syncSelection() {
      model.rows.forEach(function (r) {
        var check = Array.from($('rows').querySelectorAll('input')).find(function (e) { return e.value === r.id; });
        if (check) { check.checked = selected.has(r.id); check.closest('tr').classList.toggle('selected', check.checked); }
      });
      var visible = model.rows.filter(function (r) { return selected.has(r.id); }).length;
      $('selectAll').checked = !!visible && visible === model.rows.length;
      $('selectAll').indeterminate = visible > 0 && visible < model.rows.length;
      $('selectAll').disabled = !model.rows.length;
      $('selectedCount').textContent = selected.size + ' selected'; $('bulk').hidden = !selected.size;
    }
    var filterLabels = {order:'Order by',entity:'Type',type:'Contact type',status:'Status',quickSearch:'Search',org:'Organization name',first:'First name',last:'Last name',gstin:'GSTIN',pan:'PAN',cin:'CIN',email:'Email',phone:'Phone'};
    function renderChips() {
      var chips = $('activeFilters'); chips.replaceChildren();
      Object.keys(filterLabels).forEach(function (key) {
        if (!filters[key]) return;
        var chip = node('span', 'chip', filterLabels[key] + ': ' + filters[key]);
        var remove = button('×', '', 'removeFilter'); remove.dataset.key = key; remove.setAttribute('aria-label', 'Remove ' + filterLabels[key] + ' filter'); chip.append(remove); chips.append(chip);
      });
      var count = chips.children.length; chips.hidden = !count; $('filterCount').hidden = !count; $('filterCount').textContent = count;
      $('filterButton').classList.toggle('on', !!count);
    }
    function render() {
      var specific = model.kind !== 'all';
      $('pageTitle').textContent = model.title; $('totalText').textContent = model.total + ' ' + model.plural;
      $('newLabel').textContent = 'New ' + model.noun[0].toUpperCase() + model.noun.slice(1);
      $('newContact').parentElement.hidden = !model.canWrite; $('disableSelected').hidden = !model.canWrite;
      $('exportExcel').hidden = model.kind !== 'suppliers'; $('nameHeader').textContent = model.noun;
      $('typeHeader').textContent = specific ? model.noun[0].toUpperCase() + model.noun.slice(1) + ' type' : 'Contact type';
      $('gstinHeader').textContent = model.kind === 'suppliers' ? 'GSTIN (for ITC)' : 'GSTIN'; $('panHeader').hidden = !specific;
      $('rows').closest('table').classList.toggle('specific', specific);
      $('tableCols').replaceChildren();
      (specific ? ['44px','27%','25%','12%','16%','10%','10%','78px'] : ['44px','28%','26%','13%','17%','10%','78px']).forEach(function (w) { var c = node('col'); c.style.width = w; $('tableCols').append(c); });
      $('rows').replaceChildren();
      model.rows.forEach(function (r) {
        var tr = node('tr'), cell = function () { var td = node('td'); tr.append(td); return td; };
        var check = node('input'); check.type = 'checkbox'; check.value = r.id; check.dataset.action = 'select'; check.setAttribute('aria-label', 'Select ' + r.name); cell().append(check);
        var profile = node('a', 'profile'); profile.href = editUrl(r.id); profile.title = 'Open ' + r.name;
        var color = Array.from(r.name).reduce(function (n, c) { return n + c.charCodeAt(0); }, 0) % 5;
        profile.append(node('span', 'initial ' + ['blue','amber','red','green','violet'][color], Array.from(r.name)[0] || '?'));
        var text = node('div', 'profile-text'); text.append(node('div', 'name', r.name), node('div', 'meta', r.entity + ' · ID: ' + r.id)); profile.append(text); cell().append(profile);
        var contact = cell(); ['email','phone'].forEach(function (key) { if (!r[key]) return; var line = node('div', 'contactline'); line.innerHTML = icon(key === 'email' ? 'mail' : 'phone'); var value = node('span', '', r[key]); value.title = r[key]; line.append(value); contact.append(line); });
        if (!contact.children.length) contact.append(node('span', 'muted', '—'));
        var types = cell();
        (specific ? [r.entity === 'Organization' ? 'Business' : 'Individual'] : r.types).forEach(function (type) { types.append(node('span', 'pill ' + type.toLowerCase(), type)); });
        var gstin = cell(); gstin.textContent = r.gstin || '—'; gstin.title = r.gstin; if (!r.gstin) gstin.className = 'muted';
        if (specific) { var pan = cell(); pan.textContent = r.pan || '—'; pan.title = r.pan; if (!r.pan) pan.className = 'muted'; }
        cell().append(node('span', 'status' + (r.status === 'Disabled' ? ' disabled' : ''), r.status));
        var actions = node('div', 'actions'), edit = node('a', 'iconbtn'); edit.href = editUrl(r.id); edit.title = 'Edit ' + r.name; edit.setAttribute('aria-label', edit.title); edit.innerHTML = icon('edit');
        var more = button('', 'iconbtn', 'more'); more.dataset.id = r.id; more.title = 'More actions for ' + r.name; more.setAttribute('aria-label', more.title); more.setAttribute('aria-haspopup', 'menu'); more.innerHTML = icon('more');
        actions.append(edit, more); cell().append(actions); $('rows').append(tr);
      });
      $('empty').hidden = !!model.rows.length; $('empty').querySelector('strong').textContent = 'No ' + model.plural + ' found';
      $('range').textContent = 'Showing ' + (model.total ? (page - 1) * size + 1 : 0) + '–' + Math.min(page * size, model.total) + ' of ' + model.total + ' ' + model.plural;
      $('pageSize').value = size; $('prev').disabled = page <= 1; $('next').disabled = page >= model.pages;
      $('pageNumbers').replaceChildren();
      for (var n = Math.max(1, page - 2); n <= Math.min(model.pages, page + 2); n++) { var b = button(String(n), n === page ? 'current' : '', 'page'); b.dataset.page = n; b.setAttribute('aria-label', 'Page ' + n); if (n === page) b.setAttribute('aria-current', 'page'); $('pageNumbers').append(b); }
      $('search').placeholder = 'Search by name, phone, email, GSTIN or ' + model.noun + ' ID';
      $('search').value = filters.quickSearch || ''; $('clearSearch').hidden = !filters.quickSearch; $('showDisabled').checked = filters.showDisabled;
      syncSelection(); renderChips();
    }
    function filterFormValues(values) {
      Object.keys(values).forEach(function (key) {
        var map = {order:'orderFilter',entity:'entityFilter',type:'typeFilter',status:'statusFilter',quickSearch:'generalFilter'};
        var el = $(map[key] || (['org','first','last','gstin','pan','cin','email','phone'].includes(key) ? key + 'Filter' : key));
        if (el) { if (el.type === 'checkbox') el.checked = !!values[key]; else el.value = values[key]; }
      });
    }
    function defaults() { var f = {}; Object.keys(filters).forEach(function (k) { f[k] = k.endsWith('Case') ? true : (k.endsWith('Not') || k === 'showDisabled') ? false : k.endsWith('Match') ? 'Contains' : ''; }); return f; }
    function reset() { filters = defaults(); load(true); }
    function showFilter() {
      closeMenus(); filterFormValues(filters); $('filterTitle').textContent = 'Filter ' + model.plural;
      $('entityLabel').textContent = model.kind === 'all' ? 'Type' : model.noun[0].toUpperCase() + model.noun.slice(1) + ' type';
      $('entityFilter').options[1].textContent = model.kind === 'all' ? 'Person' : 'Individual'; $('entityFilter').options[2].textContent = model.kind === 'all' ? 'Organization' : 'Business';
      $('entityFilter').options[1].value = 'Person'; $('entityFilter').options[2].value = 'Organization';
      $('roleFilterField').hidden = model.kind !== 'all'; $('filterButton').setAttribute('aria-expanded', 'true'); $('filterPanel').showModal();
    }
    function exportRows(format, onlySelected) {
      var form = node('form'); form.method = 'post'; form.action = endpoint('export'); form.hidden = true;
      var p = params(); p.set('format', format); p.set('moquiSessionToken', root.dataset.token);
      if (onlySelected) p.set('selectedIds', JSON.stringify(Array.from(selected)));
      p.forEach(function (v,k) { var input = node('input'); input.name = k; input.value = v; form.append(input); }); root.append(form); form.submit(); form.remove();
    }
    async function status(ids, disabled) {
      if (!ids.length || !confirm((disabled === 'Y' ? 'Disable ' : 'Enable ') + ids.length + ' selected contact(s)?')) return;
      try { await post('directoryStatus', {partyIds: JSON.stringify(ids), disabled: disabled}); selected.clear(); await load(false); toast('Contact status updated.'); } catch (e) { error(e.message); }
    }
    function showMore(el) {
      var row = model.rows.find(function (r) { return r.id === el.dataset.id; }); if (!row) return;
      var menu = $('rowMenu'); closeMenus(); menu.replaceChildren(); menu.setAttribute('role', 'menu');
      var details = node('a', 'menuitem', 'View details'); details.href = editUrl(row.id); details.setAttribute('role', 'menuitem'); menu.append(details);
      if (model.canWrite) { var toggle = button(row.status === 'Disabled' ? 'Enable' : 'Disable', 'menuitem', 'status'); toggle.dataset.id = row.id; toggle.dataset.disabled = row.status === 'Disabled' ? 'N' : 'Y'; menu.append(toggle); }
      menu.hidden = false; var rect = el.getBoundingClientRect(); menu.style.left = Math.max(8, Math.min(rect.right - 190, innerWidth - 206)) + 'px'; menu.style.top = Math.max(8, Math.min(rect.bottom + 5, innerHeight - menu.offsetHeight - 8)) + 'px'; details.focus();
    }
    function create(profile) {
      closeMenus(); $('createForm').reset(); $('profileType').value = profile;
      var person = profile === 'Person';
      $('personFields').hidden = !person; $('personFields').disabled = !person;
      $('companyFields').hidden = person; $('companyFields').disabled = person;
      $('contactType').value = model.kind === 'suppliers' ? 'Supplier' : 'Customer';
      $('contactState').disabled = false;
      var gstPanel = $('createForm').querySelector('[data-gstin-panel]'); if (gstPanel) gstPanel.hidden = person;
      $('createTitle').textContent = person ? 'Add Person' : 'Add Company';
      $('saveCreate').textContent = person ? 'Create Person' : 'Create Company';
      $('createError').hidden = true; $('createPanel').showModal();
      $(person ? 'firstName' : 'organizationName').focus();
    }
    root.addEventListener('click', function (event) {
      var el = event.target.closest('button,[data-create]'); if (!el) return;
      var id = el.id.replace('zcd-', '');
      if (el.dataset.create) create(el.dataset.create);
      else if (el.dataset.action === 'more') showMore(el);
      else if (el.dataset.action === 'status') { closeMenus(); status([el.dataset.id], el.dataset.disabled); }
      else if (el.dataset.action === 'page') { page = Number(el.dataset.page); load(false); }
      else if (el.dataset.action === 'removeFilter') { filters[el.dataset.key] = ''; load(true); }
      else if (id === 'newContact') { var open = $('newMenu').hidden; closeMenus(); $('newMenu').hidden = !open; el.setAttribute('aria-expanded', String(open)); }
      else if (id === 'filterButton') showFilter();
      else if (id === 'closeFilter') $('filterPanel').close();
      else if (id === 'resetFilter') filterFormValues(defaults());
      else if (id === 'clearSearch') { filters.quickSearch = ''; load(true); }
      else if (id === 'clearAll') reset();
      else if (id === 'prev' || id === 'next') { page += id === 'next' ? 1 : -1; load(false); }
      else if (id === 'sortName') { filters.order = filters.order === 'nameAsc' ? 'nameDesc' : 'nameAsc'; page = 1; load(false); }
      else if (id === 'clearSelection') { selected.clear(); syncSelection(); }
      else if (id === 'disableSelected') status(Array.from(selected), 'Y');
      else if (id === 'exportSelected') exportRows('csv', true);
      else if (id === 'export' || id === 'exportExcel') exportRows(id === 'export' ? 'csv' : 'xlsx', false);
      else if (id === 'closeCreate' || id === 'cancelCreate') $('createPanel').close();
    }, {signal: life.signal});
    root.addEventListener('change', function (event) {
      var e = event.target;
      if (e.id === 'zcd-pageSize') { size = Number(e.value); page = 1; load(false); }
      else if (e.id === 'zcd-showDisabled') { filters.showDisabled = e.checked; if ((e.checked && filters.status === 'Active') || (!e.checked && ['Disabled','All'].includes(filters.status))) filters.status = ''; load(true); }
      else if (e.id === 'zcd-selectAll') { model.rows.forEach(function (r) { if (e.checked) selected.add(r.id); else selected.delete(r.id); }); syncSelection(); }
      else if (e.dataset.action === 'select') { if (e.checked) selected.add(e.value); else selected.delete(e.value); syncSelection(); }
    }, {signal: life.signal});
    $('search').addEventListener('input', function () { clearTimeout(timer); filters.quickSearch = $('search').value; $('clearSearch').hidden = !filters.quickSearch; timer = setTimeout(function () { load(true); }, 300); }, {signal: life.signal});
    $('filterForm').addEventListener('submit', function (event) {
      event.preventDefault();
      ['order','entity','type','status','quickSearch'].forEach(function (key) { filters[key] = $({order:'orderFilter',entity:'entityFilter',type:'typeFilter',status:'statusFilter',quickSearch:'generalFilter'}[key]).value; });
      ['org','first','last','gstin','pan','cin','email','phone'].forEach(function (key) { filters[key] = $(key + 'Filter').value.trim(); });
      ['org','first','last'].forEach(function (key) { filters[key+'Match'] = $(key+'Match').value; filters[key+'Not'] = $(key+'Not').checked; filters[key+'Case'] = $(key+'Case').checked; });
      if (['Disabled','All'].includes(filters.status)) filters.showDisabled = true;
      if (filters.status === 'Active') filters.showDisabled = false;
      $('filterPanel').close(); load(true);
    }, {signal: life.signal});
    $('contactGstin').addEventListener('input', function () {
      // A GSTIN supplies its own state; never post a competing manual state.
      $('contactState').disabled = !!$('contactGstin').value.trim();
    }, {signal: life.signal});
    $('createForm').addEventListener('submit', async function (event) {
      event.preventDefault(); if ($('saveCreate').disabled) return;
      $('saveCreate').disabled = true; $('createError').hidden = true;
      try { await post('directoryCreate', Object.fromEntries(new FormData($('createForm')))); $('createPanel').close(); await load(true); toast('Contact created.'); }
      catch (e) { $('createError').textContent = e.message; $('createError').hidden = false; }
      finally { $('saveCreate').disabled = false; }
    }, {signal: life.signal});
    ['filterPanel','createPanel'].forEach(function (id) {
      $(id).addEventListener('click', function (event) { if (event.target === $(id)) { var r = $(id).getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) $(id).close(); } }, {signal: life.signal});
    });
    $('filterPanel').addEventListener('close', function () { $('filterButton').setAttribute('aria-expanded', 'false'); }, {signal: life.signal});
    document.addEventListener('click', function (e) { if (!e.target.closest('#zcd-newContact,#zcd-newMenu,#zcd-rowMenu,[data-action=more]')) closeMenus(); }, {signal: life.signal});
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeMenus(); }, {signal: life.signal});
    var observer = new MutationObserver(function () {
      if (!root.isConnected) { root.zenithDirectoryReady = false; life.abort(); if (request) request.abort(); clearTimeout(timer); clearTimeout(toastTimer); observer.disconnect(); }
    }); observer.observe(document.body, {childList:true, subtree:true});
    window.addEventListener('pageshow', function (e) { if (e.persisted) load(false); }, {signal: life.signal});
    var entry = new URL(location.href).searchParams;
    var requestedProfile = entry.get('_openDialog') === 'NewOrgDialog' ? 'Organization' :
      (entry.get('_openDialog') === 'NewPersonDialog' || entry.get('newContact') === '1' ? 'Person' : null);
    icons(root); render();
    load(false).then(function () { if (requestedProfile && root.isConnected && model.canWrite) create(requestedProfile); });
  };
  window.zenithContactsDirectoryInit();
})();
