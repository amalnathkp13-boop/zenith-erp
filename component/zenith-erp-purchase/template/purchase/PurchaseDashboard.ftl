<#assign shell = ((sri.getRenderMode() == 'qvt' || sri.getRenderMode() == 'vuet') || (ec.web.request.requestURI!'')?contains('/qapps/'))?then('/qapps', '/apps')>
<#assign purchase = shell + '/zenith/Purchase/'>
<link rel="stylesheet" href="/zenithstatic/css/purchase-dashboard.css?v=12" />
<div id="zc-purchase-dashboard" v-pre data-purchase-root="${purchase}" data-zenith-root="${shell}/zenith/" data-can-write="${(modCanWrite!false)?c}">
    <header class="pd-header">
        <div><h1>Purchase Dashboard</h1><p>What you bought, what you owe and what is on the way.</p></div>
        <div class="pd-filters">
            <select data-pd-currency aria-label="Currency" hidden disabled></select>
            <nav class="z-periods" data-pd-periods aria-label="Dashboard dates">
                <button type="button" data-period="today" aria-current="true" disabled>Today</button>
                <button type="button" data-period="week" disabled>This Week</button>
                <button type="button" data-period="month" disabled>This Month</button>
                <button type="button" data-period="year" disabled>This Year</button>
                <button type="button" data-period="all" disabled>All Time</button>
                <details class="z-period-custom">
                    <summary><i class="fa fa-calendar" aria-hidden="true"></i><span>Custom</span></summary>
                    <form data-pd-dates>
                        <label>From<input type="date" name="from" required min="1900-01-01"></label>
                        <label>To<input type="date" name="to" required min="1900-01-01"></label>
                        <button type="submit">Show</button>
                    </form>
                </details>
            </nav>
        </div>
    </header>
    <p data-pd-status class="pd-notice" role="status">Loading purchase activity…</p>
    <button class="pd-btn" type="button" data-pd-action="retry" hidden>Try again</button>
    <div data-pd-content hidden>
        <div class="pd-kpis" data-pd-kpis></div>
        <div class="pd-grid">
            <section class="pd-card">
                <header><h2>Purchases &amp; payments</h2><button class="pd-link" type="button" data-pd-view="reports">View reports</button></header>
                <div class="pd-chart-top">
                    <div class="is-billed"><span>Billed</span><strong data-pd-billed></strong></div>
                    <div class="is-paid"><span>Paid</span><strong data-pd-paid></strong></div>
                </div>
                <svg class="pd-trend" data-pd-trend role="img" aria-label="Purchase and payment bar chart"></svg>
                <p class="pd-empty" data-pd-trend-empty>No purchases or payments in this time.</p>
            </section>
            <section class="pd-card">
                <header><h2>Unpaid supplier bills</h2><button class="pd-link" type="button" data-pd-view="aging">View aging report</button></header>
                <div data-pd-aging></div>
            </section>
        </div>
        <div class="pd-grid">
            <section class="pd-card pd-bills">
                <header><h2>Pending supplier bills</h2><a class="pd-link" href="${purchase}PurchaseInvoices">View all bills</a></header>
                <div class="pd-controls">
                    <input type="search" data-pd-bill-search aria-label="Search supplier bills" placeholder="Search supplier or bill" maxlength="100">
                    <select data-pd-bill-filter aria-label="Bill due status">
                        <option value="open">All unpaid</option><option value="overdue">Overdue</option>
                        <option value="soon">Due in 7 days</option><option value="later">Due later</option>
                        <option value="mismatch">Not matching the order</option>
                    </select>
                    <button class="pd-btn" type="button" data-pd-action="export-bills">Download CSV</button>
                </div>
                <div class="pd-table"><table><thead><tr><th>Bill / Supplier</th><th>Due date</th><th class="pd-num">Bill amount</th>
                    <th class="pd-num">Paid</th><th class="pd-num">Pending amount</th><th>Payment status</th><th>Match status</th><th>Action</th>
                </tr></thead><tbody data-pd-bill-rows></tbody></table></div>
                <div class="pd-card-footer"><span data-pd-bill-count aria-live="polite"></span><div>
                    <button class="pd-btn" type="button" data-pd-action="prev" aria-label="Previous bill page">‹</button><span data-pd-page></span>
                    <button class="pd-btn" type="button" data-pd-action="next" aria-label="Next bill page">›</button></div></div>
            </section>
            <section class="pd-card">
                <header><h2>Suppliers to pay</h2><button class="pd-link" type="button" data-pd-view="suppliers">View suppliers</button></header>
                <div class="pd-table"><table><thead><tr><th>Supplier</th><th class="pd-num">To pay</th><th class="pd-num">Overdue</th></tr></thead><tbody data-pd-suppliers></tbody></table></div>
            </section>
            <section class="pd-card">
                <header><h2>Purchases by category</h2></header>
                <div data-pd-categories></div>
            </section>
            <section class="pd-card">
                <header><h2>Incoming purchase orders</h2><button class="pd-link" type="button" data-pd-view="orders" data-filter="receipt">View orders</button></header>
                <div class="pd-table"><table><thead><tr><th>Purchase order / Supplier</th><th>Expected</th><th class="pd-num">Received</th><th>Status</th></tr></thead><tbody data-pd-incoming></tbody></table></div>
            </section>
            <section class="pd-card">
                <header><h2>Supplier performance</h2><button class="pd-link" type="button" data-pd-view="performance">View report</button></header>
                <div class="pd-table"><table><thead><tr><th>Supplier</th><th class="pd-num">Received orders</th><th class="pd-num">On time</th><th class="pd-num">Average days</th></tr></thead><tbody data-pd-performance></tbody></table></div>
            </section>
        </div>
        <div class="pd-grid is-side">
            <section class="pd-card">
                <header><h2>Needs attention</h2></header>
                <div class="pd-queue" data-pd-queue></div>
            </section>
            <section class="pd-card" data-pd-quick>
                <header><h2>Quick actions</h2></header>
                <nav class="pd-quick" aria-label="Quick actions">
                    <a class="pd-btn pd-primary" href="${purchase}DirectPurchase">Direct purchase</a>
                    <a class="pd-btn" href="${purchase}CreatePurchaseOrder">New purchase order</a>
                    <a class="pd-btn" href="${purchase}CreatePurchaseInvoice">New purchase invoice</a>
                </nav>
            </section>
        </div>
        <div class="pd-footer"><button class="pd-link" type="button" data-pd-view="definitions">How these numbers are counted</button><span class="pd-subtle" data-pd-as-of></span></div>
    </div>
    <dialog class="pd-dialog" data-pd-dialog aria-labelledby="pd-dialog-title">
        <div class="pd-dialog-head"><h2 id="pd-dialog-title"></h2><form method="dialog"><button class="pd-close" aria-label="Close report">×</button></form></div>
        <div class="pd-dialog-body"></div>
        <div class="pd-dialog-footer"><form method="dialog"><button class="pd-btn">Close</button></form></div>
    </dialog>
</div>
<img alt="" hidden src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==" onload="if(!document.getElementById('zc-purchase-dashboard-js')){var script=document.createElement('script');script.id='zc-purchase-dashboard-js';script.src='/zenithstatic/js/purchase-dashboard.js?v=19';document.head.appendChild(script)}" />
