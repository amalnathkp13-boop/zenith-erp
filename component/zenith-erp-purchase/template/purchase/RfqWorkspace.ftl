<#assign purchaseRoot = '/' + (sri.getRenderMode() == 'qvt')?then('qapps', rfqShell) + '/zenith/Purchase/'>
<#assign canCreate = (modCanWrite!false) && (rfqOrgId!'')?has_content && rfqOrgId != '_NA_' && !rfqWorkspaceDenied>
<link rel="stylesheet" href="/zenithstatic/css/purchase-rfq-workspace.css?v=1" />
<div id="purchase-rfq-workspace" v-pre data-endpoint="${purchaseRoot}CreateRfq" data-zone="${ec.user.timeZone.ID?html}" data-state="${rfqWorkspaceJson?html}">
    <header class="rfq-workspace-top">
        <img src="/zenithstatic/img/ideaerp-wordmark.png" alt="IdeaERP" class="rfq-workspace-brand">
        <div class="rfq-workspace-top-document"><h1 data-rfq-title>New RFQ</h1></div>
        <span data-dirty aria-live="polite">Unsaved draft</span>
        <span class="rfq-workspace-owner">${(rfqOrganization.organizationName!rfqOrgId!'')?html}</span>
        <span class="rfq-workspace-top-date">${rfqToday?html}</span>
        <time class="rfq-workspace-live-clock" data-rfq-clock aria-label="Current time"></time>
        <div class="rfq-workspace-toolbar">
            <a class="rfq-workspace-back" href="${purchaseRoot}RfqList" aria-label="Back to RFQs">← Back</a>
            <#if canCreate>
                <button type="button" data-act="notes">Terms &amp; notes <kbd>F4</kbd></button>
                <details class="rfq-workspace-more"><summary>More</summary>
                    <div class="rfq-workspace-menu">
                        <button type="button" data-act="custom">Custom item</button>
                        <a data-rfq-responses hidden>Vendor responses</a>
                    </div>
                </details>
            </#if>
        </div>
    </header>
    <main class="rfq-workspace-body">
        <#if !canCreate>
            <p class="rfq-workspace-alert" role="alert"><#if rfqWorkspaceDenied>That RFQ isn't part of your active organization.<#elseif modCanWrite!false>Select an organization before creating an RFQ.<#else>You have view-only access to Purchase.</#if></p>
        <#else>
        <form id="CreateRfqForm" method="post" action="${purchaseRoot}CreateRfq/saveDraft">
            <input type="hidden" name="moquiSessionToken" value="${ec.web.sessionToken?html}">
            <input type="hidden" name="organizationPartyId" value="${rfqOrgId?html}">
            <p data-rfq-alert class="rfq-workspace-alert" role="alert" hidden></p>
            <section class="rfq-workspace-dates" aria-label="RFQ dates">
                <span class="zrfq-date">RFQ date <strong data-rfq-date>${rfqToday?html}</strong></span>
                <label>Closing date <input type="date" name="closingDate"></label>
                <label class="rfq-workspace-required">Required by <input type="date" name="requiredByDate"></label>
            </section>
            <div class="rfq-workspace-grid">
                <section class="rfq-workspace-card rfq-workspace-items" aria-labelledby="zrfq-items-title">
                    <div class="rfq-workspace-card-head">
                        <h2 id="zrfq-items-title"><span class="rfq-workspace-section-icon material-icons" aria-hidden="true">description</span> Requested items <span class="rfq-workspace-count" data-rfq-count>0</span></h2>
                        <button type="button" data-act="clear" disabled>Clear items</button>
                    </div>
                    <div class="rfq-workspace-table-scroll table-responsive">
                        <table>
                            <colgroup><col class="rfq-workspace-col-index"><col><col class="zrfq-col-basis"><col class="rfq-workspace-col-rate"><col class="zrfq-col-qty"><col class="rfq-workspace-col-discount"><col class="rfq-workspace-col-tax"><col class="rfq-workspace-col-total"><col class="zrfq-col-action"></colgroup>
                            <thead><tr><th scope="col">#</th><th scope="col">Product</th><th scope="col">Price basis</th><th scope="col">Est. rate</th><th scope="col">Qty / unit</th><th scope="col">Disc. %</th><th scope="col">GST %</th><th scope="col">Est. total</th><th scope="col">Action</th></tr></thead>
                            <tbody data-rfq-lines></tbody>
                        </table>
                    </div>
                    <div class="rfq-workspace-empty" data-rfq-empty>
                        <span class="rfq-workspace-icon material-icons" aria-hidden="true">description</span>
                        <strong>Add your first requested item</strong>
                        <p>Find a product or add a custom item.</p>
                        <button type="button" data-act="find">Find a product <kbd>/</kbd></button>
                    </div>
                </section>
                <aside class="rfq-workspace-side">
                    <section class="rfq-workspace-card rfq-workspace-customer" aria-labelledby="zrfq-vendors-title">
                        <div class="rfq-workspace-card-head"><h2 id="zrfq-vendors-title">Vendors</h2><kbd>F3</kbd></div>
                        <select class="rfq-workspace-customer-select" data-rfq-vendor-select aria-label="Add vendor">
                            <option value="">Select a vendor</option>
                            <#list rfqVendors![] as vendor>
                                <option value="${vendor.id?html}" data-name="${vendor.name?html}" data-phone="${vendor.phone?html}" data-address="${vendor.address?html}" data-email="${vendor.email?html}">${vendor.name?html}<#if vendor.phone?has_content> · ${vendor.phone?html}</#if></option>
                            </#list>
                        </select>
                        <div class="zrfq-vendor-list" data-rfq-vendors></div>
                        <div class="rfq-workspace-customer-fields" data-rfq-contact hidden>
                            <label>Name <input data-contact="name" readonly></label>
                            <label>Phone <input data-contact="phone" readonly placeholder="No phone on file"></label>
                            <label class="rfq-workspace-wide">Address <input data-contact="address" readonly placeholder="No address on file"></label>
                            <label class="rfq-workspace-wide">Email <input data-contact="email" readonly placeholder="No email on file"></label>
                        </div>
                    </section>
                    <section class="rfq-workspace-card rfq-workspace-summary" aria-labelledby="zrfq-summary-title">
                        <div class="rfq-workspace-card-head"><h2 id="zrfq-summary-title"><span class="rfq-workspace-section-icon material-icons" aria-hidden="true">description</span> RFQ summary</h2></div>
                        <dl>
                            <div><dt data-rfq-subtotal-label>Subtotal (0 items)</dt><dd data-rfq-money="subtotal"></dd></div>
                            <div data-rfq-discount hidden><dt>Discount</dt><dd data-rfq-money="discount"></dd></div>
                            <div data-rfq-tax><dt data-rfq-tax-label>Estimated GST</dt><dd data-rfq-money="tax"></dd></div>
                            <div data-rfq-sgst hidden><dt>SGST</dt><dd data-rfq-money="sgst"></dd></div>
                            <div class="rfq-workspace-summary-total"><dt>Estimated total</dt><dd data-rfq-money="total"></dd></div>
                        </dl>
                        <p class="zrfq-estimate-note">Internal estimate · <span data-rfq-estimate-note>Vendor pricing pending</span></p>
                    </section>
                    <section class="rfq-workspace-card rfq-workspace-customer" aria-label="RFQ information">
                        <label class="zrfq-description">Description <input name="description" maxlength="255" placeholder="What are you requesting?"></label>
                        <p class="zrfq-status"><span data-rfq-status>Draft</span> · <span data-rfq-vendor-count>0 vendors</span></p>
                    </section>
                </aside>
            </div>
            <div class="rfq-workspace-search">
                <label class="rfq-workspace-search-field">
                    <span class="material-icons" aria-hidden="true">search</span>
                    <input type="search" data-rfq-search aria-label="Search products" aria-controls="zrfq-products" placeholder="Scan barcode, or type product name or code…" autocomplete="off" maxlength="80">
                    <kbd aria-hidden="true">/</kbd>
                </label>
                <button type="button" data-act="product-filters" aria-label="Product filters"><span class="material-icons" aria-hidden="true">grid_view</span> Groups <kbd>Alt G</kbd></button>
                <section class="rfq-workspace-results" id="zrfq-products" aria-label="Product results" hidden>
                    <div class="rfq-workspace-finder-heading"><strong>Find a product</strong><button type="button" data-act="custom">Custom item</button><button type="button" data-act="close" aria-label="Close product results">×</button></div>
                    <div class="rfq-workspace-finder-filters">
                        <div class="rfq-workspace-group-chips" data-rfq-groups>
                            <button type="button" data-group="" aria-pressed="true">All products</button>
                            <#list rfqGroups as group><button type="button" data-group="${group.productCategoryId?html}" aria-pressed="false">${(group.categoryName!group.productCategoryId)?html}</button></#list>
                        </div>
                        <select data-rfq-store aria-label="Product stock location"><option value="">All stores</option><#list rfqStores as store><option value="${store.facilityId?html}">${(store.facilityName!store.facilityId)?html}</option></#list></select>
                        <select data-rfq-stock aria-label="Stock filter"><option value="">All stock</option><option value="available">Available</option><option value="low">Low stock</option><option value="zero">Out of stock</option><option value="untracked">Not tracked</option></select>
                    </div>
                    <div data-product-matches></div>
                    <footer class="rfq-workspace-finder-footer"><span>↑ ↓ select · Enter add · Esc close</span><span data-rfq-matches></span></footer>
                </section>
            </div>
            <div class="rfq-workspace-total-banner"><span>Estimated RFQ total</span><strong data-rfq-money="total" aria-live="polite"></strong></div>
            <footer class="rfq-workspace-actions" aria-label="RFQ actions">
                <button type="submit" class="rfq-workspace-primary" data-act="save"><span aria-hidden="true">✓</span> Save RFQ <kbd>F8</kbd></button>
                <button type="button" data-act="print"><span class="material-icons" aria-hidden="true">description</span> Print RFQ <kbd>F9</kbd></button>
                <button type="button" data-act="share">Share via WhatsApp</button>
                <button type="button" data-act="send">Send to vendors <span aria-hidden="true">→</span> <kbd>F10</kbd></button>
            </footer>
        </form>
        <dialog class="rfq-workspace-dialog" data-rfq-dialog aria-labelledby="zrfq-dialog-title">
            <header class="rfq-workspace-dialog-head"><div><h2 id="zrfq-dialog-title"></h2><p data-dialog-subtitle hidden></p></div><button type="button" data-act="close-dialog" aria-label="Close dialog">×</button></header>
            <div class="rfq-workspace-dialog-body" data-rfq-dialog-body></div>
        </dialog>
        </#if>
    </main>
    <table hidden><tbody>
        <tr data-rfq-row>
            <td data-rfq-number></td>
            <td>
                <button type="button" data-act="item-details" data-rfq-product></button>
                <input type="hidden" data-field="description">
                <input type="hidden" data-field="uomId">
                <input type="hidden" data-field="productTaxCode">
                <input type="hidden" data-field="requiredByDate">
                <input type="hidden" data-field="estimatePriceSource">
            </td>
            <td><span data-rfq-basis></span></td>
            <td><input type="number" data-field="estimatedUnitAmount" aria-label="Estimated unit rate" min="0" max="99999999.99" step="0.01" placeholder="—"></td>
            <td><div class="rfq-workspace-qty"><input type="number" data-field="quantity" aria-label="Quantity" value="1" min="0.000001" step="any" required><span data-rfq-unit></span></div></td>
            <td><input type="number" data-field="estimatedDiscountPercent" aria-label="Discount percent" min="0" max="100" step="0.01"></td>
            <td><input type="number" data-field="estimatedGstRate" aria-label="Estimated GST percent" min="0" max="100" step="0.01" placeholder="—"></td>
            <td data-rfq-line-total></td>
            <td><div class="zrfq-line-actions"><button type="button" data-act="item-details">Details</button><button type="button" data-act="remove" aria-label="Remove item"><span class="material-icons" aria-hidden="true">delete_outline</span></button></div></td>
        </tr>
    </tbody></table>
</div>
<img alt="" hidden src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=="
     onload="if(!document.getElementById('zrfq-script')){var script=document.createElement('script');script.id='zrfq-script';script.src='/zenithstatic/js/purchase-rfq-workspace.js?v=8';document.head.appendChild(script)}">
