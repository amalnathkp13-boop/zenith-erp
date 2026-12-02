<section class="zfu-history" v-pre><h4>Follow-up history</h4>
<#if !followUpHistory?has_content><p>No earlier changes recorded.</p></#if>
<#list followUpHistory as event><article><strong>${event.action?html}</strong><time>${ec.l10n.format(event.eventDate,'dd MMM yyyy HH:mm')?html}</time><#if event.previousValue?has_content><p>From: ${event.previousValue?html}</p></#if><#if event.newValue?has_content><p>To: ${event.newValue?html}</p></#if><#if event.note?has_content><p>${event.note?html}</p></#if></article></#list>
</section>
