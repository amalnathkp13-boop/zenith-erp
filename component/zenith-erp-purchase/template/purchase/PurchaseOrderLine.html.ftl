<form id="AddItemForm" method="post" action="${poPath}/addItem" data-quote-url="${poPath}/quoteLinePrice" data-add-url="${poPath}/addItemInline" v-pre>
    <input type="hidden" name="moquiSessionToken" value="${ec.web.sessionToken?html}"/>
    <input type="hidden" name="orderId" value="${orderId?html}"/>
    <input type="hidden" name="useCatalogPrice" value="true"/>
    <fieldset class="zpe-form p2s-picker" data-purchase-modal="true" data-currency="${(order.currencyUomId!'INR')?html}">
        <section class="zpe-catalog">
            <label for="po-product-picker" class="sr-only">Find a product</label>
            <select name="productId" id="po-product-picker" class="zpe-source" required>
                <option value="">Choose a product</option>
                <#list poProducts as product>
                    <option value="${product.productId?html}" data-name="${(product.productName!product.productId)?html}" data-code="${(product.pseudoId!'')?html}" data-variant-parent="${(poVariantParents[product.productId]!'')?html}"<#if product.purchasePrice?? && order.currencyUomId == (companyCurrency!'INR')> data-buying-price="${product.purchasePrice?c}"</#if>>${(product.productName!product.productId)?html}<#if product.pseudoId?has_content> · ${product.pseudoId?html}</#if></option>
                </#list>
            </select>
            <div class="zpe-picker"></div>
        </section>
        <dialog class="p2s-dialog zpe-entry p2s-product-dialog" data-purchase-product-dialog aria-labelledby="p2s-add-title">
            <button class="p2s-button p2s-close" type="button" data-close-product aria-label="Close">×</button>
            <h2 id="p2s-add-title">Add product</h2>
            <p data-selected-name></p>
            <div class="p2s-modal-fields">
                <label>Quantity<input name="quantity" type="number" min="0.000001" step="0.000001" value="1" required/></label>
                <label>Purchase price per unit (${poCurrencyLabel?html})<input name="unitAmount" type="number" min="0" step="any" aria-describedby="po-price-status"/></label>
            </div>
            <p id="po-price-status" class="sr-only" role="status">Purchase price fills automatically.</p>
            <details class="zpe-options"><summary>More options</summary>
                <label>Expected delivery date<input name="requiredByDate" type="date"/></label>
            </details>
            <p class="p2s-modal-total"><span>Amount</span><strong data-add-line-total></strong></p>
            <p class="p2s-error" data-po-add-error role="alert" hidden></p>
            <div class="p2s-actions"><button class="p2s-button" type="button" data-close-product>Cancel</button>
            <button class="p2s-button p2s-primary" type="submit">Add to order</button></div>
        </dialog>
        <div class="p2s-toast" role="status" data-po-add-status hidden></div>
        <span hidden data-product-entry-end></span>
    </fieldset>
</form>
