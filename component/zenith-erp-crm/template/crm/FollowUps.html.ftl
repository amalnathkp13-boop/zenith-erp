<div>
<link rel="stylesheet" href="/zenithstatic/css/crm-followups.css?v=2"/>
<#if (drawer=='schedule' && (modCanWrite!false)) || selectedFollowUp??><a class="zfu-backdrop" href="${followUpLinks.close?html}" tabindex="-1" aria-label="Close follow-up"></a></#if>
<div class="zfu" v-pre data-queue="${queue?html}">
    <header class="zfu-header"><div><p class="zfu-eyebrow">CRM / LEAD MANAGEMENT</p><h3>Follow-ups</h3><p>Calls, emails and meetings you promised to leads. Tasks for other contacts and deals are in Activities.</p></div>
        <#if modCanWrite!false><a class="zfu-primary" href="${followUpLinks.schedule?html}">＋ Schedule follow-up</a></#if>
    </header>
    <div class="zfu-stats">
        <#list ['overdue','today','upcoming','completed'] as key>
        <a href="${followUpQueueLinks[key]?html}" class="zfu-stat zfu-${key}"><span>${{'overdue':'Overdue','today':'Due today','upcoming':'Upcoming','completed':'Completed'}[key]}</span><strong>${followUpCounts[key]}</strong><small>${{'overdue':'Needs an update','today':'Planned for today','upcoming':'Scheduled later','completed':'Recorded outcomes'}[key]}</small></a>
        </#list>
    </div>
    <div class="zfu-layout">
    <section class="zfu-schedule" aria-label="Follow-up schedule">
        <div class="zfu-section-heading"><h4>Follow-up schedule</h4><span>${followUpCount} follow-ups</span></div>
        <nav class="zfu-filters" aria-label="Schedule status">
            <#list ['due','today','overdue','upcoming','all','completed'] as key><a href="${followUpQueueLinks[key]?html}" class="zfu-filter zfu-${key}<#if queue==key> is-selected</#if>" <#if queue==key>aria-current="page"</#if>>${{'due':'Due now & today','today':'Today','overdue':'Overdue','upcoming':'Upcoming','all':'All scheduled','completed':'Completed'}[key]} <span>${followUpCounts[key]}</span></a></#list>
        </nav>
        <form class="zcrm-bar" action="${followUpLinks.close?split('?')[0]?html}" method="get">
            <input type="hidden" name="queue" value="${queue?html}"/>
            <div class="zcrm-bar-main"><input name="searchText" aria-label="Search follow-ups" value="${searchText?html}" placeholder="Search by lead, company or task" maxlength="120" type="search"/>
            <select name="ownership" aria-label="Show" onchange="this.form.requestSubmit()"><option value="all" <#if ownership=='all'>selected</#if>>All team</option><option value="mine" <#if ownership=='mine'>selected</#if>>Assigned to me</option></select>
            <select name="ownerId" aria-label="Owner" onchange="this.form.requestSubmit()"><option value="">All owners</option><#list followUpOwnerOptions as owner><#if owner.assignedToUserId?has_content><option value="${owner.assignedToUserId?html}" <#if ownerId==owner.assignedToUserId>selected</#if>>${(owner.assigneeName!owner.assigneeUsername!'Team member')?html}</option></#if></#list></select>
            <button type="submit">Search</button></div>
        </form>
        <#if !followUps?has_content><div class="zfu-empty"><h4>No follow-ups in this view</h4><p>Try another status or clear the owner and search filters.</p><a href="${followUpQueueLinks.all?split('?')[0]?html}?queue=all">Clear filters</a><#if modCanWrite!false><a href="${followUpLinks.schedule?html}">Schedule a follow-up</a></#if></div></#if>
        <#list followUpGroups as group><#assign heading=group.title rows=group.rows>
            <div class="zfu-group-title">${heading?html}<span>${rows?size}</span></div>
            <#list rows as row><#assign item=row.item>
            <article class="zfu-row zfu-${row.tone}" data-activity-id="${item.activityId?html}">
                <div class="zfu-row-main"><div class="zfu-row-title"><strong>${item.subject?html}</strong><span class="zfu-type">${(item.activityType!'')?replace('FollowUp','Follow-up')?replace('SiteVisit','Site visit')?html}</span><span class="zfu-priority<#if (item.priority!'')=='High'> zfu-high</#if>">${(item.priority!'Normal')?html} priority</span></div>
                <p>${([item.leadFirstName!'',item.leadLastName!'']?join(' '))?trim?html}<#if item.companyName?has_content> · ${item.companyName?html}</#if></p>
                <small>Owner: ${(item.assigneeName!item.assigneeUsername!'Unassigned')?html}<#if item.mobile?has_content> · ${item.mobile?html}</#if></small></div>
                <div class="zfu-row-end"><time>${ec.l10n.format(item.dueDate,'dd MMM · HH:mm')?html}</time><small>${(item.statusId!'Scheduled')?html}</small><a class="zfu-open" href="${row.url?html}" aria-label="Open ${item.subject?html}">Open</a></div>
            </article>
            </#list>
        </#list>
        <#if followUpLastPage gt 0><div class="zfu-pagination"><#if followUpPage gt 0><a href="${followUpLinks.previous?html}">Previous</a></#if><span>Page ${followUpPage+1} of ${followUpLastPage+1}</span><#if followUpPage lt followUpLastPage><a href="${followUpLinks.next?html}">Next</a></#if></div></#if>
    </section>
    </div>
</div>
<img src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" width="1" height="1" alt="" aria-hidden="true" onload="if(window.zenithFollowUps){window.zenithFollowUps()}else{var s=document.createElement('script');s.src='/zenithstatic/js/crm-followups.js?v=2';document.head.appendChild(s)}"/>
</div>
