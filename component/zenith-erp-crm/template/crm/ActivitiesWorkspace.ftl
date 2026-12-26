<link rel="stylesheet" href="/zenithstatic/css/crm-activities.css?v=3" />
<img alt="" hidden src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==" onload="if(!window.zawLoaded){window.zawLoaded=true;var s=document.createElement('script');s.src='/zenithstatic/js/crm-activities.js?v=2';document.head.appendChild(s)}else{window.zawRefresh&amp;&amp;window.zawRefresh()}" />
<#assign awTypeLabels={'Call':'Call','Meeting':'Meeting','Email':'Email','Task':'Task','Note':'Note','FollowUp':'Follow-up','WhatsApp':'WhatsApp','SMS':'SMS','Demo':'Demo','SiteVisit':'Site visit'}>
<div v-pre>
<#if awError?has_content><p class="zaw-error" role="alert">${awError?html}</p></#if>
<div class="zaw-summary" aria-label="Activity summary">
<#list [{'key':'all','label':'All activities'},{'key':'scheduled','label':'Scheduled'},{'key':'overdue','label':'Overdue'},{'key':'completed','label':'Completed'}] as metric>
<article class="zaw-stat zaw-${metric.key}"><span>${metric.label}</span><strong>${awCounts[metric.key]}</strong><small>${awScope?html}</small></article>
</#list></div>
<section class="zaw-panel" aria-label="Activity timeline">
<div class="zaw-panel-head zcrm-cardhead"><div class="zcrm-bar-view"><h3>${(activityLayout=='agenda')?then('Agenda','Activity timeline')}</h3><small class="zaw-count" role="status">${activityListCount} ${(activityListCount==1)?then('activity','activities')}</small></div>
<div class="zcrm-tools"><#if awNarrowed><a href="${awBase?html}?period=all">Clear filters</a></#if><nav class="zcrm-switch" aria-label="Activity view"><a href="${awTimeline?html}" aria-current="${(activityLayout!='agenda')?string('page','false')}">Timeline</a><a href="${awAgenda?html}" aria-current="${(activityLayout=='agenda')?string('page','false')}">Agenda</a></nav></div></div>
<form class="zaw-filters zcrm-bar" action="${awBase?html}" method="get">
<#list awHiddenFilters as filter><input type="hidden" name="${filter.name?html}" value="${filter.value?html}"<#if filter.dates> data-dates</#if> /></#list>
<div class="zcrm-bar-main"><input type="search" name="searchText" aria-label="Search activities" placeholder="Search by subject, notes or outcome" value="${searchText?html}" />
<select name="period" aria-label="Dates" onchange="this.form.querySelectorAll('[data-dates]').forEach(function(el){el.remove()});this.form.requestSubmit()"><#if awRange?has_content><option value="${period?html}" selected>${awRange?html}</option></#if><#if view=='all'><option value="month"<#if awScope=='This month'> selected</#if>>This month</option></#if><option value="all"<#if awScope=='All time'> selected</#if>>All time</option></select>
<select name="activityType" aria-label="Type" onchange="this.form.requestSubmit()"><option value="">All types</option><#list awTypeLabels as type,label><option value="${type}"<#if (awFilters.activityType!'')==type> selected</#if>>${label}</option></#list></select>
<select name="activityStatus" aria-label="Status" onchange="this.form.requestSubmit()"><option value="">All statuses</option><#list ['Scheduled','Overdue','Completed','Cancelled'] as state><option value="${state}"<#if activityStatus==state> selected</#if>>${state}</option></#list></select>
<select name="assignedToUserId" aria-label="Owner" onchange="this.form.requestSubmit()"><option value="">All owners</option><#list activityOwners.candidates as owner><option value="${owner.userId?html}"<#if (awFilters.assignedToUserId!'')==owner.userId> selected</#if>>${(owner.userFullName!owner.username!owner.userId)?html}</option></#list></select>
<button type="submit">Search</button></div></form>
<#if activityList?size==0><div class="zaw-empty"><h4>No activities match these filters</h4><p>Change the type, owner or status, or reset the filters to see all activity records.</p><a href="${awBase?html}?period=all">Clear filters</a></div></#if>
<#list [{'key':'planned','label':'Planned work'},{'key':'history','label':'Activity history'}] as group>
<#if awGroups[group.key]?has_content><h4 class="zaw-group">${group.label}</h4><div class="zaw-rows">
<#list awGroups[group.key] as row>
<a class="zaw-row" href="${row.url?html}" data-activity-id="${row.item.activityId?html}"><span class="zaw-type">${(awTypeLabels[row.item.activityType!'']!row.item.activityType!'')?html}</span><span class="zaw-row-copy"><strong>${row.item.subject?html}</strong><small>${row.related?html}</small><#if row.item.outcome?has_content || row.item.durationMinutes??><span>${(row.item.outcome!'')?html}<#if row.item.durationMinutes??><#if row.item.outcome?has_content>, </#if>${row.item.durationMinutes} min</#if></span></#if></span><span class="zaw-owner">${row.owner?html}<small>${row.date?html}</small></span><span class="zaw-state zaw-${row.state?lower_case}">${row.state?html}</span><span aria-hidden="true">→</span></a>
</#list></div></#if></#list>
<#if activityListPageMaxIndex gt 0><nav class="zaw-pagination" aria-label="Activity pages"><#if activityListPageIndex gt 0><a href="${awPrevious?html}">Previous</a></#if><span>Page ${activityListPageIndex+1} of ${activityListPageMaxIndex+1}</span><#if activityListPageIndex lt activityListPageMaxIndex><a href="${awNext?html}">Next</a></#if></nav></#if>
</section></div>
