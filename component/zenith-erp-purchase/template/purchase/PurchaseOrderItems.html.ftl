<#assign editable = modCanWrite && order.statusId == "OrderOpen">
<#macro itemRow seq productId label code expected itemQty price received pending total>
<#assign formId="po-line-"+seq>
<tr class="p2s-po-line" data-p2s-po-line data-seq="${seq?html}" data-product="${productId?html}">
    <th scope="row"><span data-po-label>${label?html}</span><small data-po-code><#if code?has_content>Code: ${code?html}</#if><#if expected?has_content> · Expected ${expected?html}</#if></small></th>
    <#if editable>
    <td><input form="${formId?html}" data-po-qty name="quantity" type="number" min="0.000001" step="0.000001" value="${itemQty?c}" aria-label="Quantity for ${label?html}" required></td>
    <td><input form="${formId?html}" data-po-cost name="unitAmount" type="number" min="0" step="0.000001" value="${price?c}" aria-label="Purchase price for ${label?html}" required></td>
    <td class="p2s-amount" data-po-line-total>${total?html}</td>
    <td class="p2s-save-line">
        <form id="${formId?html}" method="post" action="${poPath}/updateItem">
            <input type="hidden" name="moquiSessionToken" value="${ec.web.sessionToken?html}">
            <input type="hidden" name="orderId" value="${orderId?html}">
            <input type="hidden" name="orderItemSeqId" value="${seq?html}">
            <input type="hidden" name="otherLinesJson">
            <button type="submit" class="p2s-button p2s-small" data-save-line hidden>Save</button>
            <button type="submit" class="p2s-button p2s-remove" data-remove-po-line formaction="${poPath}/deleteItem" formnovalidate aria-label="Remove ${label?html}">×</button>
        </form>
    </td>
    <#else>
    <td>${itemQty?c}</td><td>${poPrices[seq].unit?html}</td><td class="p2s-amount">${total?html}</td>
    <td>${received?c}</td><td>${pending?c}</td>
    </#if>
</tr>
</#macro>
<div class="p2s-order-items" v-pre>
    <header class="p2s-panel-head"><h2>Order items</h2><span data-po-count-label>${orderItems?size} products</span></header>
    <div class="receiving-table-scroll">
        <table class="p2s-table">
            <thead><tr><th>Product</th><th>Qty</th><th>Purchase price (${poCurrencyLabel?html})</th><th class="p2s-amount">Amount</th><#if editable><th aria-label="Actions"></th><#else><th>Received</th><th>Pending</th></#if></tr></thead>
            <tbody data-po-lines>
            <#list orderItems as item>
                <#assign seq=item.orderItemSeqId, itemQty=item.quantity!0, received=poReceived.receivedByItem[seq]!0, pending=[0,itemQty-(item.quantityCancelled!0)-received]?max>
                <@itemRow seq=seq productId=(item.productId!'') label=(item.itemDescription!item.productId!"Item") code=(poProductCodes[item.productId!'']!item.productId!'')
                    expected=((item.requiredByDate??)?then(ec.l10n.format(item.requiredByDate!ec.user.nowTimestamp,'dd MMM yyyy'),''))
                    itemQty=itemQty price=(item.unitAmount!0) received=received pending=pending total=poPrices[seq].total/>
            <#else><tr data-po-empty><td colspan="<#if editable>5<#else>6</#if>">No products added. Select products from the grid above.</td></tr></#list>
            </tbody>
        </table>
    </div>
    <footer class="p2s-panel-foot"><span><#if editable>Edit quantities and prices directly in the table.<#else>Receiving quantities are updated from Inventory.</#if></span><span data-po-units>${poUnits?c} units</span></footer>
    <#if editable>
    <template data-po-row-template><@itemRow seq="inline" productId="" label="" code="" expected="" itemQty=0 price=0 received=0 pending=0 total=""/></template>
    </#if>
</div>
