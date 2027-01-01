<#assign state = catalogData.params!{}>
<#assign catalogUrl = sri.buildUrl('.').url>
<#assign viewUrl = sri.buildUrl('../EditProduct').url>
<#assign activeFilterCount = 0>
<#list ['catalogCategoryId', 'catalogTaxCode', 'gstRates'] as field>
    <#if (state[field]!'')?has_content><#assign activeFilterCount += 1></#if>
</#list>
<#if (state.mrpMin!'')?has_content || (state.mrpMax!'')?has_content><#assign activeFilterCount += 1></#if>
<#assign activeRates = (state.gstRates!'')?split(',')>
<#assign currentSort = (state.orderByField!'')?split(',')[0]>
<#assign lastPage = [0, (catalogData.total / catalogData.pageSize)?ceiling - 1]?max>
<#assign pageSizes = [10, 20, 50, 100, 200]>
<#if !pageSizes?seq_contains(catalogData.pageSize)><#assign pageSizes = (pageSizes + [catalogData.pageSize])?sort></#if>
<#assign canEdit = (invCanWrite!false) == true>
<#assign views = catalogData.views!{}>
<#assign catalogQueryFields = ['catalogView','catalogSearch','catalogMode','catalogProductId','catalogCategoryId','mrpMin','mrpMax',
    'catalogTaxCode','gstRates','orderByField','pageSize','pageIndex','renderMode','lastStandalone','productId']>
<#function catalogHref base params>
    <#local href = base>
    <#list catalogQueryFields as key>
        <#if (params[key]!'')?has_content>
            <#local href += (href?contains('?'))?then('&','?') + key + '=' + (params[key]?is_number)?then(params[key]?c, params[key]?string?url('UTF-8'))>
        </#if>
    </#list>
    <#return href>
</#function>
<#assign symbol = catalogCurrencySymbol!'₹'>
<#function money value>
    <#local amount = ec.l10n.format(value,'#,##0.00')>
    <#return symbol + (zinr?? && symbol == '₹')?then(zinr.inr(amount), amount)>
</#function>
<#macro pageLink index label text>
    <#if index gte 0 && index lte lastPage>
        <a class="catalog-page<#if index == catalogData.pageIndex> is-current</#if>" href="${catalogHref(catalogUrl, state + {'pageIndex': index?c})?html}"
           data-catalog-page="${index?c}" aria-label="${label?html}"<#if index == catalogData.pageIndex> aria-current="page"</#if>>${text}</a>
    <#else>
        <button class="catalog-page" type="button" aria-label="${label?html}" disabled>${text}</button>
    </#if>
</#macro>

