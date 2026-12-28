/* ZE-SEARCH: adds record results (bills, customers, products) under the screen results of the top-bar
   quick search on both surfaces (#z-search on /apps, #zq-search on /qapps). The server transition
   /apps/zenith/globalSearch is org-scoped and module-gated; this file only renders what it returns. */
(function () {
    if (window.__zGlobalSearch) return; window.__zGlobalSearch = 1;
    var ICON = { 'Invoice': 'receipt_long', 'POS bill': 'point_of_sale', 'Customer': 'person', 'Product': 'inventory_2' };
    var timer = null, seq = 0;
    function isSearch(t) { return t && (t.id === 'z-search-input' || t.id === 'zq-search-input'); }
    function show(inp, term, rows) {
        var res = document.getElementById(inp.id === 'z-search-input' ? 'z-search-results' : 'zq-search-results');
        // the box was cleared, retyped or closed while the request was in flight
        if (!res || inp.value.trim() !== term || !rows.length || document.activeElement !== inp) return;
        [].slice.call(res.querySelectorAll('.zsr-empty,.zqsr-empty,.zgs-row')).forEach(function (n) { n.remove(); });
        var base = location.pathname.indexOf('/qapps') === 0 ? '/qapps/zenith' : '/apps/zenith';
        rows.forEach(function (row) {
            var a = document.createElement('a'); a.className = 'zgs-row'; a.href = base + row.path;
            var ic = document.createElement('span'); ic.className = 'material-icons'; ic.textContent = ICON[row.type] || 'search'; a.appendChild(ic);
            var lb = document.createElement('span'); lb.textContent = row.label + (row.sub && row.sub !== row.label ? ' · ' + row.sub : ''); a.appendChild(lb);
            var ty = document.createElement('span'); ty.className = 'zsr-mod'; ty.textContent = row.type;
            ty.style.cssText = 'color:#64748b;font-size:11px;margin-left:auto;padding-left:12px;white-space:nowrap';
            a.appendChild(ty); res.appendChild(a);
        });
        res.classList.add('show');
    }
    // On a phone the top bar shows only a search icon; it opens the box across the bar.
    document.addEventListener('click', function (e) {
        var find = e.target.closest && e.target.closest('.z-find');
        if (find) { document.body.classList.add('z-find-open'); var box = find.parentNode.querySelector('input'); box.focus(); box.select(); }
        else if (!(e.target.closest && e.target.closest('#z-search,#zq-search')) || e.target.closest('a')) document.body.classList.remove('z-find-open');
    });
    // /qapps changes page without a reload, so a picked result has to close its own list
    document.addEventListener('click', function (e) {
        var res = e.target.closest && e.target.closest('a') && e.target.closest('#z-search-results,#zq-search-results');
        if (res) { res.classList.remove('show'); res.parentNode.querySelector('input').value = ''; }
    });
    document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && isSearch(e.target)) document.body.classList.remove('z-find-open');
        // capture: Ctrl/Cmd+K must reveal the box before the top bar's own shortcut focuses it
        if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'k') document.body.classList.add('z-find-open');
    }, true);
    document.addEventListener('input', function (e) {
        var inp = e.target; if (!isSearch(inp)) return;
        clearTimeout(timer); var mine = ++seq, term = inp.value.trim();
        if (term.length < 2) return;
        // custom-role users are route-gated and cannot call root transitions; do not send a request that is always denied
        try { var cfg = document.getElementById('zenith-saas-cfg'); if (cfg && JSON.parse(cfg.getAttribute('data-role-scope') || '{}').restricted) return; } catch (_e) {}
        timer = setTimeout(function () {
            // POST, so a typed phone number or name never lands in a URL or an access log
            var tok = document.getElementById('z-shopdata');
            var body = new URLSearchParams({ term: term, moquiSessionToken: tok ? tok.getAttribute('data-token') || '' : '' });
            fetch('/apps/zenith/globalSearch', { method: 'POST', credentials: 'same-origin',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', Accept: 'application/json' }, body: body.toString() })
                .then(function (r) { return r.ok ? r.json() : { results: [] }; })
                .then(function (data) { if (mine === seq) show(inp, term, (data && data.results) || []); })
                .catch(function () { /* screen results still work without record results */ });
        }, 250);
    }, true); // capture: the /qapps header stops input events from bubbling up to the document
})();
