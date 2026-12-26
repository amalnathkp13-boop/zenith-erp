<aside class="p2s-card p2s-summary p2s-po-summary" data-po-summary data-currency="${(order.currencyUomId!'INR')?html}" v-pre>
    <h2>PO summary</h2>
    <dl><div><dt>Products</dt><dd data-po-count>${orderItems?size}</dd></div>
        <div><dt>Quantity</dt><dd data-po-total-qty>${poUnits?c}</dd></div>
        <div class="p2s-highlight"><dt>Estimated total</dt><dd data-po-grand-total>${poTotalDisplay?html}</dd></div></dl>
    <p>Final amount and tax are reconciled with the supplier invoice.</p>
    <#if modCanWrite && (order.statusId == 'OrderOpen' || poNextStatus??)>
    <form id="p2s-order-actions" method="post" action="${poPath}/updateOrder" <#if (poNextStatus!'') == 'OrderApproved'>data-approve-po</#if>>
        <input type="hidden" name="moquiSessionToken" value="${ec.web.sessionToken?html}">
        <input type="hidden" name="orderId" value="${orderId?html}">
        <#if poNextStatus??>
        <button type="submit" name="statusId" value="${poNextStatus?html}" class="p2s-button p2s-primary p2s-wide"
            <#if poNextStatus == 'OrderPlaced'>data-place-order</#if><#if !orderItems?has_content> disabled</#if>>
            <#if poNextStatus == 'OrderPlaced'>Save &amp; place purchase order<#else>Approve purchase order</#if>
        </button>
        </#if>
        <#if order.statusId == 'OrderOpen'>
            <button type="submit" name="draftAction" value="save" class="p2s-button p2s-wide" data-save-draft>Save draft</button>
            <p data-po-unsaved role="status" tabindex="-1" hidden>Save the edited lines before continuing.</p>
            <p>Saving or placing a purchase order does not add stock.</p>
        </#if>
    </form>
    <#elseif activeDelivery??>
        <#if activeDelivery.statusId?? && ["GrnPending","GrnPartial"]?seq_contains(activeDelivery.statusId)>
        <a class="p2s-button p2s-primary p2s-wide" href="${erpPath}Inventory/ReceiveInventory?orderId=${orderId?url('UTF-8')}&amp;grnId=${activeDelivery.grnId?url('UTF-8')}">Receive delivery</a>
        <#else><a class="p2s-button p2s-primary p2s-wide" href="${erpPath}Purchase/GoodsReceiptDetail?grnId=${activeDelivery.grnId?url('UTF-8')}">Continue GRN</a></#if>
    <#elseif modCanWrite && poCanCreateGrn && ["OrderApproved","OrderCompleted"]?seq_contains(order.statusId)>
    <form method="post" action="${poPath}/prepareDelivery">
        <input type="hidden" name="moquiSessionToken" value="${ec.web.sessionToken?html}">
        <input type="hidden" name="orderId" value="${orderId?html}">
        <label>Receipt date <input name="receiptDate" type="date" value="${ec.l10n.format(ec.user.nowTimestamp,'yyyy-MM-dd')?html}" required></label>
        <button class="p2s-button p2s-primary p2s-wide" type="submit">Create goods receipt</button>
    </form>
    </#if>
    <#if canCompletePo>
    <form method="post" action="${poPath}/updateOrder">
        <input type="hidden" name="moquiSessionToken" value="${ec.web.sessionToken?html}">
        <input type="hidden" name="orderId" value="${orderId?html}">
        <button type="submit" name="statusId" value="OrderCompleted" class="p2s-button p2s-wide" data-complete-po>Mark completed</button>
    </form>
    </#if>
    <#if canCancelPo>
    <form method="post" action="${poPath}/updateOrder">
        <input type="hidden" name="moquiSessionToken" value="${ec.web.sessionToken?html}">
        <input type="hidden" name="orderId" value="${orderId?html}">
        <button type="submit" name="statusId" value="OrderCancelled" class="p2s-danger" data-cancel-po>Cancel purchase order</button>
    </form>
    </#if>
    <#if poDeliveries?has_content><hr><h2>Linked goods receipts</h2>
        <ul><#list poDeliveries as delivery><li><a href="${erpPath}Purchase/GoodsReceiptDetail?grnId=${delivery.grnId?url('UTF-8')}">GRN #${delivery.grnId?html}</a>
            · ${({"GrnDraft":"Draft","GrnPending":"Ready to receive","GrnPartial":"Partially received","GrnReceived":"Received","GrnCancelled":"Cancelled"}[delivery.statusId!"GrnDraft"]!"Draft")?html}</li></#list></ul>
    </#if>
</aside>
