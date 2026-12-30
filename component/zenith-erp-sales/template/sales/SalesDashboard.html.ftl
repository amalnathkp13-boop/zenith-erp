<#-- Sales dashboard, the same markup on /apps and /qapps. v-pre: names typed by users must never compile as Vue templates. -->
<#assign onApps = !(sri.getRenderMode() != "html" || ec.web.request.requestURI?starts_with("/qapps/"))>
<#assign salesRoot = onApps?then("/apps", "/qapps") + "/zenith/sales/", customizing = (showSettings!"") == "1">
<#-- Drag and resize need a script, which only /apps runs. It lays the sections out itself, so it loads only when asked for. -->
<#assign ownLayout = onApps && (customizing || dashOrderCsv?has_content || dashSizeCsv?has_content)>
<#assign currencyParam = "&currencyUomId=" + reportCurrency?url("UTF-8"), currencyNote = (reportCurrencies?size gt 1)?then(" (" + reportCurrency + ")", "")>
<#assign periodUrls = {"today":urlToday + currencyParam, "week":urlWeek + currencyParam, "month":urlMonth + currencyParam, "year":urlYear + currencyParam, "all":urlAll + currencyParam}, periodActive = presetActive, periodKeep = {"currencyUomId":reportCurrency}>
<#assign dateBar><#include "component://zenith-erp-app/template/PeriodBar.ftl"></#assign>
<#if periodCustom && dashDate?has_content>
    <#assign periodName = periodDay(dashDate) + (dashDateTo != dashDate)?then(" to " + periodDay(dashDateTo), "")>
<#else>
    <#assign periodName = {"today":"Today", "week":"This week", "month":"This month", "year":"This year"}[periodChosen]!"All time">
</#if>
<#assign sections = {"metrics":"Totals", "trend":"Sales by month", "category":"Sales by category", "recent":"Recent orders", "payments":"Invoice payments", "forecast":"Expected sales"}>

<#macro handle><#if ownLayout><div class="dash-handle" title="Drag to move">&#8942;&#8942;</div></#if></#macro>
<#macro figure key icon label value detail url="" linkText="">
    <article data-figure="${key}">
        <span class="sd-icon" aria-hidden="true"><i class="fa fa-${icon}"></i></span>
        <h4>${label?html}</h4><strong class="sd-value">${value?html}</strong><p>${detail?html}</p>
        <#if url?has_content><a href="${url?html}">${linkText?html}</a></#if>
    </article>
</#macro>
<#macro panel key url="" linkText="">
    <div class="dash-widget" data-wkey="${key}"><@handle/>
    <section class="sd-panel">
        <header><h4>${sections[key]?html}</h4><#if url?has_content><a href="${salesRoot}${url?html}">${linkText?html}</a></#if></header>
        <#nested>
    </section></div>
</#macro>
<#function earlier value=""><#return comparison???then((comparison.label!"") + " " + value, periodName)></#function>
<#macro block key>
    <#if !shown?seq_contains(key)><#return></#if>
    <#switch key>
    <#case "metrics">
        <div class="dash-widget" data-wkey="metrics"><@handle/>
        <div class="sd-figures">
            <@figure "sales" "inr" "Total sales" + currencyNote salesTotal earlier((comparison.salesText)!"") salesRoot + "PosSalesRegister" "View POS sales"/>
            <@figure "invoices" "file-text-o" "Invoices" + currencyNote totalInvoices?c earlier(((comparison.invoices)!0)?c) salesRoot + "FindInvoice" "View invoices"/>
            <@figure "quotations" "pencil-square-o" "Open quotations" activeQuotes?c earlier(((comparison.quotes)!0)?c) salesRoot + "FindQuotation" "View quotations"/>
            <@figure "customers" "users" "Customers" totalCustomers?c "All time" salesRoot?replace("/sales/", "/Contacts/") + "Customers" "View customers"/>
        </div></div>
        <#break>
    <#case "trend">
        <@panel "trend" "FindInvoice" "View invoices">
            <p class="sd-caption">Last 6 months</p>
            <ol class="sd-columns">
                <#list salesMonths as month>
                <li<#if month.current> class="is-now"</#if>><div><b>${month.amount?html}</b><i style="--h:${month.height?c}"></i></div>${month.name}<small>${month.invoices?c} <#if month.invoices == 1>invoice<#else>invoices</#if></small></li>
                </#list>
            </ol>
        </@panel>
        <#break>
    <#case "category">
        <@panel "category">
            <p class="sd-caption">${periodName?html}</p>
            <#if topCategories?has_content>
            <ul class="sd-rows">
                <#list topCategories as category>
                <li class="is-color-${category.color?c}"><span>${category.name?html}</span><b>${category.amount?html}</b><div class="sd-track"><i style="width:${category.width?c}%"></i></div></li>
                </#list>
            </ul>
            <#else><p class="sd-empty">Nothing sold from a product category in this time.</p></#if>
        </@panel>
        <#break>
    <#case "recent">
        <@panel "recent" "FindOrder" "View all orders">
            <#if orderRows?has_content>
            <ul class="sd-records">
                <#list orderRows as order>
                <li><div><a href="${salesRoot}EditOrder?orderId=${order.id?url("UTF-8")}">${order.number?html}</a><small>${order.customer?html}</small></div><span class="sd-badge" data-status="${order.statusId?html}">${order.status?html}</span><div><strong>${order.amount?html}</strong><small>${order.date?html}</small></div></li>
                </#list>
            </ul>
            <#else><p class="sd-empty">No orders yet.</p></#if>
        </@panel>
        <#break>
    <#case "payments">
        <@panel "payments">
            <p class="sd-caption">${periodName?html}</p>
            <#if totalInvoices gt 0>
            <ul class="sd-tiles">
                <#list [["paid", paidInvoices, "Paid"], ["pending", pendingInvoices, "Payment pending"], ["draft", totalInvoices - paidInvoices - pendingInvoices, "Draft"]] as state>
                <li class="is-${state[0]}"><span>${state[2]}</span><strong>${state[1]?c} <#if state[1] == 1>invoice<#else>invoices</#if></strong><div class="sd-track" aria-hidden="true"><i style="width:${(state[1] * 100 / totalInvoices)?round?c}%"></i></div></li>
                </#list>
            </ul>
            <#else><p class="sd-empty">No invoices in this time.</p></#if>
        </@panel>
        <#break>
    <#case "forecast">
        <#-- The forecast covers the whole business, so it is left out when one shop is chosen. -->
        <#if !_activeShop?has_content>
        <@panel "forecast" "SalesForecast?currencyUomId=" + reportCurrency?url("UTF-8") "View forecast">
            <#if forecast??>
            <p class="sd-caption">About <b>${forecast.total?html}</b> in the next 7 days.<#if forecast.busiest??> Busiest day: ${forecast.busiest}.</#if></p>
            <ol class="sd-columns is-expected">
                <#list forecast.days as day>
                <li<#if day.peak> class="is-now"</#if>><div><b>${day.amount?html}</b><i style="--h:${day.height?c}"></i></div>${day.name}<small>${day.day?c}</small></li>
                </#list>
            </ol>
            <p class="sd-caption">Estimated from your past sales.<#if forecast.confidence??> Confidence ${forecast.confidence?c}%.</#if></p>
            <#else><p class="sd-empty">The forecast starts after about two weeks of sales.</p></#if>
        </@panel>
        </#if>
        <#break>
    </#switch>
