/* Session-page controls reuse the native forms and list toolbar. */
(function () {
    'use strict';
    function scan() {
        document.querySelectorAll('.pos-sessions-table').forEach(function (card) {
            var toolbar = card.querySelector('.zlc-toolbar'), filters = card.querySelector('.pos-session-filters');
            if (!toolbar || !filters) return;
            if (filters.parentElement !== toolbar) toolbar.insertBefore(filters, toolbar.children[1] || null);
            if (!filters.dataset.auto) {
                filters.dataset.auto = 'true';
                filters.addEventListener('change', function () { filters.action = location.pathname; filters.requestSubmit(); });
            }
            var search = toolbar.querySelector('.zlc-search input');
            if (search) { search.setAttribute('aria-label', 'Search sessions on this page'); search.title = 'Search loaded sessions. Use the status and terminal filters to search all sessions.'; }
        });
    }
    // Shared POS helpers (HTML escape, CSV cell, BOM CSV download), also used by pos-transaction-register.js.
    function csvCell(value) {
        var text = String(value == null ? '' : value);
        if (typeof value === 'string' && /^[\s]*[=+@-]/.test(text)) text = "'" + text;
        return '"' + text.replace(/"/g, '""') + '"';
    }
    function downloadCsv(filename, csv) {
        var link = document.createElement('a');
        var url = URL.createObjectURL(new Blob(['\ufeff' + csv], {type:'text/csv;charset=utf-8'}));
        link.href = url; link.download = filename;
        document.body.appendChild(link); link.click(); link.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    }
    window.ZenithPosShared = {
        escapeHtml: function (value) {
            return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) { return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; });
        },
        csvCell: csvCell,
        downloadCsv: downloadCsv
    };
    document.addEventListener('click', function (event) {
        var breadcrumb = event.target.closest('.pos-session-breadcrumb a');
        if (breadcrumb) breadcrumb.href = location.pathname.replace(/\/EditSession$/, '/PosSessions');
        if (event.target.closest('.pos-session-print')) { event.preventDefault(); window.print(); return; }
        var button = event.target.closest('.pos-session-export');
        if (!button || button.disabled) return;
        var root = button.closest('.pos-session-transactions');
        var rows = root.querySelectorAll('.q-table .thead > .tr, .q-table .tbody > .tr, table > thead > tr, table > tbody > tr');
        var csv = Array.from(rows).filter(function (row) { return !row.classList.contains('form-list-nav-row'); }).map(function (row) {
            return Array.from(row.children).map(function (cell) { return csvCell((cell.innerText || '').replace(/\u00a0/g, ' ').trim()); }).join(',');
        }).join('\r\n');
        downloadCsv('POS-session-transactions.csv', csv);
    });
    function boot() {
        scan();
        var observer = new MutationObserver(function () { clearTimeout(boot.pending); boot.pending = setTimeout(scan, 100); });
        observer.observe(document.body, {childList:true, subtree:true});
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
