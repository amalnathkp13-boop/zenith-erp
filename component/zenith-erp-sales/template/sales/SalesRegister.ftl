<#assign quote = registerKind == 'quote'>
<#assign heading = quote?then('Sales quotations', 'Sales orders')>
<#assign listPath = registerRoot + quote?then('FindQuotation', 'FindOrder')>
<#assign parameters = quote?then(registerFilterQuery!'', 'registerSearch=' + (registerTerm!'')?url('UTF-8') + '&statusId=' + (registerStatus!'')?url('UTF-8'))>
<link rel="stylesheet" href="/zenithstatic/css/sales-document-workspace.css?v=12" />
<div class="zsw-register" data-customer-endpoint="${(listPath + '/workspaceLookup')?html}" v-pre aria-labelledby="zsw-register-title">
    <header class="zsw-register-title">
        <h1 id="zsw-register-title">${heading}</h1>
        <#if modCanWrite!false>
            <a class="zsw-register-create" href="${registerRoot}${quote?then('CreateQuotation', 'CreateOrder')}">+ ${quote?then('Create Quote', 'New Sales Order')}</a>
        </#if>
    </header>
    <#if quote>
    <form class="zsw-register-filters zsw-quotation-filters" method="get" action="${listPath}">
        <div class="zsw-filter-search-row">
            <label>Search<input type="search" name="registerSearch" value="${(registerTerm!'')?html}" maxlength="120" autocomplete="off" placeholder="Quote number or customer" title="Press Enter to search"></label>
            <button class="zsw-register-button" type="submit">Search</button>
        </div>
        <details class="zsw-register-advanced">
            <summary aria-label="Quotation filters">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 5h16l-6 7v6l-4 2v-8z"/></svg>
                Filters<#if registerFilterCount gt 0><span class="zsw-filter-count">${registerFilterCount?c}</span></#if>
            </summary>
            <div class="zsw-advanced-grid">
                <label>Reference<input type="text" name="quoteNoSearch" value="${registerFilterValues.quoteNoSearch?html}" maxlength="120" placeholder="Quotation or order reference"></label>
                <label>Find customer<input type="search" data-customer-search maxlength="120" autocomplete="off" placeholder="Search customer choices"><small data-customer-search-status role="status"></small></label>
                <label>Customer<select name="filterCustomer" aria-label="Customer"><option value="">All customers</option><option value="__WALK_IN__"<#if registerFilterValues.filterCustomer == '__WALK_IN__'> selected</#if>>Walk-in Customer</option><#list registerFilterCustomers as customer><option value="${customer.id?html}"<#if registerFilterValues.filterCustomer == customer.id> selected</#if>>${customer.name?html}</option></#list></select></label>
                <label>Status<select name="quoteStatus" aria-label="Status"><option value="">All statuses</option><#list registerStatuses as option><option value="${option.id?html}"<#if registerStatus == option.id> selected</#if>>${option.text?html}</option></#list></select></label>
                <label>Revision<input type="number" name="filterRevision" value="${registerFilterValues.filterRevision?html}" min="1" step="1" placeholder="Any revision"></label>
                <label>Quotation date from<input type="date" name="filterDateFrom" value="${registerFilterValues.filterDateFrom?html}"></label>
                <label>Quotation date to<input type="date" name="filterDateTo" value="${registerFilterValues.filterDateTo?html}"></label>
                <label>Minimum total (₹)<input type="number" name="filterTotalFrom" value="${registerFilterValues.filterTotalFrom?html}" min="0" max="1000000000000" step="0.01" placeholder="No minimum"></label>
                <label>Maximum total (₹)<input type="number" name="filterTotalTo" value="${registerFilterValues.filterTotalTo?html}" min="0" max="1000000000000" step="0.01" placeholder="No maximum"></label>
                <label>Valid until from<input type="date" name="filterValidUntilFrom" value="${registerFilterValues.filterValidUntilFrom?html}"></label>
                <label>Valid until to<input type="date" name="filterValidUntilTo" value="${registerFilterValues.filterValidUntilTo?html}"></label>
                <label>Required by from<input type="date" name="filterRequiredFrom" value="${registerFilterValues.filterRequiredFrom?html}"></label>
                <label>Required by to<input type="date" name="filterRequiredTo" value="${registerFilterValues.filterRequiredTo?html}"></label>
                <label>Validity<select name="filterValidity" aria-label="Validity"><option value="">All quotations</option><option value="current"<#if registerFilterValues.filterValidity == 'current'> selected</#if>>Currently valid</option><option value="expired"<#if registerFilterValues.filterValidity == 'expired'> selected</#if>>Expired</option><option value="none"<#if registerFilterValues.filterValidity == 'none'> selected</#if>>No expiry date</option></select></label>
            </div>
            <div class="zsw-filter-actions"><a class="zsw-register-button" href="${listPath}">Clear filters</a><button type="submit" class="zsw-register-button zsw-apply-filters">Apply filters</button></div>
        </details>
        <#if registerFilterErrors?has_content><div class="zsw-filter-errors" role="alert"><#list registerFilterErrors as error><p>${error?html}</p></#list></div></#if>
        <#if registerFilterCount gt 0><div class="zsw-filter-applied">${registerFilterCount?c} active ${(registerFilterCount == 1)?then('filter','filters')}<a href="${listPath}">Clear all</a></div></#if>
    </form>
    <#else>
    <form class="zsw-register-filters" method="get" action="${listPath}">
        <label>Search
            <input type="search" name="registerSearch" value="${(registerTerm!'')?html}" maxlength="120" autocomplete="off"
                   placeholder="${quote?then('Quote number or customer', 'Order number or customer')}" title="Press Enter to search">
        </label>
        <label>Status
            <select aria-label="Status" name="${quote?then('quoteStatus', 'statusId')}" onchange="this.form.requestSubmit()">
                <option value="">All statuses</option>
                <#list registerStatuses as statusOption>
                    <option value="${statusOption.id?html}"<#if registerStatus == statusOption.id> selected</#if>>${statusOption.text?html}</option>
                </#list>
            </select>
        </label>
        <a class="zsw-register-button" href="${listPath}">Clear</a>
        <button type="submit" hidden>Search</button>
    </form>
    </#if>
    <section class="zsw-register-list" aria-label="${heading}">
        <div class="zsw-register-scroll table-responsive">
            <table>
                <thead><tr><th scope="col">Reference</th><th scope="col">Date</th><th scope="col">Customer</th><th scope="col">Total</th><th scope="col">Status</th><th scope="col" aria-label="Action"></th></tr></thead>
                <tbody>
                    <#list registerRows as row>
                        <#assign href = registerRoot + row.order?then('EditOrder', 'EditQuotation') + '?orderId=' + row.id?url('UTF-8')>
                        <tr>
                            <td><a class="zsw-register-reference" href="${href?html}">${row.reference?html}</a><small>Revision ${row.revision?c}<#if row.related?has_content> · ${row.related?html}</#if></small></td>
                            <td>${row.date?html}</td><td><span class="zsw-customer-chip ${row.customerTone?html}">${row.customer?html}</span></td><td class="zsw-register-total">${row.total?html}</td>
                            <td><span class="zsw-register-status ${row.tone}">${row.status?html}</span></td>
                            <td><a class="zsw-register-button" href="${href?html}">${row.order?then('View order', 'Review Quote')}</a></td>
                        </tr>
                    <#else>
                        <tr><td colspan="6">No matching records.</td></tr>
                    </#list>
                </tbody>
            </table>
        </div>
        <footer>
            <span>${registerCount?c} ${(registerCount == 1)?then('record', 'records')}</span>
            <#if registerLastPage gt 0>
                <nav aria-label="Register pages">
                    <#if registerPage gt 0><a class="zsw-register-button" href="${listPath}?${parameters?html}&amp;pageIndex=${(registerPage - 1)?c}">Previous</a></#if>
                    <span>Page ${(registerPage + 1)?c} of ${(registerLastPage + 1)?c}</span>
                    <#if registerPage lt registerLastPage><a class="zsw-register-button" href="${listPath}?${parameters?html}&amp;pageIndex=${(registerPage + 1)?c}">Next</a></#if>
                </nav>
            </#if>
        </footer>
    </section>
</div>

<img alt="" hidden src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=="
     onload="if(!document.getElementById('zsw-script')){var script=document.createElement('script');script.id='zsw-script';script.src='/zenithstatic/js/sales-document-workspace.js?v=17';document.head.appendChild(script)}">
