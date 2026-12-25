<#assign listUrl=sri.buildUrl('../FindPurchaseOrder').url>
<#if modCanWrite && scope.organizationPartyId?has_content>
<form class="piw piw-editor" data-po-workspace data-currency="${currency?html}"
      data-catalog="${sri.buildUrl('catalog').url?html}" data-save="${sri.buildUrl('saveDraft').url?html}"
      data-order-url="${sri.buildUrl('../EditPurchaseOrder').url?html}" data-token="${ec.web.sessionToken?html}">
    <header class="piw-editor-tools">
        <a class="piw-brand" href="${listUrl?html}" aria-label="Purchase orders"><img src="/zenithstatic/img/ideaerp-wordmark.png" alt="IdeaERP"></a>
        <h1>New Purchase Order</h1><a href="${listUrl?html}" data-link="list">← Back</a>
    </header>
    <p class="piw-message error" data-po-error role="alert"></p>
    <div class="piw-dates piw-panel">
        <label>Order date<input name="orderDate" type="date" required value="${ec.l10n.format(ec.user.nowTimestamp,'yyyy-MM-dd')}"></label>
        <label>Expected delivery<input name="deliveryDate" type="date"></label>
        <label class="piw-ref-label">Reference / title<input name="orderName" maxlength="200" placeholder="Optional"></label>
        <span class="piw-org">${organizationLabel?html}</span>
    </div>
    <div class="piw-workspace">
        <section class="piw-panel piw-items">
            <header><h2><span class="piw-icon" aria-hidden="true">▤</span> Order items <span class="piw-counter" data-po-count>0</span></h2></header>
            <div class="piw-table-scroll piw-lines-scroll" tabindex="0" aria-label="Order items">
                <table class="piw-lines" style="min-width:560px">
                    <colgroup><col style="width:38px"><col style="width:34%"><col style="width:15%"><col style="width:23%"><col style="width:20%"><col style="width:65px"></colgroup>
                    <thead><tr><th>#</th><th>Product</th><th>Quantity</th><th>Purchase price <span data-po-currency></span></th><th class="piw-number">Amount</th><th>Action</th></tr></thead>
                    <tbody data-po-lines></tbody>
                </table>
            </div>
            <div class="piw-empty" data-po-empty>
                <span class="piw-empty-icon" aria-hidden="true">▤</span>
                <strong>Add your first item</strong><p>Search by product name, item code, or barcode.</p>
                <button type="button" data-po-find>Find a product <kbd>/</kbd></button>
            </div>
        </section>
        <aside class="piw-aside">
            <section class="piw-panel piw-supplier">
                <header><h2>Supplier</h2></header>
                <label><span class="piw-sr">Supplier</span>
                    <select name="vendorPartyId" required>
                        <option value="">Choose a supplier…</option>
                        <#list workspaceSuppliers as supplier>
                            <option value="${supplier.id?html}" <#if (vendorPartyId!'') == supplier.id>selected</#if>>${supplier.name?html}</option>
                        </#list>
                    </select>
                </label>
                <div class="piw-supplier-meta">
                    <label>Name<input data-po-supplier="name" readonly placeholder="Select a supplier"></label>
                    <label>Phone<input data-po-supplier="phone" readonly placeholder="Not set"></label>
                    <label class="wide">Address<input data-po-supplier="address" readonly placeholder="Not set"></label>
                </div>
            </section>
            <section class="piw-panel piw-summary">
                <header><h2><span class="piw-icon piw-green" aria-hidden="true">▤</span> PO summary</h2></header>
                <dl>
                    <div><dt>Products</dt><dd data-po-count>0</dd></div>
                    <div><dt>Quantity</dt><dd data-po-quantity>0</dd></div>
                    <div class="piw-summary-total"><dt>Estimated total</dt><dd data-po-total></dd></div>
                </dl>
                <small>Final tax and charges are recorded on the supplier invoice.</small>
            </section>
        </aside>
    </div>
    <div class="piw-entry piw-panel">
        <label class="piw-search"><span aria-hidden="true">⌕</span><input data-po-search type="search"
            placeholder="Scan barcode, or type product name or code…" autocomplete="off" aria-label="Find product"
            aria-controls="po-product-results" aria-expanded="false"></label>
        <kbd>/</kbd><button type="button" data-po-find>Browse products</button>
        <section class="piw-product-results" id="po-product-results" aria-label="Product finder" hidden>
            <header><h2 data-po-finder-title>Find a product</h2><span class="piw-spacer"></span>
                <div class="po-view-switch" role="group" aria-label="Product view">
                    <button type="button" data-po-view="list" aria-pressed="true">List</button>
                    <button type="button" data-po-view="grid" aria-pressed="false">Grid</button>
                </div>
                <button type="button" data-po-back hidden>← All results</button>
                <button type="button" data-po-custom>Custom item</button>
                <button type="button" data-po-close aria-label="Close product finder">×</button>
            </header>
            <div class="piw-product-list" data-po-results data-view="list"></div>
            <footer><span data-po-finder-keys>↑ ↓ select · Enter add · Esc close</span><span data-po-result-note role="status"></span></footer>
        </section>
    </div>
    <div class="piw-total-banner piw-panel"><strong>Estimated order total</strong><strong data-po-total></strong></div>
    <footer class="piw-bottom">
        <button class="piw-primary" type="submit" data-po-save-button>Save draft <kbd>F8</kbd></button>
        <a data-link="list" href="${listUrl?html}">Cancel</a>
    </footer>
    <div data-po-row hidden><table><tbody>
        <tr>
            <td data-po-index></td><td><strong data-po-name></strong><small data-po-code></small><input data-po-description disabled aria-label="Item description" maxlength="255" hidden></td>
            <td><input type="number" min="0.000001" max="999999999999" step="0.000001" data-po-qty disabled aria-label="Quantity" value="1" required></td>
            <td><input type="number" min="0" max="999999999999" step="0.000001" data-po-price disabled aria-label="Purchase price" required><small data-po-source></small></td>
            <td class="piw-number" data-po-amount></td>
            <td><button type="button" class="piw-icon-button piw-danger" data-po-remove title="Remove item" aria-label="Remove item">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M8 6V3h8v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/></svg>
            </button></td>
        </tr>
    </tbody></table></div>
