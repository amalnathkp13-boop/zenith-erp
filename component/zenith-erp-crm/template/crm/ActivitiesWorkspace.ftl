<link rel="stylesheet" href="/zenithstatic/css/crm-activities.css?v=1" />
<img alt="" hidden src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==" onload="if(!window.zawLoaded){window.zawLoaded=true;var s=document.createElement('script');s.src='/zenithstatic/js/crm-activities.js?v=1';document.head.appendChild(s)}else{window.zawRefresh&amp;&amp;window.zawRefresh()}" />
<div v-pre>
<#if awError?has_content><p class="zaw-error" role="alert">${awError?html}</p></#if>
<div class="zaw-summary" aria-label="Activity summary">
<#list [{'key':'all','label':'All activities'},{'key':'scheduled','label':'Scheduled'},{'key':'overdue','label':'Overdue'},{'key':'completed','label':'Completed'}] as metric>
<article class="zaw-stat zaw-${metric.key}"><span>${metric.label}</span><strong>${awCounts[metric.key]}</strong><small>Within current filters</small></article>
</#list></div>
<section class="zaw-panel" aria-label="Activity timeline">
<div class="zaw-panel-head"><div><h3>Activity timeline</h3><p>Planned commitments and the conversations behind them.</p></div><nav aria-label="Activity view"><a href="${awTimeline?html}" aria-current="${(activityLayout!='agenda')?string('page','false')}">Timeline</a><a href="${awAgenda?html}" aria-current="${(activityLayout=='agenda')?string('page','false')}">Agenda</a></nav></div>
<form class="zaw-filters" action="${awBase?html}" method="get">
<#list awFilters?keys as key><#if !['activityType','activityStatus','assignedToUserId','searchText']?seq_contains(key)><input type="hidden" name="${key?html}" value="${awFilters[key]?html}" /></#if></#list>
<label>Search<input type="search" name="searchText" placeholder="Subject, notes or outcome" value="${searchText?html}" /></label>
<label>Type<select name="activityType"><option value="">All types</option><#list ['Call','Meeting','Email','Task','Note','FollowUp','WhatsApp','SMS','Demo','SiteVisit'] as type><option value="${type}"<#if (awFilters.activityType!'')==type> selected</#if>>${type}</option></#list></select></label>
<label>Status<select name="activityStatus"><option value="">All states</option><#list ['Scheduled','Overdue','Completed','Cancelled'] as state><option value="${state}"<#if activityStatus==state> selected</#if>>${state}</option></#list></select></label>
<label>Owner<select name="assignedToUserId"><option value="">All owners</option><#list activityOwners.candidates as owner><option value="${owner.userId?html}"<#if (awFilters.assignedToUserId!'')==owner.userId> selected</#if>>${(owner.userFullName!owner.username!owner.userId)?html}</option></#list></select></label>
<button type="submit">Apply filters</button><a href="${awBase?html}?period=all">Reset</a>
</form>
<p class="zaw-count" role="status">${activityListCount} matching activities · showing ${activityListPageRangeLow}–${activityListPageRangeHigh}</p>
<#if activityList?size==0><div class="zaw-empty"><h4>No activities match these filters</h4><p>Change the type, owner or status, or reset the filters to see all activity records.</p><a href="${awBase?html}?period=all">Clear filters</a></div></#if>
<#list [{'key':'planned','label':'Planned work'},{'key':'history','label':'Activity history'}] as group>
<#if awGroups[group.key]?has_content><h4 class="zaw-group">${group.label}</h4><div class="zaw-rows">
<#list awGroups[group.key] as row>
<a class="zaw-row" href="${row.url?html}" data-activity-id="${row.item.activityId?html}"><span class="zaw-type">${row.item.activityType?html}</span><span class="zaw-row-copy"><strong>${row.item.subject?html}</strong><small>${row.related?html}</small><span>${(row.item.outcome!'No outcome recorded')?html}<#if row.item.durationMinutes??> · ${row.item.durationMinutes} min</#if></span></span><span class="zaw-owner">${row.owner?html}<small>${row.date?html}</small></span><span class="zaw-state zaw-${row.state?lower_case}">${row.state?html}</span><span aria-hidden="true">→</span></a>
</#list></div></#if></#list>
<nav class="zaw-pagination" aria-label="Activity pages"><#if activityListPageIndex gt 0><a href="${awPrevious?html}">Previous</a></#if><span>Page ${activityListPageIndex+1} of ${activityListPageMaxIndex+1}</span><#if activityListPageIndex lt activityListPageMaxIndex><a href="${awNext?html}">Next</a></#if></nav>
</section></div>
