<div v-pre>
<header><div><p>ACTIVITY DETAILS</p><h3>${awSelected.subject?html}</h3></div><a href="${awClose?html}" data-zaw-close aria-label="Close activity details">×</a></header>
<p>${awSelected.activityType?html} · ${(awSelected.statusId!'Completed')?html}</p>
<#if awError?has_content><p role="alert" class="zaw-error">${awError?html}</p></#if>
<dl><dt>When</dt><dd>${ec.l10n.format(awSelected.dueDate!awSelected.activityDate,'dd MMM yyyy HH:mm')?html}</dd><dt>Outcome</dt><dd>${(awSelected.outcome!'Pending')?html}</dd><dt>Notes</dt><dd class="zaw-notes">${(awSelected.description!'No notes')?html}</dd></dl>
<nav aria-label="Related records">
<#if awSelected.leadId?has_content><a href="${awRoot?html}EditLead?leadId=${awSelected.leadId?url('UTF-8')}">Open related lead</a></#if>
<#if awSelected.salesOpportunityId?has_content><a href="${awRoot?html}EditOpportunity?salesOpportunityId=${awSelected.salesOpportunityId?url('UTF-8')}">Open related opportunity</a></#if>
<#if awSelected.contactPartyId?has_content><a href="${awRoot?html}ContactDetail?partyId=${awSelected.contactPartyId?url('UTF-8')}">Open related contact</a></#if>
<a href="${awRoot?html}ActivityDetail?activityId=${awSelected.activityId?url('UTF-8')}">Full record and audit history</a>
</nav>
<h4>Change history</h4><#if !awHistory?has_content><p>No changes recorded.</p></#if>
<#list awHistory as event><article class="zaw-audit"><strong>${event.action?html}</strong><small>${ec.l10n.format(event.eventDate,'dd MMM yyyy HH:mm')?html}</small><p>${(event.note!'')?html}</p></article></#list>
</div>
