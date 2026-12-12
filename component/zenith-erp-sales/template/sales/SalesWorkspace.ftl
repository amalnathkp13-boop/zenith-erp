<#assign isQuote = workspaceKind == 'quote'>
<#assign documentName = isQuote?then('Quotation', 'Sales Order')>
<#assign register = workspaceRoot + isQuote?then('FindQuotation', 'FindOrder')>
<link rel="stylesheet" href="/zenithstatic/css/sales-document-workspace.css?v=12" />
<div id="sales-document-workspace" v-pre
     data-state="${workspaceState?html}" data-endpoint="${(workspaceRoot + workspaceScreen)?html}">
    <header class="zsw-top">
        <img src="/zenithstatic/img/ideaerp-wordmark.png" alt="IdeaERP" class="zsw-brand">
        <div class="zsw-top-document"><h1 data-header-reference></h1></div>
        <div class="zsw-tags"><span data-revision hidden></span><span data-status hidden></span></div>
        <span data-dirty aria-live="polite">Unsaved draft</span>
        <span class="zsw-owner" data-owner></span>
        <span class="zsw-top-date" data-date></span>
        <time class="zsw-live-clock" data-live-time aria-label="Current time"></time>
        <div class="zsw-toolbar">
            <a class="zsw-back" href="${register?html}" aria-label="Back to ${documentName} register"><span aria-hidden="true">←</span> Back</a>
            <label class="zsw-mode">Modes <select data-mode aria-label="Sales mode"><option>Retail</option><option>Wholesale</option><option>Employee</option></select> <kbd>F2</kbd></label>
            <#if isQuote><button type="button" class="zsw-gst" data-act="gst" aria-pressed="true"><span data-gst-label>GST On</span> <span class="zsw-toggle" aria-hidden="true"></span></button></#if>
            <button type="button" data-act="terms">Terms &amp; notes <kbd>F4</kbd></button>
            <details class="zsw-more">
                <summary>More</summary>
                <div class="zsw-menu">
                    <#if isQuote><button type="button" data-act="proforma-preview"><span>Proforma PDF</span><kbd>Shift F9</kbd></button></#if>
                    <button type="button" data-act="share-menu">${isQuote?then('Share quotation','Share sales order')}</button>
                    <button type="button" data-act="csv">Export items CSV</button>
                    <button type="button" data-act="activity">${isQuote?then('Quotation activity','Order activity')}</button>
                    <button type="button" data-act="add-custom">Custom item</button>
                </div>
            </details>

        </div>
        <span hidden><button type="button" data-act="revision">New version</button><button type="button" data-act="native">Document actions</button></span>
    </header>
    <div class="zsw-body">
        <form id="${isQuote?then('CreateQuoteForm', 'CreateOrderForm')}" data-form method="post">
            <input type="hidden" name="moquiSessionToken" value="${ec.web.sessionToken?html}">
            <input type="hidden" name="workspaceJson">
            <div data-alert class="zsw-alert" role="alert" hidden></div>
            <section class="zsw-dates" aria-label="Document dates">
                <#if isQuote>
                    <label>Valid from <input type="date" data-detail="validFrom"></label>
                    <label>Valid until <input type="date" data-detail="validUntil"></label>
                    <details class="zsw-presets">
                        <summary data-duration aria-label="Quotation validity shortcuts">1 day</summary>
                        <div class="zsw-menu"><button type="button" data-days="1">1 day</button><button type="button" data-days="7">7 days</button><button type="button" data-days="30">30 days</button></div>
                    </details>
                <#else>
                    <label data-order-date hidden>Order date <input type="date" data-detail="orderDate"></label>
                    <label data-facility hidden>Stock location <select name="facilityId" aria-label="Stock location"></select></label>
                </#if>
                <label class="zsw-required">Required by <input type="datetime-local" data-detail="requiredBy"></label>
            </section>
            <div class="zsw-grid">
                <section class="zsw-card zsw-items" aria-label="Document items">
                    <div class="zsw-card-head"><h2><span class="zsw-section-icon material-icons" aria-hidden="true">description</span> ${isQuote?then('Quote items','Order items')} <span class="zsw-count" data-count>0</span></h2><button type="button" data-act="clear">Clear items</button></div>
                    <div class="zsw-table-scroll table-responsive">
                        <table aria-label="${documentName} items">
                            <colgroup><col class="zsw-col-index"><col class="zsw-col-product"><col class="zsw-col-mode"><col class="zsw-col-rate"><col class="zsw-col-qty"><col class="zsw-col-discount"><col class="zsw-col-tax"><col class="zsw-col-total"><col class="zsw-col-action"></colgroup>
                            <thead><tr><th scope="col">#</th><th scope="col">Product</th><th scope="col">Mode</th><th scope="col">Rate (₹)</th><th scope="col">Qty / unit</th><th scope="col">Disc. %</th><th scope="col">GST %</th><th scope="col">Total (₹)</th><th scope="col">Action</th></tr></thead>
                            <tbody data-lines></tbody>
                        </table>
                    </div>
                    <div class="zsw-empty" data-empty>
                        <span class="zsw-icon material-icons" aria-hidden="true">description</span>
                        <strong>Add your first item</strong>
                        <p>Search or scan a barcode below.</p>
                        <button type="button" data-act="find">Find a product <kbd>/</kbd></button>
                    </div>
                    <div class="zsw-table-hint"><span>Tab next field · Enter next item · Alt + ↑ / ↓ move row</span><button type="button" data-act="help">All keys</button></div>
                </section>
                <aside class="zsw-side">
                    <section class="zsw-card zsw-customer" aria-label="Customer">
                        <div class="zsw-card-head"><h2>Customer</h2><kbd>F3</kbd></div>
                        <label>Find customer<input type="search" data-customer-search maxlength="120" autocomplete="off" placeholder="Search name or code"></label>
                        <small data-customer-search-status role="status"></small>
                        <select class="zsw-customer-select" data-customer-select aria-label="Customer"><option value="">Walk-in Customer</option></select>
                        <div class="zsw-customer-fields">
                            <label>Name <input type="text" data-detail="walkInName" autocomplete="off" maxlength="150" placeholder="Walk-in Customer"></label>
                            <label>Phone <input type="tel" data-detail="phone" autocomplete="off" maxlength="50" placeholder="Optional"></label>
                            <label class="zsw-wide">Address <input type="text" data-detail="address" autocomplete="off" maxlength="500" placeholder="Optional"></label>
                        </div>
                        <details class="zsw-customer-more">
                            <summary>More customer details</summary>
                            <div class="zsw-customer-fields">
                                <label class="zsw-wide">Email <input type="email" data-detail="email" autocomplete="off" maxlength="150" placeholder="Optional"></label>
                                <label>Customer state <select data-detail="customerState"><option value="">Select state</option><#list workspaceStates as state><option value="${state.code?html}">${state.name?html}</option></#list></select></label>
                                <label>Customer GSTIN (reference) <input type="text" data-detail="gstin" autocomplete="off" maxlength="30" placeholder="Optional"></label>
                                <p class="zsw-wide zsw-hint">Customer state sets the place of supply when no document GSTIN overrides it. Customer GSTIN here is a reference; legal GSTIN and supply details remain on the Sales document.</p>
                            </div>
                        </details>
                    </section>
                    <section class="zsw-card zsw-summary" aria-label="Bill summary">
                        <div class="zsw-card-head"><h2><span class="zsw-section-icon material-icons" aria-hidden="true">description</span> ${isQuote?then('Quote summary','Order summary')}</h2></div>
                        <dl>
                            <div><dt>Subtotal <span data-summary-count></span></dt><dd data-total="subtotal">₹0.00</dd></div>
                            <div data-discount-row hidden><dt>Discount</dt><dd data-total="discount">₹0.00</dd></div>
                            <#if isQuote>
                                <div data-local-tax><dt>CGST</dt><dd data-total="cgst">₹0.00</dd></div>
                                <div data-local-tax><dt>SGST</dt><dd data-total="sgst">₹0.00</dd></div>
                                <div data-interstate-tax hidden><dt>IGST</dt><dd data-total="igst">₹0.00</dd></div>
                            <#else>
                                <div><dt>GST <small data-estimated hidden>estimated</small></dt><dd data-total="tax">₹0.00</dd></div>
                            </#if>
                            <div class="zsw-summary-total"><dt>Total <small data-estimated hidden>estimate · saved amounts may differ</small></dt><dd data-total="grand">₹0.00</dd></div>
                        </dl>
                    </section>
                </aside>
            </div>
            <div class="zsw-search" data-product-search>
                <label class="zsw-search-field">
                    <span class="material-icons" aria-hidden="true">search</span>
                    <input autocomplete="off" type="search" role="combobox" aria-autocomplete="list" aria-haspopup="listbox" aria-controls="zsw-products" aria-expanded="false" aria-label="Search products" placeholder="Scan barcode, or type product name or code…" data-product-query>
                    <kbd aria-hidden="true">/</kbd>
                </label>
                <button type="button" data-act="product-filters" aria-label="Product filters" title="Product filters" hidden><span class="material-icons" aria-hidden="true">grid_view</span> Groups <kbd>Alt G</kbd></button>
                <div class="zsw-results" data-results hidden>
                    <div class="zsw-finder-heading"><strong>Find a product</strong><button type="button" data-act="add-custom">Custom item</button><button type="button" data-act="close-products" aria-label="Close product results">×</button></div>
                    <div class="zsw-finder-filters">
                        <div class="zsw-group-chips" data-product-groups></div>
                        <select data-finder-store aria-label="Product stock location"><option value="">All stores</option></select>
                        <select data-finder-stock aria-label="Stock filter"><option value="all">All stock</option><option value="available">Available</option><option value="low">Low stock</option><option value="zero">Out of stock</option><option value="service">Services / no stock</option></select>
                    </div>
                    <div id="zsw-products" data-product-matches role="listbox" aria-label="Matching products"></div>
                    <footer class="zsw-finder-footer"><span>↑ ↓ select · Enter add · Esc close</span><span data-product-count></span></footer>
                </div>
            </div>
            <div class="zsw-total-banner"><span>${documentName} total</span><strong data-total="grand">₹0.00</strong></div>
            <footer class="zsw-actions" aria-label="Document actions">
                <button type="submit" class="zsw-primary" data-act="save"><span aria-hidden="true">✓</span> ${isQuote?then('Save quotation','Save sales order')} <kbd>F8</kbd></button>
                <button type="button" data-act="print"><span class="material-icons" aria-hidden="true">description</span> Print ${documentName} <kbd>F9</kbd></button>
                <#if isQuote>
                    <button type="button" data-act="share">Share via WhatsApp</button>
                    <button type="button" data-act="convert">Convert to sales order <span aria-hidden="true">→</span> <kbd>F10</kbd></button>
                <#else>
                    <button type="button" data-act="convert">Create Invoice <kbd>F10</kbd></button>
                </#if>
            </footer>
        </form>
        <dialog class="zsw-dialog" data-dialog aria-labelledby="zsw-dialog-heading">
            <div class="zsw-dialog-head"><div><h2 id="zsw-dialog-heading"></h2><p data-dialog-subtitle hidden></p></div><button type="button" data-act="close" aria-label="Close dialog">×</button></div>
            <div class="zsw-dialog-body" data-dialog-body></div>
        </dialog>
    </div>
</div>
<img alt="" hidden src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=="
     onload="if(!document.getElementById('zsw-script')){var script=document.createElement('script');script.id='zsw-script';script.src='/zenithstatic/js/sales-document-workspace.js?v=17';document.head.appendChild(script)}">
