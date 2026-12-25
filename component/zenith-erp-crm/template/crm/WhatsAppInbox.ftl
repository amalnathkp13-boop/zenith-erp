<#assign waRoot=(sri.getRenderMode()=='qvt' || ec.web.request.requestURI?starts_with('/qapps/'))?then('/qapps','/apps')+'/zenith/Crm/'>
<#assign waConnected=((waAccount.isActive)!'N')=='Y'>
<#assign waFiltered=(searchText!'')?has_content || (statusId!'')?has_content>
<div v-pre>
<#if !waConnected && !waTotal>
<section class="zcrm-start"><span class="zcrm-start-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.4 8.4 0 0 1-12.3 7.4L3.5 20.5l1.6-5A8.4 8.4 0 1 1 21 11.5z"/><path d="M9 9.8c.3 2.4 2.6 4.7 5 5l1.2-1.4-1.9-1-0.8.7a5 5 0 0 1-1.7-1.7l.7-.8-1-1.9z"/></svg></span>
<h4>Connect your WhatsApp number</h4><p>Customer messages will show up here, and your team can answer them from one place.</p><a class="zcrm-btn zcrm-btn-primary" href="${waRoot}WhatsAppSettings">Set up WhatsApp</a></section>
<#else>
<#if !waConnected><div class="zcrm-notice"><span>WhatsApp is not connected, so new messages will not arrive.</span><a href="${waRoot}WhatsAppSettings">Set up WhatsApp</a></div></#if>
<div class="zcrm-metrics zcrm-reference-metrics">
<article class="zcrm-metric"><h4>Open conversations</h4><strong>${openCount}</strong></article>
<article class="zcrm-metric"><h4>Unread conversations</h4><strong>${unreadCount}</strong></article>
<article class="zcrm-metric"><h4>Connected number</h4><strong>${waConnected?then(waAccount.displayPhone!'Connected','Not connected')?html}</strong></article>
</div>
<section class="zcrm-card" aria-label="Shared inbox">
<div class="zcrm-cardhead"><div class="zcrm-bar-view"><h3>Shared inbox</h3><small role="status">${waConversationsCount!0} conversation${((waConversationsCount!0)==1)?then('','s')}</small></div><div class="zcrm-tools"><#if waFiltered><a href="${waRoot}WhatsApp">Clear filters</a></#if></div></div>
<form method="get" role="search" action="${waRoot}WhatsApp" class="zcrm-bar"><div class="zcrm-bar-main">
<input id="wa-contact-search" type="search" name="searchText" maxlength="100" aria-label="Search conversations" placeholder="Search by name or phone number" value="${(searchText!'')?html}"/>
<select name="statusId" aria-label="Status" onchange="this.form.requestSubmit()"><option value="">All statuses</option><#list ['Open','Pending','Resolved'] as state><option value="${state}"<#if (statusId!'')==state> selected</#if>>${state}</option></#list></select>
<button type="submit">Search</button></div></form>
<#assign waPage=waRoot+'WhatsApp?searchText='+(searchText!'')?url('UTF-8')+'&statusId='+(statusId!'')?url('UTF-8')+'&pageSize='+(waConversationsPageSize!20)?c+'&pageIndex=' waFirst=waPage+'0'>
<#if !waConversations?has_content><div class="zcrm-empty"><p><#if (waConversationsPageIndex!0) gt 0>There are no conversations on this page. <a href="${waFirst?html}">Go to the first page</a><#elseif waFiltered>No conversations match. Try another name or status.<#else>No conversations yet. They show up here when a customer writes to you.</#if></p></div>
<#else><div class="zcrm-rows"><#list waConversations as item><#assign person=waContacts[item.waContactId!'']!{}><#assign name=(person.displayName!'')?has_content?then(person.displayName!'',person.phoneNumber!'Unknown contact')>
<a class="zcrm-row" href="${waRoot}WhatsAppConversation?conversationId=${item.conversationId?url('UTF-8')}"><span class="zcrm-avatar" aria-hidden="true">${name?replace('[^\\p{L}\\p{N} ]','','r')?trim?left_pad(1,'?')?substring(0,1)?upper_case?html}</span>
<span class="zcrm-row-main"><strong>${name?html}</strong><small>${(person.phoneNumber!'')?html}</small></span>
<span class="zcrm-row-side">${(waOwners[item.assignedToUserId!'']!'Unassigned')?html}<small><#if item.lastMessageAt??>${ec.l10n.format(item.lastMessageAt,'dd MMM yyyy, HH:mm')?html}</#if></small></span>
<span class="zcrm-pill zcrm-pill-${(item.statusId!'Open')?lower_case?html}">${(item.statusId!'Open')?html}</span>
<span class="zcrm-row-count"><#if (item.unreadCount!0) gt 0><b>${item.unreadCount}<span class="zcrm-sr"> unread</span></b></#if></span></a></#list></div>
<#if (waConversationsPageMaxIndex!0) gt 0>
<nav class="zcrm-pages" aria-label="Conversation pages"><#if waConversationsPageIndex gt 0><a href="${(waPage+(waConversationsPageIndex-1)?c)?html}">Previous</a></#if><span>Page ${waConversationsPageIndex+1} of ${waConversationsPageMaxIndex+1}</span><#if waConversationsPageIndex lt waConversationsPageMaxIndex><a href="${(waPage+(waConversationsPageIndex+1)?c)?html}">Next</a></#if></nav></#if></#if>
</section></#if>
</div>
