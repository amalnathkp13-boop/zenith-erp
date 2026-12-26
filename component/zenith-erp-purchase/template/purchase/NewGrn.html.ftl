<div v-pre>
    <button class="p2s-button p2s-primary" type="button" data-p2s-open="p2s-new-grn">+ New GRN</button>
    <dialog id="p2s-new-grn" class="p2s-dialog p2s-create-po" aria-labelledby="p2s-new-grn-title">
        <button type="button" class="p2s-button p2s-close" data-p2s-close aria-label="Close">×</button>
        <h2 id="p2s-new-grn-title">New goods receipt</h2>
        <p>Select the purchase order for this delivery.</p>
<form id="CreateGrnForm" class="grn-create" method="post" action="${grnCreatePath}" v-pre>
    <input type="hidden" name="moquiSessionToken" value="${ec.web.sessionToken?html}"/>
    <#if receiptOrders?has_content>
    <div class="grn-create-fields">
        <label>Purchase order
            <select name="purchaseOrderId" required>
                <option value="">Choose a purchase order</option>
                <#list receiptOrders as order>
                <option value="${order.orderId?html}"<#if (purchaseOrderId!'') == order.orderId> selected</#if>>#${order.orderId?html}<#if (receiptSupplierNames[order.vendorPartyId]!'')?has_content> · ${receiptSupplierNames[order.vendorPartyId]?html}</#if></option>
                </#list>
            </select>
        </label>
        <label>Receipt date
            <input name="receiptDate" type="date" value="${defaultReceiptDate?html}" required/>
        </label>
    </div>
    <div class="p2s-actions">
        <button class="p2s-button" type="button" data-p2s-close>Cancel</button><button class="p2s-button p2s-primary" type="submit">Create GRN</button>
    </div>
    <#else>
    <p class="grn-note">Create a purchase order to record a delivery.</p>
    </#if>
</form>
    </dialog>
</div>
