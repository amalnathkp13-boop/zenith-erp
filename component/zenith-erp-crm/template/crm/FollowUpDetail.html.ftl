<div class="zfu-detail" v-pre>
<a class="zfu-close" href="${followUpLinks.close?html}" aria-label="Close follow-up">×</a>
<p class="zfu-eyebrow">LEAD FOLLOW-UP</p>
<h3 id="zfu-drawer-title"><#if drawer=='schedule'>Schedule follow-up<#else>${selectedFollowUp.subject?html}</#if></h3>
<#if followUpError?has_content><div class="zfu-error" role="alert">${followUpError?html}</div></#if>
<p>Dates and times use ${followUpTimezone?html}.</p>
<#if drawer!='schedule' && selectedFollowUp??>
    <div class="zfu-detail-summary"><strong>${selectedFollowUp.activityType?html} · ${(selectedFollowUp.priority!'Normal')?html}</strong><p>${ec.l10n.format(selectedFollowUp.dueDate,'dd MMM yyyy HH:mm')?html} · ${selectedFollowUp.statusId?html}</p><p>${(selectedFollowUp.description!'No notes')?html}</p></div>
    <dl><dt>Lead</dt><dd><#if canOpenLead><a href="${followUpLeadUrl?html}">${([selectedFollowUp.leadFirstName!'',selectedFollowUp.leadLastName!'']?join(' '))?trim?html}</a><#else>${(selectedFollowUp.leadFirstName!'')?html}</#if></dd><dt>Company</dt><dd>${(selectedFollowUp.companyName!'—')?html}</dd><dt>Owner</dt><dd>${(selectedFollowUp.assigneeName!selectedFollowUp.assigneeUsername!'Unassigned')?html}</dd><#if selectedFollowUp.outcome?has_content><dt>Result</dt><dd>${selectedFollowUp.outcome?html}</dd></#if></dl>
    <#if !followUpMayEdit><p class="zfu-tip"><#if selectedFollowUp.statusId=='Completed'>This follow-up is completed. Its result and history are retained.<#else>Only the assigned owner or a sales manager with write access can change this follow-up.</#if></p></#if>
</#if>
</div>
