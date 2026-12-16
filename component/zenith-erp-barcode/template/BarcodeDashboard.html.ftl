<#assign dashboardCss="component://zenith-erp-app/screen/zenithstatic/css/barcode-dashboard.css">
<link rel="stylesheet" href="/zenithstatic/css/barcode-dashboard.css?v=${ec.resource.getLocationReference(dashboardCss).getLastModified()?c}"/>
<div id="zbc-dashboard" class="zbc-page">
    <header class="bm-title">
        <h1>Barcode Management</h1>
        <p>Manage barcodes, templates, and print jobs from one compact dashboard.</p>
    </header>

    <section class="bm-metrics" aria-label="Barcode summary">
        <div class="bm-panel bm-metric">
            <span class="bm-icon bm-blue material-icons" aria-hidden="true">view_week</span>
            <div><h2>Active Barcodes</h2><strong>${totalBarcodesF}</strong><p>Total in system</p></div>
        </div>
        <div class="bm-panel bm-metric">
            <span class="bm-icon bm-green material-icons" aria-hidden="true">description</span>
            <div><h2>Label Templates</h2><strong>${totalTemplatesF}</strong><p>Available templates</p></div>
        </div>
        <div class="bm-panel bm-metric">
            <span class="bm-icon bm-orange material-icons" aria-hidden="true">print</span>
            <div><h2>Pending Print Jobs</h2><strong>${pendingJobsF}</strong><p>Jobs in queue</p></div>
        </div>
    </section>

    <section class="bm-panel bm-lookup" aria-labelledby="bm-lookup-heading">
        <h2 id="bm-lookup-heading"><span class="material-icons" aria-hidden="true">search</span><label for="bm-lookup">Quick Barcode Lookup</label></h2>
        <form method="get" action="${appBase}/zenith/barcode/BarcodeDashboard">
            <div class="bm-input-wrap">
                <span class="material-icons" aria-hidden="true">view_week</span>
                <input id="bm-lookup" name="barcodeValue" type="text" placeholder="Scan or enter barcode" value="${(barcodeValue!'')?html}" autocomplete="off">
            </div>
            <button type="submit" class="bm-button">Lookup</button>
        </form>
        <#if (barcodeValue!'')?has_content>
            <#if (lookupResult.found)!false>
                <div class="bm-result bm-found" role="status">
                    <strong>${(lookupResult.productName!'')?html} (${(lookupResult.productId!'')?html})</strong>
                    <p>Price: <#if (lookupResult.listPrice)??>&#8377; ${lookupResult.listPrice}<#else>N/A</#if></p>
                </div>
            <#else>
                <div class="bm-result bm-missing" role="status">No product found for barcode: ${(barcodeValue!'')?html}</div>
            </#if>
        </#if>
    </section>

    <section class="bm-panel bm-actions" aria-labelledby="bm-actions-heading">
        <div class="bm-section-heading"><h2 id="bm-actions-heading">Quick actions</h2><p>One click to common tasks</p></div>
        <div class="bm-action-grid">
            <a class="bm-action" href="${appBase}/zenith/barcode/FindBarcode">
                <span class="bm-icon bm-blue material-icons" aria-hidden="true">view_week</span>
                <span><strong>Product Barcodes</strong><small>View &amp; manage</small></span>
            </a>
            <a class="bm-action" href="${appBase}/zenith/barcode/LabelTemplates">
                <span class="bm-icon bm-green material-icons" aria-hidden="true">description</span>
                <span><strong>Label Templates</strong><small>Create &amp; edit</small></span>
            </a>
            <a class="bm-action" href="${appBase}/zenith/barcode/PrintJobs">
                <span class="bm-icon bm-orange material-icons" aria-hidden="true">print</span>
                <span><strong>Print Jobs</strong><small>History &amp; queue</small></span>
            </a>
            <a class="bm-action" href="${appBase}/zenith/barcode/FindBarcode">
                <span class="bm-icon bm-purple material-icons" aria-hidden="true">file_download</span>
                <span><strong>Barcode Exports</strong><small>Open list to export</small></span>
            </a>
        </div>
    </section>

    <section class="bm-panel bm-recent" aria-labelledby="bm-recent-heading">
        <div class="bm-section-heading"><h2 id="bm-recent-heading">Recent barcodes</h2><p>Latest active barcodes</p></div>
        <#if recentBarcodes?has_content>
            <div class="bm-table-scroll" role="region" aria-label="Recent barcodes table" tabindex="0">
                <table>
                    <thead><tr><th scope="col">Product</th><th scope="col">Barcode</th><th scope="col">Type</th><th scope="col">Status</th><th scope="col"><span class="bm-sr-only">Actions</span></th></tr></thead>
                    <tbody>
                        <#list recentBarcodes as barcode>
                            <tr>
                                <td><strong>${(barcode.productName!barcode.productId)?html}</strong></td>
                                <td class="bm-code">${(barcode.barcodeValue!'')?html}</td>
                                <td>${(barcodeTypeLabels[barcode.barcodeTypeEnumId!'']!barcode.barcodeTypeEnumId!'')?html}</td>
                                <td><span class="bm-status">Active</span></td>
                                <td><a href="${appBase}/zenith/barcode/FindBarcode?barcodeValue=${(barcode.barcodeValue!'')?url('UTF-8')}&amp;barcodeValue_op=equals" aria-label="View barcode ${(barcode.barcodeValue!'')?html}">View</a></td>
                            </tr>
                        </#list>
                    </tbody>
                </table>
            </div>
        <#else>
            <p class="bm-empty">No active barcodes yet. <a href="${appBase}/zenith/barcode/FindBarcode">Open Product Barcodes</a> to get started.</p>
        </#if>
    </section>

    <details class="bm-quick-menu">
        <summary aria-label="Barcode quick actions"><span class="material-icons" aria-hidden="true">add</span></summary>
        <nav aria-label="Barcode quick actions">
            <a href="${appBase}/zenith/barcode/FindBarcode">Product Barcodes</a>
            <a href="${appBase}/zenith/barcode/LabelTemplates">Label Templates</a>
            <a href="${appBase}/zenith/barcode/PrintJobs">Print Jobs</a>
            <a href="${appBase}/zenith/barcode/FindBarcode">Barcode Exports</a>
        </nav>
    </details>
</div>