</form>
<#else>
<div class="piw">
    <header class="piw-editor-tools"><h1>New Purchase Order</h1><a href="${listUrl?html}" data-link="list">← Back</a></header>
    <p class="piw-notice"><#if !modCanWrite>You have view-only access to Purchase.<#else>Select your buying organization before creating a purchase order.</#if></p>
</div>
</#if>
<img alt="" style="display:none" src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==" onload="if(!document.getElementById('piw-css')){var l=document.createElement('link');l.id='piw-css';l.rel='stylesheet';l.href='/zenithstatic/css/purchase-invoice-workspace.css?v=20261212-9';document.head.appendChild(l);}if(!document.getElementById('po-workspace-css')){var l=document.createElement('link');l.id='po-workspace-css';l.rel='stylesheet';l.href='/zenithstatic/css/purchase-order-workspace.css?v=${ec.resource.getLocationReference('component://zenith-erp-app/screen/zenithstatic/css/purchase-order-workspace.css').getLastModified()?c}';document.head.appendChild(l);}if(window.zenithPurchaseOrder){window.zenithPurchaseOrder();}else if(!document.getElementById('po-workspace-js')){var s=document.createElement('script');s.id='po-workspace-js';s.src='/zenithstatic/js/purchase-order-workspace.js?v=${ec.resource.getLocationReference('component://zenith-erp-app/screen/zenithstatic/js/purchase-order-workspace.js').getLastModified()?c}';document.head.appendChild(s);}">
