<link rel="stylesheet" href="/zenithstatic/css/crm-contacts.css?v=1" />
<img alt="" hidden src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==" onload="if(!window.zcwLoaded){window.zcwLoaded=true;var s=document.createElement('script');s.src='/zenithstatic/js/crm-contacts.js?v=1';document.head.appendChild(s)}else{window.zcwRefresh&amp;&amp;window.zcwRefresh()}" />
<div v-pre>
<header class="zcw-heading"><div><p class="zcw-eyebrow">CRM / ADDRESS BOOK</p><h2>Contacts</h2><p>People and companies shared across your customer relationships.</p></div><#if cwCanWrite><nav><a href="${cwBase?html}?contactDrawer=import">Import CSV</a><a href="${cwBase?html}?contactDrawer=create" class="zcw-primary">Add contact</a></nav></#if></header>
<#if cwError?has_content><p class="zcw-error" role="alert">${cwError?html}</p></#if>
<div class="zcw-summary"><#list [{'key':'people','label':'People'},{'key':'companies','label':'Companies'},{'key':'customers','label':'Customers'},{'key':'prospects','label':'Prospects'}] as metric><article><span>${metric.label}</span><strong>${cwCounts[metric.key]}</strong><small>Current organization</small></article></#list></div>
<section class="zcw-panel" aria-label="Contact directory">
<form method="get" action="${cwBase?html}" class="zcw-filters">
<label>Directory<select name="contactTab"><#list [{'id':'all','name':'All contacts'},{'id':'people','name':'People'},{'id':'companies','name':'Companies'}] as tab><option value="${tab.id}"<#if contactTab==tab.id> selected</#if>>${tab.name}</option></#list></select></label>
<label class="zcw-search">Search<input id="zcw-search" type="search" name="searchText" value="${searchText?html}" placeholder="Name, company, email or phone" maxlength="120" /></label>
<label>Type<select name="contactKind"><option value="">All types</option><#list ['Customer','Prospect','Partner','Unclassified'] as kind><option value="${kind}"<#if contactKind==kind> selected</#if>>${kind}</option></#list></select></label>
<label>Sort<select name="contactSort"><option value="az"<#if contactSort=='az'> selected</#if>>Name A–Z</option><option value="recent"<#if contactSort=='recent'> selected</#if>>Recently updated</option></select></label>
<button type="submit">Apply</button></form>
<div class="zcw-results"><span role="status">${cwCount} contacts found</span><#if crmCanExport><a href="${cwExport?html}">Export CSV</a></#if></div>
<#if cwCount==0><div class="zcw-empty"><h3><#if cwTotal==0>Your shared address book starts here<#else>No contacts match these filters</#if></h3><p><#if cwTotal==0>Add a person or company once, then reuse their identity across CRM.<#else>Try another name, type or directory selection.</#if></p><#if cwTotal==0 && cwCanWrite><a href="${cwBase?html}?contactDrawer=create" class="zcw-primary">Add contact</a><#elseif cwTotal gt 0><a href="${cwBase?html}">Clear filters</a></#if></div>
<#else><div class="zcw-list"><#list cwRows as row><a class="zcw-row" data-party-id="${row.partyId?html}" href="${row.url?html}"><span class="zcw-avatar" aria-hidden="true">${row.initials?html}</span><span class="zcw-name"><strong>${row.name?html}</strong><small>${(row.company?has_content)?then(row.company,(row.partyTypeEnumId=='PtyPerson')?then('Person','Company'))?html}</small></span><span class="zcw-methods"><span>${row.email?has_content?then(row.email,'No email')?html}</span><small>${row.phone?has_content?then(row.phone,'No phone')?html}</small></span><span class="zcw-kind zcw-${row.kind?lower_case}">${row.kind?html}</span><span aria-hidden="true">→</span></a></#list></div>
<nav class="zcw-pages" aria-label="Contact pages"><#if cwPage gt 0><a href="${cwPrevious?html}">Previous</a></#if><span>Page ${cwPage+1} of ${cwLast+1}</span><#if cwPage lt cwLast><a href="${cwNext?html}">Next</a></#if></nav></#if>
</section>
<#if cwSelected?? && !cwEdit && !cwCreate && !cwImport>
<aside class="zcw-drawer" id="CrmContactDetail" role="dialog" aria-modal="true" aria-label="Contact profile">
<header><h3>${cwSelected.name?html}</h3><a href="${cwClose?html}" data-zcw-close aria-label="Close contact profile">×</a></header><p>${cwSelected.kind?html} · ${(cwSelected.partyTypeEnumId=='PtyPerson')?then('Person','Company')}</p>
<dl><dt>Email</dt><dd>${cwSelected.email?has_content?then(cwSelected.email,'Not provided')?html}</dd><dt>Phone</dt><dd>${cwSelected.phone?has_content?then(cwSelected.phone,'Not provided')?html}</dd></dl>
<#if cwSelected.companyPartyId?has_content><a href="${cwBase?html}?selectedContactId=${cwSelected.companyPartyId?url('UTF-8')}">Company · ${cwSelected.company?html}</a></#if>
<#if cwCanWrite><a class="zcw-primary" href="${cwSelected.url?html}&amp;contactDrawer=edit">Edit contact</a></#if>
<#if cwRelatedAllowed.leads><h4>Related leads (${cwRelated.leads?size})</h4><#if !cwRelated.leads?has_content><p>No linked leads.</p></#if><#list cwRelated.leads as item><a href="${cwRoot?html}EditLead?leadId=${item.leadId?url('UTF-8')}">${((item.firstName!'')+' '+(item.lastName!''))?html}</a></#list></#if>
<#if cwRelatedAllowed.opportunities><h4>Opportunities (${cwRelated.opportunities?size})</h4><#if !cwRelated.opportunities?has_content><p>No linked opportunities.</p></#if><#list cwRelated.opportunities as item><a href="${cwRoot?html}EditOpportunity?salesOpportunityId=${item.salesOpportunityId?url('UTF-8')}">${item.opportunityName?html}</a></#list></#if>
<#if cwRelatedAllowed.activities><h4>Recent activity (${cwRelated.activities?size})</h4><#if !cwRelated.activities?has_content><p>No linked activities.</p></#if><#list cwRelated.activities[0..*10] as item><a href="${cwRoot?html}ActivityDetail?activityId=${item.activityId?url('UTF-8')}">${item.subject?html}</a></#list></#if>
</aside></#if>
</div>
