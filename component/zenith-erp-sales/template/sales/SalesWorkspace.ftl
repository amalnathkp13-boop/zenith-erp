<#assign isQuote = workspaceKind == 'quote'>
<#assign documentName = isQuote?then('Quotation', 'Sales Order')>
<#assign register = workspaceRoot + isQuote?then('FindQuotation', 'FindOrder')>
<link rel="stylesheet" href="/zenithstatic/css/sales-document-workspace.css?v=13" />
<div id="sales-document-workspace" v-pre
     data-state="${workspaceState?html}" data-endpoint="${(workspaceRoot + workspaceScreen)?html}">
    <header class="zsw-top">
        <img src="/zenithstatic/img/ideaerp-wordmark.png" alt="IdeaERP" class="zsw-brand">
        <div class="zsw-top-document"><h1 data-header-reference></h1></div>
        <div class="zsw-tags"><span data-revision hidden></span><span data-status hidden></span></div>
        <span data-dirty aria-live="polite">Unsaved draft</span>
        <span class="zsw-top-date" data-date></span>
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
                    <button type="button" data-act="clear">Clear items</button>
                    <button type="button" data-act="help">All keys</button>
                    <#if isQuote><label class="zsw-required">Required by <input type="datetime-local" form="CreateQuoteForm" data-detail="requiredBy"></label></#if>
                </div>
            </details>
        </div>
        <span hidden><button type="button" data-act="revision">New version</button><button type="button" data-act="native">Document actions</button></span>
    </header>
    <div class="zsw-body">
        <form id="${isQuote?then('CreateQuoteForm', 'CreateOrderForm')}" novalidate data-form method="post">
            <input type="hidden" name="moquiSessionToken" value="${ec.web.sessionToken?html}">
            <input type="hidden" name="workspaceJson">
            <div data-alert class="zsw-alert" role="alert" hidden></div>
            <#if !isQuote>
            <section class="zsw-dates" aria-label="Document dates">
                <label data-order-date hidden>Order date <input type="date" data-detail="orderDate"></label>
                <label data-facility hidden>Stock location <select name="facilityId" aria-label="Stock location"></select></label>
                <label class="zsw-required">Required by <input type="datetime-local" data-detail="requiredBy"></label>
            </section>
            </#if>
            <div class="zsw-grid">
                <section class="zsw-card zsw-items" aria-label="Document items">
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
                </section>
                <aside class="zsw-side zsw-card">
                    <section class="zsw-customer" aria-label="Customer">
                        <div class="zsw-side-head"><h2>Customer</h2><kbd>F3</kbd></div>
                        <div class="zsw-who">
                            <div class="zsw-who-card" data-customer-card hidden>
                                <span class="zsw-avatar" data-customer-initial aria-hidden="true"></span>
                                <span><strong data-customer-name></strong><small data-customer-note></small></span>
                            </div>
                            <input type="search" role="combobox" aria-label="Customer" aria-autocomplete="list" aria-haspopup="listbox" aria-controls="zsw-customers" aria-expanded="false" data-customer-search maxlength="120" autocomplete="off" placeholder="Name or phone (empty = walk-in)">
                            <button type="button" data-act="customer" aria-expanded="false" aria-controls="zsw-customer-fields" aria-label="Customer details" title="Customer details"><span class="material-icons" aria-hidden="true">edit</span></button>
                        </div>
                        <div class="zsw-customer-results" id="zsw-customers" data-customer-results role="listbox" aria-label="Matching customers" hidden></div>
                        <small data-customer-search-status role="status"></small>
                        <div class="zsw-customer-fields" id="zsw-customer-fields" data-customer-fields hidden>
                            <label class="zsw-wide">Phone <input type="tel" data-detail="phone" autocomplete="off" maxlength="50" placeholder="Optional"></label>
                            <label class="zsw-wide">Address <input type="text" data-detail="address" autocomplete="off" maxlength="500" placeholder="Optional"></label>
                            <label class="zsw-wide">Email <input type="email" data-detail="email" autocomplete="off" maxlength="150" placeholder="Optional"></label>
                            <label>Customer state <select data-detail="customerState"><option value="">Select state</option><#list workspaceStates as state><option value="${state.code?html}">${state.name?html}</option></#list></select></label>
                            <label>GSTIN (reference) <input type="text" data-detail="gstin" autocomplete="off" maxlength="30" placeholder="Optional"></label>
                            <p class="zsw-wide zsw-hint">Customer state sets the place of supply when no document GSTIN overrides it. Customer GSTIN here is a reference; legal GSTIN and supply details remain on the Sales document.</p>
                        </div>
                    </section>
                    <#if isQuote>
                    <details class="zsw-presets">
                        <summary><span><small>Valid until</small><strong data-valid-date></strong></span><span class="zsw-duration"><span data-duration>1 day</span> <span aria-hidden="true">▾</span></span></summary>
                        <div class="zsw-validity">
                            <div class="zsw-days"><button type="button" data-days="1">1 day</button><button type="button" data-days="7">7 days</button><button type="button" data-days="30">30 days</button></div>
                            <label>Valid from <input type="date" data-detail="validFrom"></label>
                            <label>Valid until <input type="date" data-detail="validUntil"></label>
                        </div>
                    </details>
                    <p class="zsw-required-note" data-required-note hidden></p>
                    </#if>
                    <section class="zsw-summary" aria-label="Bill summary">
                        <div class="zsw-side-head"><h2>Summary</h2><span data-summary-count></span></div>
                        <dl>
                            <div><dt>Subtotal</dt><dd data-total="subtotal">₹0.00</dd></div>
                            <div data-discount-row hidden><dt>Discount</dt><dd data-total="discount">₹0.00</dd></div>
                            <#if isQuote>
                                <div data-local-tax><dt>CGST</dt><dd data-total="cgst">₹0.00</dd></div>
                                <div data-local-tax><dt>SGST</dt><dd data-total="sgst">₹0.00</dd></div>
                                <div data-interstate-tax hidden><dt>IGST</dt><dd data-total="igst">₹0.00</dd></div>
                            <#else>
                                <div><dt>GST</dt><dd data-total="tax">₹0.00</dd></div>
                            </#if>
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
            <footer class="zsw-actions" aria-label="Document actions">
                <div class="zsw-grand"><span>Total</span> <strong data-total="grand">₹0.00</strong> <small data-estimated hidden>Estimate until saved</small></div>
                <small class="zsw-approval" data-approval-note hidden>Needs discount approval before printing or sharing</small>
                <button type="submit" class="zsw-primary" data-act="save">${isQuote?then('Save quotation','Save sales order')} <kbd>F8</kbd></button>
                <button type="button" data-act="print">Print <kbd>F9</kbd></button>
                <#if isQuote><button type="button" data-act="share">WhatsApp</button></#if>
                <button type="button" class="zsw-primary" data-act="convert">${isQuote?then('Make sales order','Create invoice')} <kbd>F10</kbd></button>
            </footer>
        </form>
        <dialog class="zsw-dialog" data-dialog aria-labelledby="zsw-dialog-heading">
            <div class="zsw-dialog-head"><div><h2 id="zsw-dialog-heading"></h2><p data-dialog-subtitle hidden></p></div><button type="button" data-act="close" aria-label="Close dialog">×</button></div>
            <div class="zsw-dialog-body" data-dialog-body></div>
        </dialog>
    </div>
</div>
<img alt="" hidden src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=="
     onload="if(!document.getElementById('zsw-script')){var script=document.createElement('script');script.id='zsw-script';script.src='/zenithstatic/js/sales-document-workspace.js?v=19';document.head.appendChild(script)}">
