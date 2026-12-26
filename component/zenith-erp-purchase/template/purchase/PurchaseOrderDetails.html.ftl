<#assign open = modCanWrite && order.statusId == "OrderOpen">
<div class="p2s-card p2s-details" v-pre>
    <div><span>Supplier</span><strong>${((vendor.organizationName)!(vendor.firstName)!orderPart.vendorPartyId)?html}</strong>
        <small>Supplier ID: ${orderPart.vendorPartyId?html}</small></div>
    <div><span>Order date</span><strong>${ec.l10n.format(order.entryDate,'dd MMM yyyy')?html}</strong></div>
    <label><span>Expected delivery <small>(optional)</small></span>
        <input type="date" name="expectedDeliveryDate" form="p2s-order-actions" value="<#if orderPart.estimatedDeliveryDate??>${ec.l10n.format(orderPart.estimatedDeliveryDate,'yyyy-MM-dd')?html}</#if>"<#if !open> disabled</#if>>
    </label>
    <label><span>Reference / title</span>
        <input name="orderName" form="p2s-order-actions" value="${(order.orderName!'')?html}" maxlength="255"<#if !open> disabled</#if>>
    </label>
</div>
