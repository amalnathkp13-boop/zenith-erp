<#-- The date bar every dashboard shares, in the CRM dashboard's look: .z-periods in zenith-theme-v4.css.
     periodUrls: link for each of today, week, month, year and all. periodActive: the chosen one, or custom.
     Uses the screen's dashDate and dashDateTo. periodKeep (optional): other parameters the Custom form must carry. -->
<#-- A period is chosen only when its link has the dates on screen: last week is Custom, not This Week.
     On a Monday or the 1st two periods cover the same dates, so each link also names its period. -->
<#assign periodKeys = ["today", "week", "month", "year", "all"], periodDates = "dashDate=" + (dashDate!"") + "&dashDateTo=" + (dashDateTo!""), periodChosen = periodActive!"custom">
<#if periodKeys?seq_contains(dateMode!"") && periodUrls[dateMode]?contains(periodDates)><#assign periodChosen = dateMode>
<#elseif periodChosen != "all" && !(periodUrls[periodChosen]!"")?contains(periodDates)><#assign periodChosen = "custom"></#if>
<#assign periodCustom = !periodKeys?seq_contains(periodChosen)>
<#function periodDay day><#return day?date("yyyy-MM-dd")?string("d MMM yyyy")></#function>
<nav class="z-periods" aria-label="Dashboard dates">
    <#list [["today", "Today"], ["week", "This Week"], ["month", "This Month"], ["year", "This Year"], ["all", "All Time"]] as period>
    <#assign periodUrl = periodUrls[period[0]]>
    <a href="${(periodUrl + periodUrl?contains("dateMode=")?string("", "&dateMode=" + period[0]))?html}"<#if periodChosen == period[0]> aria-current="true"</#if>>${period[1]}</a>
    </#list>
    <details class="z-period-custom">
        <summary<#if periodCustom> aria-current="true"</#if>><i class="fa fa-calendar" aria-hidden="true"></i><span><#if periodCustom && dashDate?has_content>${periodDay(dashDate)}<#if dashDateTo?has_content && dashDateTo != dashDate> to ${periodDay(dashDateTo)}</#if><#else>Custom</#if></span></summary>
        <form method="get" action="">
            <input type="hidden" name="dateMode" value="custom"/>
            <#list (periodKeep!{})?keys as key><input type="hidden" name="${key}" value="${(periodKeep[key]!"")?html}"/></#list>
            <label>From<input type="date" name="dashDate" value="${(dashDate!"")?html}" required="required" min="1900-01-01" max="9998-12-31"/></label>
            <label>To<input type="date" name="dashDateTo" value="${(dashDateTo!"")?html}" required="required" min="1900-01-01" max="9998-12-31"/></label>
            <button type="submit">Show</button>
        </form>
    </details>
</nav>
