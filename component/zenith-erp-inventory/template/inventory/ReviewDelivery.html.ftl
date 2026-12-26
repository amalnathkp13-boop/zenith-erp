<#assign expected=0 received=0 pending=0>
<#list deliveryRows as item><#assign expected+=item.expected received+=item.before><#if item.available gt 0><#assign pending+=1></#if></#list>
<div class="p2s-receiving" v-pre>
    <div class="p2s-facts">
        <div><span>Status</span><strong>${({"GrnDraft":"Draft","GrnPending":"Ready to receive","GrnPartial":"Partially received","GrnReceived":"Received","GrnCancelled":"Cancelled"}[(grn.statusId!'')]!"Draft")?html}</strong></div>
        <div><span>Invoice date</span><strong><#if grn.supplierInvoiceDate??>${ec.l10n.format(grn.supplierInvoiceDate,'dd MMM yyyy')?html}<#else>—</#if></strong></div>
        <div><span>Invoice details updated</span><strong><#if grn.invoiceDetailsUpdatedAt??>${ec.l10n.format(grn.invoiceDetailsUpdatedAt,'dd MMM yyyy, h:mm a')?html}<#else>—</#if></strong></div>
        <a class="p2s-button" href="${deliveryPath}Purchase/GoodsReceiptDetail?grnId=${grnId?url('UTF-8')}">View GRN / invoice details</a>
    </div>
    <#if canEditDeliveryInvoice>
    <details class="p2s-card p2s-invoice-edit">
        <summary><#if grn.vendorInvoiceNumber?has_content || grn.supplierInvoiceDate??>Edit invoice details<#else>Add invoice details</#if></summary>
        <form method="post" action="${deliveryPath}Inventory/ReceiveInventory/saveInvoiceDetails">
            <input type="hidden" name="moquiSessionToken" value="${ec.web.sessionToken?html}">
            <input type="hidden" name="orderId" value="${orderId?html}">
            <input type="hidden" name="grnId" value="${grnId?html}">
            <label>Supplier invoice number <input name="vendorInvoiceNumber" maxlength="50" value="${(grn.vendorInvoiceNumber!'')?html}"></label>
            <label>Supplier invoice date <input name="supplierInvoiceDate" type="date" value="<#if grn.supplierInvoiceDate??>${ec.l10n.format(grn.supplierInvoiceDate,'yyyy-MM-dd')?html}</#if>"></label>
            <button class="p2s-button p2s-primary" type="submit">Save invoice details</button>
        </form>
    </details>
    </#if>
    <form class="p2s-workspace" data-p2s-receiving data-location="${(grnDestination!'')?html}" method="post" action="${deliveryPath}Inventory/ReceiveInventory/confirmDelivery">
        <input type="hidden" name="moquiSessionToken" value="${ec.web.sessionToken?html}">
        <input type="hidden" name="orderId" value="${orderId?html}">
        <input type="hidden" name="grnId" value="${grnId?html}">
        <input type="hidden" name="requestKey" value="${receiptRequestKey?html}">
        <input type="hidden" name="reviewJson">
        <section class="p2s-card p2s-receive-items">
            <div class="p2s-panel-head"><div><h2>Items to receive</h2><p>Review what arrived and record shortages before confirming stock.</p></div>
                <#if canConfirmDelivery && pending gt 0><button class="p2s-button" type="button" data-review-all>Review all pending</button></#if>
            </div>
            <div class="receiving-table-scroll">
                <table class="p2s-table">
                    <thead><tr><th>#</th><th>Product</th><th>Expected</th><th>Already received</th><th>Available to receive</th><th>Receiving now</th><th>Review</th></tr></thead>
                    <tbody>
                    <#list deliveryRows as item>
                    <tr data-review-line data-seq="${item.seq?html}" data-label="${item.name?html}" data-before="${item.before?c}"
                        data-available="${item.available?c}" data-batch="${item.batch?c}" data-serial="${item.serial?c}">
                        <td>${item.seq?html}</td><th scope="row">${item.name?html}<small>${item.code?html}</small></th>
                        <td>${item.expected?c}</td><td>${item.before?c}</td><td>${item.available?c}</td>
                        <td data-reviewed-qty>—</td>
                        <td><#if item.available == 0><span class="receiving-status approved">Completed</span>
                            <#elseif canConfirmDelivery><button type="button" data-review class="p2s-button p2s-primary p2s-review-button"><span aria-hidden="true">↪</span> <span data-review-label>Review goods</span></button><small data-shortfall></small>
                            <#else>View only</#if></td>
                    </tr>
                    <#else><tr><td colspan="7">No delivery products are available.</td></tr></#list>
                    </tbody>
                </table>
            </div>
        </section>
        <aside class="p2s-card p2s-summary">
            <h2>Receiving summary</h2>
            <dl><div><dt>Expected quantity</dt><dd>${expected?c}</dd></div>
                <div><dt>Already received</dt><dd>${received?c}</dd></div>
                <div class="p2s-highlight"><dt>Stock to add now</dt><dd data-stock-to-add>0</dd></div>
                <div><dt>Pending after confirmation</dt><dd data-pending-after>${(expected-received)?c}</dd></div></dl>
            <p>${(grnDestination!'')?html}</p>
            <#if canConfirmDelivery && pending gt 0>
            <p data-review-count role="status">0 of ${pending?c} pending products reviewed</p>
            <button class="p2s-button p2s-primary" type="button" data-confirm-review disabled>Confirm receiving &amp; add stock</button>
            <#elseif (grn.statusId!'') == 'GrnReceived'><p>This delivery is fully received.</p></#if>
        </aside>
        <#if canConfirmDelivery && pending gt 0>
        <dialog class="p2s-dialog" data-review-dialog aria-labelledby="p2s-review-title">
            <h2 id="p2s-review-title">Review goods</h2><p data-review-product></p>
            <label>Actual quantity accepted <input data-actual type="number" min="0" step="0.000001"></label>
            <p>Enter 0 if none were accepted. Exclude damaged or rejected goods from the accepted quantity.</p>
            <div data-review-shortage hidden>
                <strong data-review-missing></strong>
                <label>Reason for shortage <select data-review-reason><option value="">Choose a reason</option>
                    <#list shortageReasons.entrySet() as reasonEntry><option value="${reasonEntry.getKey()?html}">${reasonEntry.getValue()?html}</option></#list>
                </select></label>
                <label>Notes <textarea data-review-note maxlength="255"></textarea></label>
            </div>
            <div data-review-serials hidden><label>Serial numbers
                <textarea data-serial-numbers rows="4" maxlength="101000" aria-describedby="grn-serial-help"></textarea>
                <small id="grn-serial-help">Enter one serial number per accepted unit, one per line.</small>
            </label></div>
            <details data-tracking><summary>Batch and expiry details</summary>
                <label>Batch / lot number <input data-tracking-field="batchNumber" maxlength="80"></label>
                <div class="grn-input-pair">
                    <label>Manufacturing date <input data-tracking-field="manufacturingDate" type="date"></label>
                    <label>Expiry date <input data-tracking-field="expiryDate" type="date"></label>
                </div>
                <label>Batch MRP <input data-tracking-field="mrpAmount" type="number" min="0" step="0.01"></label>
            </details>
            <p role="alert" data-dialog-error></p>
            <div class="p2s-actions"><button class="p2s-button" type="button" data-dismiss>Cancel</button><button class="p2s-button p2s-primary" type="button" data-save-review>Save review</button></div>
        </dialog>
        <dialog class="p2s-dialog" data-confirm-dialog aria-labelledby="p2s-confirm-title">
            <h2 id="p2s-confirm-title">Confirm receiving</h2><p data-confirm-text></p>
            <div class="p2s-actions"><button class="p2s-button" type="button" data-dismiss>Go back</button><button class="p2s-button p2s-primary" type="submit" data-post>Confirm</button></div>
        </dialog>
        </#if>
    <span hidden data-p2s-end></span>
</form>
    <#if deliveryHistory?has_content>
    <section class="p2s-card p2s-history">
        <h2>Receiving history</h2>
        <#list deliveryHistory as event>
        <article><#assign units=0><#list event.lines as line><#assign units+=line.actual></#list>
            <strong><#if units gt 0>Stock added · ${units?c} units<#else>Shortage recorded · no stock added</#if></strong>
            <time>${ec.l10n.format(event.date,'dd MMM yyyy, h:mm a')?html}</time>
            <ul><#list event.lines as line><li>${line.name?html} · Accepted ${line.actual?c} of ${line.expected?c}
                <#if line.shortfall gt 0> · Short ${line.shortfall?c} · ${line.reason?html}<#if line.note?has_content> · ${line.note?html}</#if></#if></li></#list></ul>
        </article>
        </#list>
    </section>
    </#if>
</div>
