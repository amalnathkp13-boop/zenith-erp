<#assign stages = ["Purchase order","Place / approve","Goods receipt","Inventory receiving"]>
<#assign hints = ["Add products & save","Supplier order approval","Prepare delivery","Review & add stock"]>
<ol class="p2s-progress" aria-label="Purchase to stock progress" v-pre>
    <#list stages as stage>
    <li<#if purchaseStage == stage?index + 1> aria-current="step"</#if><#if purchaseStage gt stage?index + 1> class="p2s-done"</#if>>
        <span aria-hidden="true"><#if purchaseStage gt stage?index + 1>✓<#else>${stage?index + 1}</#if></span>
        <div><strong>${stage?html}</strong><small>${hints[stage?index]?html}</small></div>
        <#if stage?has_next><b aria-hidden="true">›</b></#if>
    </li>
    </#list>
</ol>