</#macro>
<#macro quick>
    <#if modCanWrite!false>
    <section class="sd-panel">
        <header><h4>Quick actions</h4></header>
        <nav class="sd-quick" aria-label="Quick actions"><a class="is-main" href="${salesRoot}CreateInvoice">New invoice</a><a href="${salesRoot}CreateQuotation">New quotation</a><a href="${salesRoot}CreateOrder">New order</a></nav>
    </section>
    </#if>
</#macro>

<div class="sales-dashboard-page<#if customizing> is-customizing</#if>" v-pre>
    <header class="sd-head">
        <div><h3>Sales Dashboard</h3><p>What you sold, what is paid and what to expect next.</p></div>
        <div class="sd-filters">
            <#if reportCurrencies?size gt 1>
            <form method="get" action="">
                <input type="hidden" name="dateMode" value="${(dateMode!"")?html}"/><input type="hidden" name="dashDate" value="${(dashDate!"")?html}"/><input type="hidden" name="dashDateTo" value="${(dashDateTo!"")?html}"/>
                <label>Currency <select name="currencyUomId"><#list reportCurrencies as code><option value="${code?html}"<#if code == reportCurrency> selected</#if>>${code?html}</option></#list></select></label>
                <button type="submit">Show</button>
            </form>
            <#elseif reportCurrency != "INR"><span>Currency ${reportCurrency?html}</span></#if>
            <a class="sd-customize" href="${(urlSettings + currencyParam)?html}">Customize</a>
            ${dateBar}
        </div>
    </header>

    <#if customizing>
    <#macro keepDates><input type="hidden" name="moquiSessionToken" value="${(ec.web.sessionToken!"")?html}"/><input type="hidden" name="dashDate" value="${(dashDate!"")?html}"/><input type="hidden" name="dashDateTo" value="${(dashDateTo!"")?html}"/><input type="hidden" name="dateMode" value="${(dateMode!"")?html}"/><input type="hidden" name="currencyUomId" value="${reportCurrency?html}"/></#macro>
    <form class="sd-settings" method="post" action="${sri.buildUrl("saveDashLayout").url?html}">
        <@keepDates/>
        <fieldset><legend>Show on this page</legend>
            <#list sections as key, label><label><input type="checkbox" name="w_${key}" value="Y"<#if shown?seq_contains(key)> checked</#if>/>${label?html}</label></#list>
        </fieldset>
        <#if onApps><p>Drag a section by its handle to move it. The button beside the handle changes its width.</p></#if>
        <div><button type="submit">Save</button><button type="submit" form="sd-reset">Reset</button><a href="${(dashDate?has_content?then("?dashDate=" + dashDate + "&dashDateTo=" + dashDateTo + "&dateMode=" + (dateMode!""), "?dateMode=all") + currencyParam)?html}">Close</a></div>
    </form>
    <form id="sd-reset" method="post" action="${sri.buildUrl("resetDashLayout").url?html}"><@keepDates/></form>
    </#if>

    <#if ownLayout>
        <#list ["metrics", "trend", "category", "recent", "forecast", "payments"] as key><@block key/></#list>
        <div class="sd-grid"><@quick/></div>
    <#else>
        <@block "metrics"/>
        <div class="sd-grid"><#list ["trend", "category", "recent", "forecast"] as key><@block key/></#list></div>
        <div class="sd-grid is-bottom"><@block "payments"/><@quick/></div>
    </#if>
</div>
<#if ownLayout><script>window.__dashLayout={saveUrl:"${sri.buildUrl("saveDashOrder").url?js_string}",order:"${dashOrderCsv?js_string}",sizes:"${(dashSizeCsv!"trend:half,category:half,recent:half,forecast:half,payments:half")?js_string}"};</script><script src="/zenithstatic/js/dash-layout.js?v=6"></script></#if>
