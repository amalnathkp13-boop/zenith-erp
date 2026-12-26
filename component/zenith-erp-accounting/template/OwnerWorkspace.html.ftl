<#-- Dates use the same dashDate/dashDateTo names as the other dashboards. Overview opens on today; other views on month to date. -->
<#assign oaToday = ec.l10n.format(ec.user.nowTimestamp, "yyyy-MM-dd")>
<#assign oaFrom = ec.web.parameters.dashDate!"">
<#assign oaTo = ec.web.parameters.dashDateTo!"">
<#if !oaFrom?is_string || !oaFrom?matches("\\d{4}-\\d{2}-\\d{2}")><#assign oaFrom = ""></#if>
<#if !oaTo?is_string || !oaTo?matches("\\d{4}-\\d{2}-\\d{2}")><#assign oaTo = ""></#if>
<#if oaFrom == "" && oaTo != ""><#assign oaFrom = oaTo></#if>
<#if oaFrom == ""><#assign oaFrom = (ownerAccountingView! == "overview")?then(oaToday, oaToday?substring(0, 8) + "01")></#if>
<#if oaTo == ""><#assign oaTo = oaToday></#if>
<#if oaTo?replace("-", "")?number < oaFrom?replace("-", "")?number><#assign oaTo = oaFrom></#if>
<section class="owner-accounting" data-owner-accounting data-view="${ownerAccountingView?html}" data-token="${ec.web.sessionToken?html}" data-read="${sri.buildUrl('../ownerData').url?html}" data-save-api="${sri.buildUrl('../ownerSave').url?html}">
    <header class="oa-heading">
        <div><span class="oa-eyebrow">Accounting</span><h1>${ownerAccountingTitle}</h1><p class="oa-page-description" data-page-description></p></div>
        <div class="oa-actions" data-write-actions hidden>
            <button type="button" class="oa-button oa-primary" data-action="RECEIVE"><span class="material-icons" aria-hidden="true">south_west</span>Receive payment</button>
            <button type="button" class="oa-button" data-action="PAY"><span class="material-icons" aria-hidden="true">north_east</span>Pay supplier</button>
        </div>
    </header>
    <div class="oa-notice" data-notice role="status" aria-live="polite" hidden></div>
    <div class="oa-filters">
        <label class="oa-search"><span class="material-icons" aria-hidden="true">search</span><input type="search" data-search aria-label="Search this section" placeholder="Search this section"></label>
        <form class="oa-dates" data-dates><label>From<input name="dashDate" type="date" value="${oaFrom?html}" required></label><label>To<input name="dashDateTo" type="date" value="${oaTo?html}" required></label><button type="submit" class="oa-button">Apply dates</button></form>
    </div>
    <div data-content aria-busy="true"><div class="oa-loading" role="status">Loading your accounting records…</div></div>
    <dialog class="oa-dialog" data-money-dialog aria-labelledby="oa-form-title">
        <form data-money-form>
            <div class="oa-dialog-head"><div><span class="oa-eyebrow" data-form-eyebrow>Record money</span><h2 id="oa-form-title">Receive payment</h2><p class="oa-help" data-form-description></p></div><button type="button" class="oa-icon-button" data-close aria-label="Close form"><span class="material-icons" aria-hidden="true">close</span></button></div>
            <div data-form-fields></div>
            <p class="oa-form-error" data-form-error role="alert" hidden></p>
            <footer class="oa-dialog-footer"><button type="button" class="oa-button" data-close>Cancel</button><button type="submit" class="oa-button oa-primary" data-save>Save receipt</button></footer>
        </form>
    </dialog>
</section>