<div class="catalog-content" data-product-catalog v-pre
     data-catalog-url="${catalogUrl?html}" data-query-url="${sri.buildUrl('catalogQuery').url?html}"
     data-view-url="${viewUrl?html}" data-can-edit="${canEdit?c}" data-shop="${(catalogData.shopName!'')?html}" data-currency="${(catalogCurrencySymbol!'₹')?html}">
    <nav class="catalog-views" aria-label="Product lists">
        <#list [['','All products',views.all!0],['low','Low stock',views.low!0],['out','Out of stock',views.out!0],['unpriced','No price',views.unpriced!0]] as view>
            <a class="catalog-view-tab<#if view[0]?has_content && view[2] gt 0> is-${view[0]}</#if>" data-catalog-view="${view[0]}"
               href="${catalogHref(catalogUrl, state + {'catalogView':view[0],'pageIndex':'0'})?html}"<#if (state.catalogView!'') == view[0]> aria-current="true"</#if>>${view[1]} <b>${view[2]?c}</b></a>
        </#list>
    </nav>
    <form id="CatalogSearchForm" class="catalog-toolbar" action="${catalogUrl?html}" method="get">
        <input type="hidden" name="catalogMode" value="${(state.catalogMode!'live')?html}"/>
        <input type="hidden" name="catalogProductId" value="${(state.catalogProductId!'')?html}"/>
        <input type="hidden" name="catalogView" value="${(state.catalogView!'')?html}"/>
        <div class="catalog-search">
            <button type="submit" class="catalog-search-submit" formnovalidate aria-label="Search products">
                <span class="material-icons" aria-hidden="true">search</span>
            </button>
            <input id="catalogSearch" name="catalogSearch" value="${(state.catalogSearch!'')?html}" type="search"
                   placeholder="Search by name, item code or barcode" autocomplete="off" maxlength="2048"
                   aria-label="Search products by item code, product name or barcode"
                   role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="catalog-suggestions"/>
            <ul id="catalog-suggestions" class="catalog-suggestions" role="listbox" aria-label="Product suggestions" hidden></ul>
        </div>
        <details id="catalogFilters" class="catalog-filters">
            <summary class="catalog-button">
                <span class="material-icons" aria-hidden="true">tune</span> Filter and sort
                <span class="catalog-filter-count" data-filter-count<#if activeFilterCount == 0> hidden</#if>>${activeFilterCount}</span>
            </summary>
            <div class="catalog-filter-panel" role="group" aria-labelledby="catalogFilterTitle">
                <header>
                    <h2 id="catalogFilterTitle">Filter and sort</h2>
                    <button type="button" class="catalog-icon-button" data-close-filters aria-label="Close filters" hidden>
                        <span class="material-icons" aria-hidden="true">close</span>
                    </button>
                </header>
                <label for="catalogSort">Sort by</label>
                <select id="catalogSort" name="orderByField">
                    <#list [['','Best match, then name'],['productName','Name, A to Z'],['-productName','Name, Z to A'],['pseudoId','Item code, up'],['-pseudoId','Item code, down'],['mrpAmount','MRP, low to high'],['-mrpAmount','MRP, high to low'],['gstRate','GST, low to high'],['-gstRate','GST, high to low']] as option>
                        <option value="${option[0]}"<#if option[0] == currentSort> selected</#if>>${option[1]}</option>
                    </#list>
                </select>
                <label for="catalogCategory">Catalogue</label>
                <select id="catalogCategory" name="catalogCategoryId">
                    <option value="">Any catalogue</option>
                    <#list catalogData.filters.categories![] as category>
                        <option value="${category.value?html}"<#if category.value == (state.catalogCategoryId!'')> selected</#if>>${category.label?html}</option>
                    </#list>
                </select>
                <fieldset class="catalog-mrp-filter">
                    <legend>MRP (${(catalogCurrencySymbol!'₹')?html})</legend>
                    <div>
                        <label for="catalogMrpMin">Minimum</label>
                        <input id="catalogMrpMin" type="number" min="0" step="0.01" name="mrpMin" placeholder="Any" value="${(state.mrpMin!'')?html}"/>
                    </div>
                    <div>
                        <label for="catalogMrpMax">Maximum</label>
                        <input id="catalogMrpMax" type="number" min="0" step="0.01" name="mrpMax" placeholder="Any" value="${(state.mrpMax!'')?html}"/>
                    </div>
                </fieldset>
                <label for="catalogTaxCode">Tax code</label>
                <input id="catalogTaxCode" name="catalogTaxCode" value="${(state.catalogTaxCode!'')?html}"
                       placeholder="Any tax code" autocomplete="off" maxlength="20" list="catalogTaxCodes"/>
                <datalist id="catalogTaxCodes">
                    <#list catalogData.filters.taxCodes![] as code><option value="${code?html}"></option></#list>
                </datalist>
                <fieldset class="catalog-gst-filter">
                    <legend>GST percentage</legend>
                    <div class="catalog-rate-options">
                        <#list catalogData.filters.gstRates![] as rate>
                            <#assign rateValue = rate?c>
                            <label><input type="checkbox" name="gstRates" value="${rateValue}"<#if activeRates?seq_contains(rateValue)> checked</#if>/> ${rateValue}%</label>
                        <#else>
                            <span>No product has a GST rate yet.</span>
                        </#list>
                    </div>
                </fieldset>
                <p class="catalog-filter-error" data-filter-error role="alert" hidden></p>
                <footer>
                    <a class="catalog-button" data-clear-filters href="${catalogHref(catalogUrl, state + {'catalogCategoryId':'','catalogTaxCode':'','gstRates':'','mrpMin':'','mrpMax':'','pageIndex':'0'})?html}">Clear filters</a>
                    <button class="catalog-button catalog-primary" type="submit" data-apply-filters>Show products</button>
                </footer>
            </div>
        </details>
        <a class="catalog-button catalog-export" download="product-catalog.csv" href="${catalogHref(catalogUrl, state + {'renderMode':'csv','lastStandalone':'true'})?html}">
            <span class="material-icons" aria-hidden="true">file_download</span> Export CSV
        </a>
    </form>

    <div class="catalog-feedback" data-catalog-feedback<#if !(catalogData.error!'')?has_content && !catalogData.barcodeMiss> hidden</#if>>
        <span id="catalogStatus" role="status" aria-live="polite"><#if (catalogData.error!'')?has_content>${catalogData.error?html}<#elseif catalogData.barcodeMiss>No product found for this barcode.</#if></span>
        <button class="catalog-button" type="button" data-catalog-retry hidden>Retry</button>
    </div>
    <div class="catalog-table-scroll" role="region" aria-label="Product catalog table" tabindex="0">
        <table id="FindProductList_table">
            <thead>
                <tr>
                    <#list [['productName','Product','productName'], ['stock','In stock',''], ['sellingPrice','Selling price',''],
                            ['mrpAmount','MRP','mrpAmount'], ['gstRate','GST','gstRate']] as column>
                        <#assign field = column[2]>
                        <th scope="col" data-catalog-column="${column[0]}"<#if field?has_content> aria-sort="${(currentSort == field)?then('ascending',(currentSort == ('-' + field))?then('descending','none'))}"</#if>>
                            <#if field?has_content>
                            <a href="${catalogHref(catalogUrl, state + {'orderByField': (currentSort == field)?then('-' + field, field),'pageIndex':'0'})?html}" data-catalog-sort="${field}">
                                ${column[1]}<span class="material-icons" aria-hidden="true">${(currentSort == field)?then('arrow_upward',(currentSort == ('-' + field))?then('arrow_downward','unfold_more'))}</span>
                            </a>
                            <#else>${column[1]}</#if>
                        </th>
                    </#list>
                    <th scope="col"><span class="catalog-sr">Open</span></th>
                </tr>
            </thead>
            <tbody>
                <#list catalogData.rows as row>
                    <#assign unit = ((row.uqcEnumId!'NA') == 'NA')?then('', row.uqcEnumId!'')>
                    <#assign productHref = catalogHref(viewUrl, {'productId':row.productId})>
                    <tr>
                        <td class="catalog-item">
                            <span class="catalog-item-name" title="${(row.productName!'')?html}">${(row.productName!'—')?html}</span>
                            <span class="catalog-item-code">${((row.pseudoId!'')?has_content)?then(row.pseudoId?html,row.productId?html)}</span>
                        </td>
                        <td class="catalog-stock<#if (row.stockLevel!'')?has_content> is-${row.stockLevel}</#if>">
                            <#if row.stock??>
                                <span class="catalog-strong">${ec.l10n.format(row.stock,'#,##0.######')?html} <small>${unit?html}</small></span>
                                <#if row.stockLevel == 'out'><span class="catalog-tag">Out of stock</span>
                                <#elseif row.stockLevel == 'low'><span class="catalog-tag">Low, reorder at ${ec.l10n.format(row.reorderPoint,'#,##0.######')?html}</span></#if>
                            <#else><span class="catalog-muted">${(catalogData.shopName!'')?has_content?then('None at this shop','Not counted')}</span></#if>
                        </td>
                        <td class="catalog-amount">
                            <#list row.modePrices as group><span class="catalog-mode"><#if group.label?has_content><small>${group.label?html}</small></#if><span class="catalog-strong">${money(group.price)?html}</span></span></#list>
                            <#if row.sellingPrice??><#if unit?has_content && !row.stock??><small>per ${unit?html}</small></#if>
                            <#elseif canEdit><a class="catalog-add-price" href="${productHref?html}">Add price</a>
                            <#else><span class="catalog-muted">No price</span></#if>
                        </td>
                        <td class="catalog-amount catalog-mrp"><#if row.mrpAmount??>${money(row.mrpAmount)?html}<#else>—</#if></td>
                        <td class="catalog-gst">
                            <span><#if (row.isGstExempt!'') == 'Y'>Tax-free<#elseif row.gstRate??>${row.gstRate?c}%<#else>—</#if></span>
                            <#if (row.catalogTaxCode!'')?has_content><small title="Tax code">${row.catalogTaxCode?html}</small></#if>
                        </td>
                        <td class="catalog-view-cell">
                            <a class="catalog-view" href="${productHref?html}" aria-label="${canEdit?then('Edit','View')} ${(row.productName!row.productId)?html}">${canEdit?then('Edit','View')}</a>
                        </td>
                    </tr>
                <#else>
                    <tr><td class="catalog-empty" colspan="6">
                        <#if (views.all!0) == 0 && !(catalogData.error!'')?has_content>No products yet.<#if canEdit> Use New Product to add your first one.</#if>
                        <#else>No products here. <a href="${catalogUrl?html}">Show all products</a></#if>
                    </td></tr>
                </#list>
            </tbody>
        </table>
    </div>
    <footer class="catalog-footer">
        <span data-catalog-count><#if catalogData.total gt 0>Showing ${catalogData.pageIndex * catalogData.pageSize + 1}–${[catalogData.total, (catalogData.pageIndex + 1) * catalogData.pageSize]?min} of ${catalogData.total}<#else>0 products</#if></span>
        <label class="catalog-page-size">Rows per page
            <select name="pageSize" form="CatalogSearchForm">
                <#list pageSizes as size>
                    <option value="${size?c}"<#if size == catalogData.pageSize> selected</#if>>${size?c}</option>
                </#list>
            </select>
        </label>
        <nav class="catalog-pagination" aria-label="Product catalog pages">
            <@pageLink index=(catalogData.pageIndex - 1) label='Previous page' text='«'/>
            <#assign startPage = [0,[catalogData.pageIndex - 2, lastPage - 4]?min]?max>
            <#list startPage..([lastPage, startPage + 4]?min) as page>
                <@pageLink index=page label=('Page ' + (page + 1)?c) text=(page + 1)?c/>
            </#list>
            <@pageLink index=(catalogData.pageIndex + 1) label='Next page' text='»'/>
        </nav>
    </footer>
</div>
