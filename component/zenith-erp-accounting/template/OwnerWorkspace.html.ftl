<#-- One page shell for the seven Accounting tabs; accounting-owner.js fills it from ownerData.
     Dates use the same names as the other dashboards (dateMode, dashDate, dashDateTo). Overview opens on today; other views on month to date. -->
<#assign oaView = ownerAccountingView!"overview">
<#assign oaIntro = {
    "overview":"Your profit, your money and who owes what.",
    "payments":"Money received from customers and paid to suppliers.",
    "accounts":"Cash in hand and money in the bank. UPI money goes into the bank.",
    "customers":"Who owes you money right now.",
    "suppliers":"What you owe your suppliers right now.",
    "expenses":"Business costs you have already paid.",
    "reports":"Your profit, step by step, and files to download."}[oaView]!"">
<#assign oaToday = ec.l10n.format(ec.user.nowTimestamp, "yyyy-MM-dd")>
<#assign oaFrom = ec.web.parameters.dashDate!"">
<#assign oaTo = ec.web.parameters.dashDateTo!"">
<#if !oaFrom?is_string || !oaFrom?matches("\\d{4}-\\d{2}-\\d{2}")><#assign oaFrom = ""></#if>
<#if !oaTo?is_string || !oaTo?matches("\\d{4}-\\d{2}-\\d{2}")><#assign oaTo = ""></#if>
<#assign oaPeriod = ec.web.parameters.dateMode!"">
<#if !oaPeriod?is_string || !["today", "week", "month", "year", "all"]?seq_contains(oaPeriod)>
    <#assign oaPeriod = (oaFrom + oaTo != "")?then("custom", (oaView == "overview")?then("today", "month"))>
</#if>
<#if oaFrom == "" && oaTo != ""><#assign oaFrom = oaTo></#if>
<#if oaFrom == ""><#assign oaFrom = (oaView == "overview")?then(oaToday, oaToday?substring(0, 8) + "01")></#if>
<#if oaTo == ""><#assign oaTo = oaToday></#if>
<#if oaTo?replace("-", "")?number < oaFrom?replace("-", "")?number><#assign oaTo = oaFrom></#if>
<section class="owner-accounting" v-pre data-owner-accounting data-view="${oaView?html}" data-today="${oaToday}" data-period="${oaPeriod}" data-token="${ec.web.sessionToken?html}" data-read="${sri.buildUrl('../ownerData').url?html}" data-save-api="${sri.buildUrl('../ownerSave').url?html}">
    <header class="oa-header">
        <div><h1>${ownerAccountingTitle?html}</h1><p>${oaIntro}</p></div>
        <nav class="oa-periods" data-periods aria-label="Dates"<#if ["customers", "suppliers"]?seq_contains(oaView)> hidden</#if>>
            <button type="button" data-period="today">Today</button>
            <button type="button" data-period="week">This Week</button>
            <button type="button" data-period="month">This Month</button>
            <button type="button" data-period="year">This Year</button>
            <button type="button" data-period="all">All Time</button>
            <details class="oa-custom">
                <summary><i class="fa fa-calendar" aria-hidden="true"></i><span data-period-label>Custom</span></summary>
                <form data-dates>
                    <label>From<input type="date" name="dashDate" value="${oaFrom}" required></label>
                    <label>To<input type="date" name="dashDateTo" value="${oaTo}" required></label>
                    <button type="submit">Show</button>
                </form>
            </details>
        </nav>
    </header>
    <p class="oa-notice" data-notice role="status" aria-live="polite" hidden></p>
    <div data-content aria-busy="true"><p class="oa-loading" role="status">Loading your accounting records…</p></div>
    <dialog class="oa-dialog" data-money-dialog aria-labelledby="oa-form-title">
        <form data-money-form>
            <header><div><h2 id="oa-form-title">Receive payment</h2><p data-form-description></p></div><button type="button" class="oa-close" data-close aria-label="Close form"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button></header>
            <div class="oa-fields" data-form-fields></div>
            <p class="oa-form-error" data-form-error role="alert" hidden></p>
            <footer><button type="submit" class="oa-button oa-primary" data-save>Save receipt</button><button type="button" class="oa-button" data-close>Cancel</button></footer>
        </form>
    </dialog>
</section>
