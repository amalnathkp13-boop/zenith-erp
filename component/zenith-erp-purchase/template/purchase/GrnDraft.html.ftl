<form class="grn-editor p2s-grn-form" data-p2s-grn data-currency="${(access.order.currencyUomId!'INR')?html}" method="post" action="${purchasePath}GoodsReceiptDetail/saveDraft" v-pre>
    <input type="hidden" name="moquiSessionToken" value="${ec.web.sessionToken?html}"/>
    <input type="hidden" name="grnId" value="${grn.grnId?html}"/>
    <input type="hidden" name="draftVersion" value="${grn.lastUpdatedStamp.time?c}"/>
    <#-- Enter uses the first submit button of a form: it must only save the draft. -->
    <button type="submit" name="draftAction" value="save" hidden></button>
    <section class="p2s-card" aria-label="Delivery details">
        <div class="grn-input-pair">
            <label>Receipt date <input name="receiptDate" value="${ec.l10n.format(grn.receiptDate, 'yyyy-MM-dd')?html}" type="date" required/></label>
            <label>Receiving location
                <select name="facilityId" required>
                    <#if !grn.facilityId?has_content && locations?size != 1><option value="">Choose a location</option></#if>
                    <#list locations as location><option value="${location.facilityId?html}"<#if (grn.facilityId!'') == location.facilityId> selected</#if>>${(location.facilityName!location.facilityId)?html}</option></#list>
                </select>
            </label>
            <label>Supplier invoice number <small>Optional</small>
                <input name="vendorInvoiceNumber" value="${(grn.vendorInvoiceNumber!'')?html}" maxlength="50" placeholder="Enter invoice number"/>
            </label>
            <label>Supplier invoice date <small>Optional</small>
                <input name="supplierInvoiceDate" type="date" value="<#if grn.supplierInvoiceDate??>${ec.l10n.format(grn.supplierInvoiceDate, 'yyyy-MM-dd')?html}</#if>"/>
            </label>
            <#if vendorBills?has_content || grn.invoiceId?has_content>
            <label>Vendor bill <small>Optional</small>
                <select name="invoiceId">
                    <option value="">No linked bill</option>
                    <#list vendorBills as bill><option value="${bill.invoiceId?html}"<#if (grn.invoiceId!'') == bill.invoiceId> selected</#if>>${(bill.vendorInvoiceNumber!bill.invoiceId)?html}</option></#list>
                </select>
            </label>
            </#if>
        </div>
        <#if grn.invoiceDetailsUpdatedAt??><small>Updated ${ec.l10n.format(grn.invoiceDetailsUpdatedAt, 'dd MMM yyyy, h:mm a')?html}</small></#if>
    </section>
    <#if access.canSend!false><p class="p2s-info"><strong>Purchase order approved.</strong> Check delivery details and continue to Inventory Receiving. No stock will change yet.</p></#if>
    <div class="p2s-workspace p2s-grn-grid">
        <div>
    <section class="grn-editor-products p2s-card" aria-labelledby="grn-products-heading">
        <div class="grn-product-head">
            <div><h2 id="grn-products-heading" class="grn-heading">Items to receive</h2>
            <p>Delivery quantities and unit costs from the purchase order.</p></div>
            <button class="p2s-button" type="button" data-full-delivery>Use full pending qty</button>
        </div>
        <#if draftProducts?has_content>
        <div class="grn-entry-scroll">
            <table class="grn-entry-table">
                <thead><tr><th scope="col">Product</th><th scope="col">Pending on PO</th><th scope="col">Delivery qty</th><th scope="col">Unit cost <small>${grnCurrency?html}</small></th><th scope="col">Amount</th></tr></thead>
                <tbody><#list draftProducts as item>
                    <tr data-grn-line data-label="${item.label?html}" data-available="${item.available?c}">
                        <th scope="row">${item.label?html}<#if item.code?has_content><small>${item.code?html}</small></#if></th>
                        <td>${item.available?c}</td>
                        <td>
                            <input type="hidden" name="version_${item.seq?html}" value="${item.version?html}"/>
                            <input type="number" name="qty_${item.seq?html}" aria-label="Delivery quantity for ${item.label?html}" value="${item.qty?c}" step="0.000001" min="0" max="${item.available?c}" data-qty required/>
                            <input type="hidden" name="reason_${item.seq?html}" value="${(item.reason!'')?html}" data-reason/>
                            <input type="hidden" name="note_${item.seq?html}" value="${(item.note!'')?html}" data-note/>
                            <button type="button" data-edit-shortage hidden></button>
                        </td>
                        <td><input type="number" name="cost_${item.seq?html}" aria-label="Unit cost ${grnCurrency?html} for ${item.label?html}" value="<#if item.cost??>${item.cost?c}</#if>" step="0.000001" min="0" data-cost/></td>
                        <td data-line-total class="p2s-amount"></td>
                    </tr>
                </#list></tbody>
            </table>
        </div>
        <footer class="p2s-panel-foot"><span>Enter 0 to skip an item. Reduced quantities require a reason and remain pending on the PO.</span><span data-grn-count>${draftProducts?size} products</span></footer>
        <#else><p class="grn-note">Add products to the purchase order to prepare a delivery.</p></#if>
    </section>
    <details class="p2s-card p2s-charges">
        <summary>Advanced charges (optional)</summary>
        <div class="grn-charge-fields">
            <label>Freight <input name="freightAmount" data-charge type="number" min="0" step="0.01" value="${(grn.freightAmount!0)?c}"/></label>
            <label>Insurance <input name="insuranceAmount" data-charge type="number" min="0" step="0.01" value="${(grn.insuranceAmount!0)?c}"/></label>
            <label>Customs duty <input name="customsDutyAmount" data-charge type="number" min="0" step="0.01" value="${(grn.customsDutyAmount!0)?c}"/></label>
            <label>Other landed charges <input name="otherChargesAmount" data-charge type="number" min="0" step="0.01" value="${(grn.otherChargesAmount!0)?c}"/></label>
        </div>
    </details>
        </div>
        <aside class="p2s-card p2s-summary">
            <h2>GRN summary</h2>
            <dl>
                <div><dt>Delivery quantity</dt><dd data-grn-quantity></dd></div>
                <div><dt>Items total</dt><dd data-grn-total></dd></div>
                <div><dt>Advanced charges</dt><dd data-grn-charges></dd></div>
                <div class="p2s-highlight"><dt>Estimated receipt value</dt><dd data-grn-value></dd></div>
            </dl>
            <p>Charges and unit costs are recorded for the GRN. The final invoice remains separate.</p>
            <#if draftProducts?has_content>
                <#if access.canSend!false>
                    <button class="p2s-button p2s-primary p2s-wide" type="submit" name="draftAction" value="send">Save &amp; continue to receiving</button>
                <#elseif access.approvalAction?has_content>
                    <button class="p2s-button p2s-primary p2s-wide" type="submit" name="draftAction" value="${access.approvalAction?html}"><#if access.approvalAction == 'placePo'>Save &amp; place purchase order<#else>Save &amp; approve purchase order</#if></button>
                <#else><a class="p2s-button p2s-wide" href="${purchasePath}EditPurchaseOrder?orderId=${grn.purchaseOrderId?url('UTF-8')}">Review purchase order</a></#if>
                <button type="submit" class="p2s-button p2s-wide" name="draftAction" value="save">Save draft</button>
                <p>Stock changes after the goods are confirmed in Inventory Receiving.</p>
            </#if>
            <button type="submit" class="p2s-danger" formaction="${purchasePath}GoodsReceiptDetail/cancelGrn" formnovalidate data-cancel-grn>Cancel delivery</button>
        </aside>
    </div>
    <dialog class="p2s-dialog" data-grn-dialog aria-labelledby="grn-shortage-title">
        <h2 id="grn-shortage-title">Reason for reduced delivery</h2>
        <p data-shortage-context></p>
        <label>Reason
            <select data-shortage-reason>
                <option value="">Choose a reason</option>
                <#list shortageReasons.entrySet() as reasonEntry><option value="${reasonEntry.getKey()?html}">${reasonEntry.getValue()?html}</option></#list>
            </select>
        </label>
        <label>Notes <textarea data-shortage-note maxlength="255"></textarea></label>
        <p role="alert" data-dialog-error></p>
        <div class="p2s-actions"><button class="p2s-button" type="button" data-dismiss>Cancel</button><button class="p2s-button p2s-primary" type="button" data-save-shortage>Save reason</button></div>
    </dialog>
    <span hidden data-p2s-end></span>
</form>
