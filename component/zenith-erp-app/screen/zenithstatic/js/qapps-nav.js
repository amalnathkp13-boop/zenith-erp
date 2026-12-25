/*
 * qapps-nav.js — ZE-NAV: port the /apps categorised sidebar + light Owner-View top bar to the
 * Quasar SPA (/qapps). /qapps strips inline <style>/<script>, so this ships as a footer_script
 * (added in ZenithApp.xml) and its CSS lives in zenith-theme-v4.css (loaded on /qapps). It hides
 * the framework tree-drawer, injects a fixed categorised sidebar, and restyles the q-header light
 * with the Owner-View pill / shop switcher / global search — mirroring the /apps redesign. The
 * config it reads (#zenith-saas-cfg, #z-shopdata) is already rendered on /qapps (type="html,qvt").
 *
 * SPA note: the q-header / q-drawer / page-container layout is PERSISTENT across client-side
 * navigations (only the page content swaps), so the chrome is injected once; only the active
 * highlight is re-applied on route change (polled — robust against whichever router the shell uses).
 */
(function () {
    if (location.pathname.indexOf('/qapps/') !== 0) return;   // Quasar shell only
    if (window.__zqNav) return; window.__zqNav = 1;
    try { document.body.classList.add('zq-nav'); } catch (_e) {}   // apply the chrome CSS from first paint (no black header flash)

    function isSubmoduleHidden(path) {
        var visibility = window.ZenithSubmoduleVisibility;
        return !!(visibility && typeof visibility.isHidden === 'function' && visibility.isHidden(path));
    }

    // per-module sub-nav tabs — [moduleTitle, 'segment:label', …]; href = /qapps/zenith/<mount>/<segment>
    // (POS Terminal → /apps billing surface). Mirrors the /apps #z-subnav route map.
    var SUBNAV = {
        '/Hr': ['HR', 'Dashboard:Dashboard', 'Directory:Employees', 'Attendance:Attendance', 'Leave:Leave', 'Salary:Salary & Payslips', 'Reports:Reports', 'Settings:Settings'],
        '/Contacts': ['Contacts', 'ContactsDashboard:Dashboard', 'FindContact:All Contacts', 'Customers:Customers', 'Vendors:Suppliers', 'CustomerGroups:Customer Groups', 'MergeContacts:Merge'],
        '/sales': ['Sales', 'SalesDashboard:Dashboard', 'FindQuotation:Quotations', 'FindOrder:Orders', 'FindDeliveryChallan:Delivery Challans', 'FindInvoice:Invoices', 'FindCreditNote:Credit / Debit Notes', 'PosSalesRegister:POS Sales', 'WarrantyPolicies:Warranty', 'Commissions:Commissions', 'SalesForecast:Forecast'],
        '/Purchase': ['Purchase', 'Dashboard:Dashboard', 'DirectPurchase:Direct Purchase', 'GoodsReceipt:Goods Receipt (GRN)', 'FindPurchaseOrder:Purchase Orders', 'Reorder:Reorder', 'PurchaseInvoices:Purchase Invoices', 'PurchaseReturns:Purchase Returns', 'JobWorkChallan:Job Work Challan', 'RfqList:RFQs', 'Gstr2bRecon:GSTR-2B Recon', 'VendorEvaluation:Vendor Evaluation'],
        '/Crm': ['CRM', 'Dashboard:Dashboard', 'FollowUps:Follow-ups', 'Leads:Leads', 'Pipeline:Deals', 'Contacts:Contacts', 'Activities:Activities',
            'WhatsApp:WhatsApp', 'SourcesCampaigns:Campaigns', 'Segments:Customer lists', 'Targets:Targets', 'Reports:Reports', 'Workflows:Automations'],
        '/pos': ['POS', 'Dashboard:Dashboard', 'Terminal:Billing Terminal', 'PosTransactions:Transactions', 'DailySummary:Daily Summary', 'PosSessions:Sessions', 'PosTerminals:Terminals', 'CreditBills:Credit Bills', 'CashEntry:Cash Entry', 'Expenses:Expenses', 'Wastage:Wastage', 'Stock:Stock', 'Reports:Reports', 'BillAuditReport:Audit Report', 'ProductPricing:Product Prices', 'PriceOverrides:Price Overrides', 'DiscountSettings:Discount', 'BillingLayout:Billing Layout', 'SalesMode:Sales Mode', 'Barcodes:Barcodes', 'BarcodeLabels:Barcode Labels', 'ProductImport:Import', 'ReceiptConfig:Receipts', 'PrinterConfig:Printers', 'BillNumberRegister:Bill Register', 'OfflineMode:Offline Mode'],
        '/kot': ['KOT', 'KotDashboard:KOT Dashboard', 'KitchenDisplay:Kitchen Display', 'KotBilling:KOT Billing', 'Tables:Tables', 'KotHistory:KOT History', 'WaiterManagement:Waiters'],
        '/Inventory': ['Inventory', 'InventoryDashboard:Dashboard', 'FindProduct:Products', 'FindFacility:Warehouse', 'StockLevels:Stock Levels', 'FindReceipt:Receiving', 'StockTransfers:Stock Transfers', 'StockAdjustments:Stock Adjustments', 'GatePasses:Gate Passes', 'CreateCatalogue:Catalogues', 'ExpiryDashboard:Expiry Risk', 'StockAging:Stock Aging & ABC', 'SerialNumbers:Serial Numbers', 'DemandForecast:Demand Forecast'],
        '/manufacturing': ['Manufacturing', 'WorkOrders:Work Orders', 'BillOfMaterials:Bill of Materials', 'WorkCenters:Work Centers', 'JobWork:Job Work', 'MrpPlanning:MRP Planning', 'ProductionSchedule:Production Schedule'],
        '/Accounting': ['Accounting', 'AcctgDashboard:Dashboard', 'ChartOfAccounts:Chart of Accounts', 'ManualJournalEntry:Journal Entry', 'JournalHistory:Journal History', 'Invoices:Invoices (A/R & A/P)', 'Payments:Payments', 'TrialBalance:Trial Balance', 'ProfitAndLoss:Profit & Loss', 'CashFlowStatement:Cash Flow', 'AgingReport:AR/AP Aging', 'Budgets:Budgets', 'GstReports:GST Reports', 'Gstr3bReport:GSTR-3B', 'TdsRegister:TDS Register', 'MsmeAgingReport:MSME Aging', 'AutoBrs:Bank Feeds & BRS', 'Schedule3Statements:Schedule III', 'RecurringInvoices:Recurring Invoices', 'TallyExport:Tally Export', 'VoucherAudit:Voucher Audit', 'McaAuditLog:MCA Audit Log'],
        '/payroll': ['Payroll', 'PayrollRuns:Payroll Runs', 'SalaryStructures:Salary Structures', 'TaxDeclarations:Tax Declarations', 'SalaryAdvances:Salary Advances', 'CtcCalculator:CTC Calculator', 'StatutoryCompliance:Statutory Compliance', 'EpfRegister:EPF Register', 'EsiRegister:ESI Register'],
        '/expenses': ['Expenses', 'MyExpenses:My Expenses', 'AllReports:All Reports', 'Categories:Categories', 'Advances:Advances', 'PerDiemRules:Per Diem Rules'],
        '/project': ['Projects', 'Projects:Projects', 'AllTasks:All Tasks'],
        '/Stores': ['Shops', 'FindStore:All Shops'],
        '/tax': ['Tax', 'TaxDashboard:Dashboard', 'FindTaxRate:Tax Rates', 'FindTaxAuthority:Tax Authorities', 'FindTaxExemption:Tax Exemptions', 'FindTaxRegistration:Tax Registrations', 'Gstr1Returns:GST Returns'],
        '/pricing': ['Pricing', 'PricingDashboard:Dashboard', 'FindPriceList:Price Lists', 'FindPricingRule:Pricing Rules', 'PriceChangeHistory:Price History'],
        '/barcode': ['Barcode', 'BarcodeDashboard:Dashboard', 'FindBarcode:Product Barcodes', 'LabelTemplates:Label Templates', 'PrintJobs:Print Jobs']
    };
    var KOT_TOOLS = new Set(["PosTransactions", "PosSessions", "PosTerminals", "CreditBills", "Wastage", "ProductPricing", "DiscountSettings", "SalesMode", "ProductImport", "ReceiptConfig", "PrinterConfig", "BillNumberRegister", "OfflineMode"]);
    // the "Dashboards" hub shown on the Home/Dashboard landing — [label, href, matchPrefix, planModule] across
    // the ERP. A tab is shown only if its planModule is in the tenant's plan (null = always shown).
    var DASHBOARDS = [
        ['Overview', '/qapps/zenith', '/', null],
        ['Sales', '/qapps/zenith/sales/SalesDashboard', '/sales', 'sales'],
        ['POS', '/qapps/zenith/pos/Dashboard', '/pos/Dashboard', 'pos'],
        ['Owner Overview', '/qapps/zenith/pos/OwnerDashboard', '/pos/OwnerDashboard', 'pos'],
        ['Inventory', '/qapps/zenith/Inventory/InventoryDashboard', '/Inventory', 'inventory'],
        ['Accounting', '/qapps/zenith/Accounting/AcctgDashboard', '/Accounting', 'accounting'],
        ['Contacts', '/qapps/zenith/Contacts/ContactsDashboard', '/Contacts', 'contacts'],
        ['HR', '/qapps/zenith/Hr/HrDashboard', '/Hr', 'hr'],
        ['Tax', '/qapps/zenith/tax/TaxDashboard', '/tax', 'tax'],
        ['Pricing', '/qapps/zenith/pricing/PricingDashboard', '/pricing', 'pricing'],
        ['Barcode', '/qapps/zenith/barcode/BarcodeDashboard', '/barcode', 'barcode']
    ];
    // tenant's allowed plan modules (null = all-access / not a plan-gated tenant)
    function tenantMods() {
        try { var cfg = document.getElementById('zenith-saas-cfg');
            if (cfg && (cfg.getAttribute('data-nav-restricted') === 'true' || (cfg.getAttribute('data-tenant') === 'true' && cfg.getAttribute('data-all') !== 'true'))) {
                try { var modules = JSON.parse(cfg.getAttribute('data-modules') || '[]'); return Array.isArray(modules) ? modules : []; } catch (_e) { return []; }
            }
        } catch (_e) {} return null;
    }

    function roleSections() {
        var cfg = document.getElementById('zenith-saas-cfg');
        try {
            var scope = JSON.parse((cfg && cfg.getAttribute('data-role-scope')) || '{}');
            return scope.restricted ? scope.sections || [] : null;
        } catch (_) { return []; }
    }

    function hasHrWorkspace() {
        var config = document.getElementById('zenith-saas-cfg');
        return config && config.getAttribute('data-hr-workspace') === 'true';
    }

    function screenHref(path) {
        return (path === '/pos/Terminal' || path === '/kot/CreditBills' ? '/apps/zenith' : '/qapps/zenith') + path;
    }

    // module → sidebar entry. hrefs stay on /qapps (stay in the SPA); the billing Terminal is /apps-only.
    var CATS = [
        { cat: '', items: [
            { match: '/Dashboard', icon: 'dashboard', label: 'Dashboard', href: '/qapps/zenith' },
            { mod: 'contacts', match: '/Contacts', icon: 'groups', label: 'Contacts', href: '/qapps/zenith/Contacts/ContactsDashboard' }
        ], head: 'OVERVIEW' },
        { head: 'SALES & CRM', items: [
            { mod: 'sales', match: '/sales', icon: 'trending_up', label: 'Sales', href: '/qapps/zenith/sales/SalesDashboard' },
            { mod: 'purchase', match: '/Purchase', icon: 'shopping_cart', label: 'Purchase', href: '/qapps/zenith/Purchase/Dashboard' },
            { mod: 'crm', match: '/Crm', icon: 'campaign', label: 'CRM', href: '/qapps/zenith/Crm/Dashboard' },
            { mod: 'pos', match: '/pos', icon: 'point_of_sale', label: 'POS', href: '/qapps/zenith/pos/Dashboard' },
            { mod: 'pos', match: '/pos/Terminal', icon: 'receipt_long', label: 'POS Billing', href: '/apps/zenith/pos/Terminal' },
            { mod: 'kot', match: '/kot', icon: 'restaurant', label: 'KOT', href: '/qapps/zenith/kot' },
            { mod: 'pricing', match: '/pricing', icon: 'sell', label: 'Pricing', href: '/qapps/zenith/pricing/PricingDashboard' }
        ] },
        { head: 'OPERATIONS', items: [
            { mod: 'hr', match: '/Hr', icon: 'people_outline', label: 'HR', href: '/qapps/zenith/Hr/Dashboard' },
            { mod: 'inventory', match: '/Inventory', icon: 'inventory_2', label: 'Inventory', href: '/qapps/zenith/Inventory/InventoryDashboard' },
            { mod: 'manufacturing', match: '/manufacturing', icon: 'precision_manufacturing', label: 'Manufacturing', href: '/qapps/zenith/manufacturing/WorkOrders' },
            { mod: 'project', match: '/project', icon: 'folder_open', label: 'Projects', href: '/qapps/zenith/project' },
            { match: '/Stores', icon: 'storefront', label: 'Shops', href: '/qapps/zenith/Stores/FindStore' },
            { mod: 'barcode', match: '/barcode', icon: 'qr_code_scanner', label: 'Barcode', href: '/qapps/zenith/barcode/BarcodeDashboard' }
        ] },
        { head: 'FINANCE', items: [
            { mod: 'accounting', match: '/Accounting', icon: 'account_balance', label: 'Accounting', href: '/qapps/zenith/Accounting/AcctgDashboard' },
            { mod: 'tax', match: '/tax', icon: 'percent', label: 'Tax', href: '/qapps/zenith/tax/TaxDashboard' },
            { mod: 'payroll', match: '/payroll', icon: 'payments', label: 'Payroll', href: '/qapps/zenith/payroll/PayrollRuns' },
            { mod: 'expenses', match: '/expenses', icon: 'savings', label: 'Expenses', href: '/qapps/zenith/expenses/MyExpenses' }
        ] },
        { head: 'OTHER', items: [
            { match: '/__more', icon: 'more_horiz', label: 'All modules', href: '/qapps/zenith' }
        ] }
    ];

    function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
    function mi(name) { var s = el('span', 'material-icons', name); return s; }
    var allLinks = [];

    function onNavClick(e) {
        if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
        var a = e.target.closest('a[href]');
        if (!a || a.target || a.hasAttribute('download')) return;
        var url = new URL(a.href, location.href);
        if (url.origin !== location.origin || !url.pathname.startsWith('/qapps/zenith') || url.hash) return;
        // Let the framework build the nested KOT shell on entry; keep tab switches inside it in-place.
        if (a.getAttribute('data-match') === '/kot' && !/^\/qapps\/zenith\/kot(?:\/|$)/.test(location.pathname)) return;
        if (!window.moqui || !moqui.webrootVue) return;
        e.preventDefault();
        moqui.webrootVue.setUrl(url.pathname + url.search);
    }

    // ZE-NAV: "More Modules" (OTHER category) discloses the dashboard's All Modules grid instead of being a
    // dead same-page link. On the dashboard → smooth-scroll to it; elsewhere → flag + let the href navigate
    // home, then the route-change watcher scrolls once the grid renders.
    function scrollToModules() {
        var tries = 0;
        (function poll() {
            var g = document.getElementById('dashAllModules');
            if (g) { try { g.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (_e) { g.scrollIntoView(); } return; }
            if (++tries <= 24) setTimeout(poll, 300);
        })();
    }
    function gotoModules(e) {
        if (document.getElementById('dashAllModules')) { if (e) e.preventDefault(); scrollToModules(); }
        else { try { sessionStorage.setItem('zqGotoModules', '1'); } catch (_e) {} }
    }

    function buildSidebar() {
        // ZE-NAV: super-admin-only entry to the platform SaaS Admin panel — mirror the /apps sidebar so it's
        // reachable from /qapps too (SaasAdmin itself gates on the ADMIN group). Links to the /apps panel.
        try {
            var _cfg = document.getElementById('zenith-saas-cfg');
            var _other = CATS[CATS.length - 1];
            if (_cfg && _cfg.getAttribute('data-super') === 'true' && _other && _other.head === 'OTHER'
                && !_other.items.some(function (x) { return x.match === '/saas-admin'; })) {
                _other.items.push({ match: '/saas-admin', icon: 'admin_panel_settings', label: 'SaaS Admin', href: '/apps/zenith/saas-admin' });
            }
        } catch (_e) {}
        var side = el('aside'); side.id = 'zq-sidebar';
        var brand = el('div', 'zqs-brand');
        var img = el('img'); img.src = '/zenithstatic/img/ideaerp-wordmark.png?v=4'; img.alt = 'ideaERP'; img.className = 'ideaerp-wordmark'; brand.appendChild(img);
        var icon = el('img'); icon.src = '/zenithstatic/img/ideaerp-icon.svg?v=1'; icon.alt = 'ideaERP'; icon.className = 'ideaerp-icon'; brand.appendChild(icon);
        side.appendChild(brand);
        var scroll = el('div', 'zqs-scroll');
        var sections = roleSections();
        var categories = sections ? [{ head: 'YOUR MODULES', items: sections.map(function (section) {
            return { match: section.mount, label: section.name, icon: section.icon || 'apps', href: screenHref(section.screens[0].id) };
        }) }] : CATS;
        categories.forEach(function (grp) {
            if (grp.head) { var h = el('div', 'zqs-cat', grp.head); scroll.appendChild(h); }
            grp.items.forEach(function (it) {
                if (it.mod === 'hr' && !hasHrWorkspace()) return;
                var a = el('a', 'zqs-link'); a.href = it.href;
                if (it.mod) a.setAttribute('data-mod', it.mod);
                a.setAttribute('data-match', it.match);
                if (it.match === '/__more') a.addEventListener('click', gotoModules);
                a.appendChild(mi(it.icon));
                a.appendChild(el('span', 't', it.label));
                scroll.appendChild(a);
                allLinks.push(a);
            });
        });
        side.appendChild(scroll);
        var tgl = el('button', 'zqs-collapse'); tgl.id = 'zq-side-toggle'; tgl.title = 'Collapse / expand'; tgl.innerHTML = '&#10094;';
        side.appendChild(tgl);
        return side;
    }

    // longest data-match prefix of the /qapps-relative path
    function applyActive() {
        var rel = location.pathname.replace(/^\/qapps\/zenith/, '') || '/';
        var best = null, bestLen = -1;
        allLinks.forEach(function (a) {
            a.classList.remove('on');
            var m = a.getAttribute('data-match') || '';
            if (m && m !== '/__more' && rel.indexOf(m) === 0 && m.length > bestLen) { best = a; bestLen = m.length; }
        });
        if (!best) best = allLinks[0];
        if (best) best.classList.add('on');
    }

    function applyRbac(side) {
        try {
            var cfg = document.getElementById('zenith-saas-cfg');
            if (cfg && (cfg.getAttribute('data-nav-restricted') === 'true' || (cfg.getAttribute('data-tenant') === 'true' && cfg.getAttribute('data-all') !== 'true'))) {
                var mods = []; try { mods = JSON.parse(cfg.getAttribute('data-modules') || '[]'); } catch (_e) {}
                if (Array.isArray(mods)) {
                    allLinks.forEach(function (a) { var k = a.getAttribute('data-mod'); if (k && mods.indexOf(k) < 0) a.style.display = 'none'; });
                    [].slice.call(side.querySelectorAll('.zqs-cat')).forEach(function (h) {
                        var n = h.nextElementSibling, any = false;
                        while (n && !n.classList.contains('zqs-cat')) { if (n.classList && n.classList.contains('zqs-link') && n.style.display !== 'none') { any = true; break; } n = n.nextElementSibling; }
                        if (!any) h.style.display = 'none';
                    });
                }
            }
        } catch (_e) {}
    }

    // ---- top bar: Owner View pill / shop switcher / global search, injected into the q-header ----
    function buildOwnerView() {
        var cfg = document.getElementById('zenith-saas-cfg');
        var shopData = document.getElementById('z-shopdata');
        var orgName = (cfg && cfg.getAttribute('data-org-name')) || '';
        var posOnly = cfg && cfg.getAttribute('data-pos-only') === 'true';
        var canSwitch = false, shops = [], activeShop = '', shopTok = '', restricted = false, shopName = '';
        if (shopData) {
            canSwitch = shopData.getAttribute('data-multishop') === 'true' && !posOnly;
            restricted = shopData.getAttribute('data-restricted') === 'true';
            shopName = shopData.getAttribute('data-shop-name') || '';
            activeShop = shopData.getAttribute('data-active') || '';
            shopTok = shopData.getAttribute('data-token') || '';
            [].slice.call(shopData.querySelectorAll('i')).forEach(function (n) { shops.push({ id: n.getAttribute('data-id'), name: n.getAttribute('data-name') }); });
        }
        var ov = el('div'); ov.id = 'zq-ownerview';
        ov.appendChild(mi('grid_view'));   // ZE-QAPPS-TOPBAR-PARITY: match the /apps Owner-View icon (was verified_user)
        ov.appendChild(el('span', null, restricted ? 'Shop View' : 'Owner View'));
        if (canSwitch) {
            ov.classList.add('zqov-switch');
            ov.appendChild(el('span', 'zqov-sep', '·'));
            var cur = el('span', 'zqov-org'); var act = shops.filter(function (s) { return s.id === activeShop; })[0];
            cur.textContent = act ? act.name : 'All Shops'; ov.appendChild(cur);
            ov.appendChild(mi('expand_more')).classList.add('zqov-caret');
            var menu = el('div'); menu.id = 'zq-shopmenu';
            menu.appendChild(el('div', 'zqsm-head', 'View shop'));
            var submit = function (id) { var f = el('form'); f.method = 'POST'; f.action = '/apps/zenith/setActiveShop'; f.style.display = 'none';
                var add = function (n, v) { var i = el('input'); i.type = 'hidden'; i.name = n; i.value = v; f.appendChild(i); };
                add('facilityId', id || ''); add('moquiSessionToken', shopTok); add('returnUrl', location.pathname + location.search);
                document.body.appendChild(f); f.submit(); };
            var item = function (id, name, on) { var a = el('a', 'zqsm-item' + (on ? ' on' : '')); a.href = '#';
                a.appendChild(mi(on ? 'check' : (id ? 'storefront' : 'apps'))); a.appendChild(el('span', null, name));
                a.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); submit(id); }); return a; };
            if (!restricted) menu.appendChild(item('', 'All Shops (combined)', !activeShop));
            shops.forEach(function (s) { menu.appendChild(item(s.id, s.name, s.id === activeShop)); });
            if (!restricted) {
                var msep = el('div'); msep.style.cssText = 'height:1px;background:#EEE9F7;margin:5px 6px'; menu.appendChild(msep);
                var mmg = el('a', 'zqsm-item'); mmg.href = '/qapps/zenith/Stores/FindStore'; mmg.style.fontWeight = '700';
                mmg.appendChild(mi('add')); mmg.appendChild(el('span', null, 'Add / manage shops'));
                mmg.addEventListener('click', function (e) { onNavClick(e); e.stopPropagation(); });
                menu.appendChild(mmg);
            }
            ov.appendChild(menu);
            var toggle = el('button', 'zqov-trigger');
            toggle.type = 'button';
            toggle.setAttribute('aria-controls', menu.id);
            toggle.setAttribute('aria-expanded', 'false');
            while (ov.firstChild !== menu) toggle.appendChild(ov.firstChild);
            ov.prepend(toggle);
            toggle.addEventListener('click', function () {
                toggle.setAttribute('aria-expanded', String(menu.classList.toggle('show')));
            });
            ov.addEventListener('keydown', function (e) {
                if (e.key === 'Escape' && menu.classList.contains('show')) {
                    menu.classList.remove('show'); toggle.setAttribute('aria-expanded', 'false'); toggle.focus();
                }
            });
        } else if (restricted || orgName) {
            ov.appendChild(el('span', 'zqov-sep', '·'));
            ov.appendChild(el('span', 'zqov-org', restricted ? (shopName || 'No shop assigned') : orgName));
        }
        return ov;
    }

    var shopConfig, ownerConfig;
    function syncOwnerView() {
        var wrap = document.getElementById('zq-topextra');
        if (!wrap) return;
        var shops = document.getElementById('z-shopdata');
        var config = document.getElementById('zenith-saas-cfg');
        if (shops === shopConfig && config === ownerConfig && wrap.querySelector('#zq-ownerview')) return;
        shopConfig = shops;
        ownerConfig = config;
        var previous = wrap.querySelector('#zq-ownerview');
        var next = buildOwnerView();
        if (previous) previous.replaceWith(next);
        else wrap.prepend(next);
    }

    function buildTopbar(header) {
        var wrap = el('div'); wrap.id = 'zq-topextra';
        // search
        var sc = el('div'); sc.id = 'zq-search';
        var box = el('div', 'zqsr-box'); box.appendChild(mi('search'));
        var inp = el('input'); inp.type = 'text'; inp.id = 'zq-search-input'; inp.placeholder = 'Search modules…'; inp.setAttribute('autocomplete', 'off'); box.appendChild(inp);
        var kb = el('span', 'z-kbd'); var isMac = /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent || ''); kb.textContent = isMac ? '⌘K' : 'Ctrl K'; kb.setAttribute('aria-hidden', 'true'); kb.title = 'Focus search'; kb.addEventListener('click', function () { inp.focus(); }); box.appendChild(kb);
        sc.appendChild(box);
        var res = el('div'); res.id = 'zq-search-results'; sc.appendChild(res);
        wrap.appendChild(sc);
        // Index the rendered, plan-filtered navigation and its screens, rather than the raw module catalogue.
        function searchIndex() {
            var idx = [], sections = roleSections();
            document.querySelectorAll('#zq-sidebar .zqs-link').forEach(function (link) {
                if (link.hidden || link.style.display === 'none') return;
                var match = link.getAttribute('data-match'), label = (link.querySelector('.t') || link).textContent.trim();
                if (match === '/__more') return;
                idx.push({ label: label, mod: '', href: link.getAttribute('href') });
                if (sections) {
                    var section = sections.find(function (item) { return item.mount === match; });
                    if (section) section.screens.forEach(function (screen) {
                        idx.push({ label: screen.name, mod: section.name, href: screenHref(screen.id) });
                    });
                    return;
                }
                var group = SUBNAV[match];
                if (group) group.slice(1).forEach(function (screen) {
                    var split = screen.indexOf(':'), route = screen.slice(0, split);
                    idx.push({ label: screen.slice(split + 1), mod: group[0], href: screenHref(match + '/' + route) });
                });
            });
            document.querySelectorAll('#dashAllModules a[href]').forEach(function (link) { idx.push({ label: link.textContent.trim(), mod: '', href: link.getAttribute('href') }); });
            return idx.filter(function (item) { return !isSubmoduleHidden(item.href); });
        }
        var current = -1;
        function draw(q, showAll) { q = (q || '').trim().toLowerCase(); res.innerHTML = '';
            current = -1;
            if (!q && !showAll) { res.classList.remove('show'); return; }
            var seen = {};
            var out = searchIndex().filter(function (it) {
                var key = it.href + '|' + it.label;
                if (seen[key] || (it.mod + ' ' + it.label + ' ' + it.href.split('/').pop()).toLowerCase().indexOf(q) < 0) return false;
                seen[key] = true; return true;
            }).slice(0, 12);
            if (!out.length) { var em = el('div', 'zqsr-empty', 'No matches'); res.appendChild(em); res.classList.add('show'); return; }
            out.forEach(function (it) { var a = el('a'); a.href = it.href; a.appendChild(mi('arrow_forward')); a.appendChild(el('span', null, it.label)); res.appendChild(a); });
            res.classList.add('show'); }
        inp.addEventListener('input', function () { draw(inp.value); });
        inp.addEventListener('focus', function () { if (inp.value.trim()) draw(inp.value); });
        inp.addEventListener('keydown', function (e) {
            var links = res.querySelectorAll('a');
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                if (!res.classList.contains('show')) { draw(inp.value, true); links = res.querySelectorAll('a'); }
                e.preventDefault(); if (!links.length) return;
                if (current >= 0) links[current].classList.remove('sel');
                current = current < 0 ? (e.key === 'ArrowDown' ? 0 : links.length - 1) : (current + (e.key === 'ArrowDown' ? 1 : -1) + links.length) % links.length;
                links[current].classList.add('sel'); links[current].scrollIntoView({ block: 'nearest' });
            } else if (e.key === 'Enter' && res.classList.contains('show')) {
                var selected = links[current] || links[0]; if (selected) { e.preventDefault(); selected.click(); }
            } else if (e.key === 'Escape') { inp.value = ''; res.classList.remove('show'); inp.blur(); }
        });
        document.addEventListener('click', function (e) { if (!sc.contains(e.target)) res.classList.remove('show'); });
        // ⌘K / Ctrl-K focuses the quick-search from anywhere (bound once; input is looked up live)
        if (!window.__zqSearchKbd) { window.__zqSearchKbd = 1; document.addEventListener('keydown', function (e) { if ((e.metaKey || e.ctrlKey) && !e.altKey && (e.key === 'k' || e.key === 'K')) { var si = document.getElementById('zq-search-input'); if (si) { e.preventDefault(); si.focus(); try { si.select(); } catch (_e) {} } } }); }
        // insert INTO the toolbar row, right after the menu burger, so it stays a single row
        var toolbar = header.querySelector('.q-toolbar') || header;
        var burger = toolbar.querySelector('button');
        if (burger) toolbar.insertBefore(wrap, burger.nextSibling); else toolbar.insertBefore(wrap, toolbar.firstChild);
        syncOwnerView();
        buildToolButtons(toolbar);
    }

    // ---- right-side controls ----
    function zInitials(n) { n = (n || '').trim(); if (!n) return '?'; var w = n.split(/\s+/); var a = w[0].charAt(0); var b = w.length > 1 ? w[w.length - 1].charAt(0) : (w[0].charAt(1) || ''); return (a + b).toUpperCase(); }
    function syncToolButtons() {
        var cfg = document.getElementById('zenith-saas-cfg');
        var cluster = document.getElementById('zq-toolbtns');
        if (!cfg || !cluster) return;
        var uname = cfg.getAttribute('data-user-name') || '';
        var platformAdmin = cfg.getAttribute('data-super') === 'true';
        var bell = cluster.querySelector('[data-control="notifications"]');
        var av = cluster.querySelector('.zqtb-avatar');
        var bellHref = platformAdmin ? '/apps/my/User/Notifications' : '/apps/zenith/MyWorkspace?section=notifications';
        if (bell && bell.getAttribute('href') !== bellHref) bell.href = bellHref;
        if (av) {
            var accountHref = platformAdmin ? '/apps/my' : '/apps/zenith/MyWorkspace?section=account';
            var label = (uname ? uname + ' — ' : '') + 'My account';
            var initials = zInitials(uname);
            if (av.getAttribute('href') !== accountHref) av.href = accountHref;
            if (av.title !== (uname || 'My account')) av.title = uname || 'My account';
            if (av.getAttribute('aria-label') !== label) av.setAttribute('aria-label', label);
            if (av.textContent !== initials) av.textContent = initials;
        }
    }
    function buildToolButtons(toolbar) {
        try {
            if (!toolbar || document.getElementById('zq-toolbtns')) return;
            // Reuse Quasar's recents button so its existing menu and handlers stay intact.
            var historyButton;
            [].slice.call(toolbar.querySelectorAll('button.q-btn')).forEach(function (btn) {
                var ic = btn.querySelector('.q-icon, .material-icons'); var t = ic ? ic.textContent.trim() : '';
                if (t === 'history') historyButton = btn;
                if (t === 'help_outline' || t === 'edit_location' || t === 'notifications' || t === 'account_circle') btn.style.display = 'none';
                if (btn.querySelector('.q-avatar')) btn.style.display = 'none';   // framework account avatar
            });
            var cluster = el('div'); cluster.id = 'zq-toolbtns';
            function tb(icon, href, title, cls) { var a = el('a', 'zqtb' + (cls ? ' ' + cls : '')); a.href = href; a.title = title; a.setAttribute('aria-label', title); a.appendChild(mi(icon)); return a; }
            if (historyButton) {
                historyButton.classList.add('zqtb', 'zqtb-history');
                historyButton.style.display = '';
                historyButton.title = 'Recent pages';
                historyButton.setAttribute('aria-label', 'Recent pages');
                cluster.appendChild(historyButton);
            }
            var lock = tb('lock', '/apps/zenith/MyPassword', 'My Password');
            var bell = tb('notifications', '/apps/zenith/MyWorkspace?section=notifications', 'Notifications'); bell.setAttribute('data-control', 'notifications'); bell.appendChild(el('span', 'zqtb-badge zq-empty'));
            function setDark(on) {
                try {
                    var app = document.getElementById('apps-root');
                    if (app && app.__vue__ && app.__vue__.$q && app.__vue__.$q.dark) app.__vue__.$q.dark.set(on);
                } catch (_e) {}
                document.body.classList.toggle('body--dark', on);
            }
            // Avatar remains the rightmost account control.
            var av = el('a', 'zqtb zqtb-avatar'); av.href = '/apps/zenith/MyWorkspace?section=account'; av.title = 'My account'; av.setAttribute('aria-label', 'My account'); av.textContent = '?';
            [lock, bell, av].forEach(function (b2) { cluster.appendChild(b2); });
            toolbar.appendChild(cluster);
            syncToolButtons();
            try { setDark(localStorage.getItem('zqDark') === '1'); } catch (_e) { setDark(false); }
        } catch (_e) {}
    }

    // ---- per-module sub-nav bar (below the header): current module's sections as horizontal tabs ----
    var subBar = null;
    // The header and fixed tabs share one offset, including wrapped mobile toolbars.
    function syncHeaderLayout() {
        var header = document.querySelector('.q-header');
        if (!header) return;
        document.body.style.setProperty('--zq-header-height', header.getBoundingClientRect().height + 'px');
        document.body.style.setProperty('--zq-subnav-height', (subBar ? subBar.getBoundingClientRect().height : 0) + 'px');
    }
    function updateSubnav() {
        if (!subBar) return;
        var rel = location.pathname.replace(/^\/qapps\/zenith/, '') || '/';
        var sections = roleSections();
        // Home/Dashboard landing → the "Dashboards" hub (every ERP dashboard)
        if (!sections && (rel === '/' || rel === '/Dashboard')) {
            subBar.innerHTML = '';
            subBar.setAttribute('data-mod', '__dash');
            subBar.appendChild(el('span', 'zqsub-title', 'Dashboards'));
            var mods = tenantMods();
            DASHBOARDS.forEach(function (d) {
                if (d[3] && mods && mods.indexOf(d[3]) < 0) return;   // module not in the tenant's plan → skip
                var a = el('a', 'zqsub-tab', d[0]); a.href = d[1];
                if (d[3] === 'hr' && hasHrWorkspace()) a.href = screenHref('/Hr/Dashboard');
                a.setAttribute('data-match', d[2]);
                var on = (d[2] === '/') ? (rel === '/' || rel === '/Dashboard') : (rel.indexOf(d[2]) === 0);
                if (on) a.classList.add('on');
                subBar.appendChild(a);
            });
            subBar.classList.add('show'); document.body.classList.add('zq-has-subnav'); syncHeaderLayout();
            document.dispatchEvent(new Event('zc:subnav-updated'));
            return;
        }
        var roleSection = sections && sections.find(function (item) { return rel === item.mount || rel.indexOf(item.mount + '/') === 0; });
        var key = sections ? roleSection && roleSection.mount : '/' + (rel.split('/')[1] || '');
        subBar.innerHTML = '';
        if (!key || (!roleSection && (!SUBNAV[key] || (key === '/Hr' && !hasHrWorkspace())))) { subBar.classList.remove('show'); document.body.classList.remove('zq-has-subnav'); syncHeaderLayout(); document.dispatchEvent(new Event('zc:subnav-updated')); return; }
        var mount = key.slice(1);
        subBar.setAttribute('data-mod', mount);  // ZE-CONTACTS-DS: lets CSS scope the active-tab pill to Contacts only
        // ZE-NAV-ALIAS: a detail/edit screen (menu-include=false, e.g. EditStockTransfer) shares no URL prefix with its
        // list tab, so no tab would highlight. Map it to the parent list route for active-state matching only (the group
        // still resolves via the /<module> prefix above, so this doesn't change which subnav renders).
        var relA = rel === '/kot' || rel === '/kot/' ? '/kot/KotDashboard' : rel, _NAV_ALIAS = { '/Crm/WhatsApp':'/Crm/WhatsApp/','/Crm/Pipeline':'/Crm/Pipeline/','/Crm/WaApiKeys':'/Crm/WhatsApp','/Crm/EditLead':'/Crm/Leads','/Crm/ImportLeads':'/Crm/Leads','/Crm/EditOpportunity':'/Crm/Pipeline','/Crm/ActivityDetail':'/Crm/Activities','/Crm/ContactDetail':'/Crm/Contacts','/Crm/EditSegment':'/Crm/Segments','/pos/BillNumberRegister':'/pos/PosTransactions','/kot/EditSession':'/kot/PosSessions','/kot/PosSessionsPdf':'/kot/PosSessions','/kot/EditTransaction':'/kot/PosTransactions','/kot/ReceiptPdf':'/kot/PosTransactions', '/Inventory/EditStockTransfer': '/Inventory/StockTransfers', '/Inventory/EditStockAdjustment': '/Inventory/StockAdjustments', '/Inventory/EditFacility': '/Inventory/FindFacility' };
        for (var _ak in _NAV_ALIAS) { if (rel.indexOf(_ak) === 0) { relA = _NAV_ALIAS[_ak] + rel.slice(_ak.length); break; } }
        // ZE-POS-NAV-ROLE: a POS-only cashier (posOnlyUser -> data-pos-only) sees only till-operational POS submodules;
        // hide the rest (visibility-only). Same cashier set as the /apps #z-subnav filter (ZenithApp.xml). Admin / Store
        // Manager are never posOnly, so they keep every tab.
        var posCash = null;
        var config = document.getElementById('zenith-saas-cfg');
        if (config && config.getAttribute('data-pos-only') === 'true') posCash = { Dashboard: 1, Terminal: 1, PosTransactions: 1, DailySummary: 1, PosSessions: 1, CreditBills: 1, CashEntry: 1 };
        subBar.appendChild(el('span', 'zqsub-title', roleSection ? roleSection.name : SUBNAV[key][0]));
        var active = null, alen = -1;
        function addTab(match, label) {
            if (isSubmoduleHidden(match)) return;
            var a = el('a', 'zqsub-tab', label);
            a.href = screenHref(match);
            if (match === '/Hr/Leave') {
                var count = el('span', 'hr-leave-count');
                count.hidden = true;
                a.appendChild(count);
            }
            a.setAttribute('data-match', match);
            if ((relA === match || relA.indexOf(match + '/') === 0) && match.length > alen) { active = a; alen = match.length; }
            subBar.appendChild(a);
        }
        if (roleSection) roleSection.screens.forEach(function (screen) { addTab(screen.id, screen.name); });
        else {
            var tabs = SUBNAV[key].slice(1);
            if (key === '/kot') tabs = tabs.concat(SUBNAV['/pos'].slice(1).filter(function (pair) {
                return KOT_TOOLS.has(pair.slice(0, pair.indexOf(':')));
            }));
            tabs.forEach(function (pair) {
                var ci = pair.indexOf(':'), seg = pair.slice(0, ci);
                if (key === '/pos' && seg === 'BillNumberRegister') return;
                if (key === '/pos' && posCash && !posCash[seg]) return;
                addTab(key + '/' + seg, pair.slice(ci + 1));
            });
        }
        if (active) active.classList.add('on');
        subBar.classList.add('show'); document.body.classList.add('zq-has-subnav'); syncHeaderLayout();
        if (active) { try { var r = active.getBoundingClientRect(), br = subBar.getBoundingClientRect(); subBar.scrollLeft += (r.left - br.left) - (subBar.clientWidth / 2) + (r.width / 2); } catch (_e) {} }
        document.dispatchEvent(new Event('zc:subnav-updated'));
    }

    function init() {
        if (document.getElementById('zq-sidebar')) return true;
        if (!document.getElementById('zenith-saas-cfg')) return false;
        var header = document.querySelector('.q-header');
        var layout = document.querySelector('.q-layout');
        if (!header || !layout) return false;
        var body = document.body;
        body.classList.add('zq-nav');
        var side = buildSidebar();
        applyRbac(side);
        body.appendChild(side);
        applyActive();
        buildTopbar(header);
        subBar = el('div'); subBar.id = 'zq-subnav';
        body.appendChild(subBar);
        updateSubnav();
        if (window.ResizeObserver) {
            var headerResize = new ResizeObserver(syncHeaderLayout);
            headerResize.observe(header);
            headerResize.observe(subBar);
        } else window.addEventListener('resize', syncHeaderLayout);
        // collapse (persisted)
        try { if (localStorage.getItem('zqSideCollapsed') === '1') body.classList.add('zq-side-collapsed'); } catch (_e) {}
        var tgl = document.getElementById('zq-side-toggle');
        if (tgl) tgl.addEventListener('click', function () { body.classList.toggle('zq-side-collapsed'); try { localStorage.setItem('zqSideCollapsed', body.classList.contains('zq-side-collapsed') ? '1' : '0'); } catch (_e) {} });
        // Close the replaced framework drawer, including a previously saved open state.
        if (window.moqui && moqui.webrootVue) moqui.webrootVue.leftOpen = false;
        var fwBurger = header.querySelector('.q-toolbar button');
        if (fwBurger) {
            var backdrop = el('div'); backdrop.id = 'zq-side-backdrop';
            body.appendChild(backdrop);
            fwBurger.setAttribute('aria-controls', side.id);
            fwBurger.setAttribute('aria-label', 'Open menu');
            function setSideOpen(open) {
                body.classList.toggle('zq-side-open', open);
                fwBurger.setAttribute('aria-expanded', String(open));
            }
            setSideOpen(false);
            fwBurger.addEventListener('click', function (e) {
                if (window.innerWidth > 900) return;
                e.stopImmediatePropagation();
                setSideOpen(!body.classList.contains('zq-side-open'));
            }, true);
            backdrop.addEventListener('click', function () { setSideOpen(false); fwBurger.focus(); });
            side.addEventListener('click', function (e) { if (e.target.closest('.zqs-link')) setSideOpen(false); });
        }
        document.addEventListener('click', function (e) {
            var owner = document.getElementById('zq-ownerview');
            var menu = owner && owner.querySelector('#zq-shopmenu.show');
            if (menu && !owner.contains(e.target)) {
                menu.classList.remove('show');
                owner.querySelector('.zqov-trigger').setAttribute('aria-expanded', 'false');
            }
        });
        document.addEventListener('click', onNavClick);
        // re-apply active highlight on SPA route changes (URL is swapped without a full reload)
        var last = location.pathname;
        setInterval(function () { syncOwnerView(); syncToolButtons(); if (location.pathname !== last) { last = location.pathname; applyActive(); updateSubnav(); try { if (sessionStorage.getItem('zqGotoModules')) { sessionStorage.removeItem('zqGotoModules'); scrollToModules(); } } catch (_e) {} } }, 400);
        document.documentElement.classList.add('zq-nav-ready');
        document.documentElement.classList.remove('zq-shell-boot');
        return true;
    }

    // the Quasar shell renders asynchronously — wait for the layout AND the screen config (#z-shopdata, which
    // drives the shop switcher) so canSwitch is read correctly; fall back after ~4s if the config never loads.
    var tries = 0;
    var iv = setInterval(function () {
        tries++;
        if (!document.getElementById('z-shopdata') && tries <= 16) return;
        if (init() || tries > 60) clearInterval(iv);
    }, 250);
    window.addEventListener('zenith:nav-config', function() { if (document.getElementById('z-shopdata') && init()) clearInterval(iv); });
})();
