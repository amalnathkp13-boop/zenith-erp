<form id="CreateProductForm" class="pe-create" method="post" action="${sri.buildUrl('createProduct').url?html}" data-pe-save="create">
    <input type="hidden" name="moquiSessionToken" value="${(ec.web.sessionToken!'')?html}"/>
    <input type="hidden" name="imageData"/>
    <div class="pe-create-top">
        <div class="pe-create-names">
            <label>Product name <b>*</b><input id="CreateProductForm_productName" name="productName" maxlength="255" required/></label>
            <label>Item code<input id="CreateProductForm_pseudoId" name="pseudoId" maxlength="100" autocomplete="off" placeholder="Auto if empty"/></label>
            <label>Print name<input id="CreateProductForm_printName" name="printName" maxlength="255" placeholder="Same as product name"/></label>
            <label>Unit <b>*</b><select id="CreateProductForm_uqcEnumId" name="uqcEnumId" required>
                <option value="PCS" selected>Pieces (Pcs)</option><option value="NOS">Numbers (Nos)</option>
                <option value="KGS">Kilograms (Kg)</option><option value="MTR">Metres (M)</option>
                <option value="LTR">Litres (L)</option><option value="NA">Not applicable (services)</option>
            </select></label>
        </div>
        <div class="pe-create-photo">
            <label for="pe-create-photo-file" data-pe-photo-pick>
                <span data-pe-photo-empty>
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.5"/></svg>
                    Add photo
                </span>
                <img alt="Product photo" data-pe-photo-preview hidden/>
                <input type="file" id="pe-create-photo-file" accept="image/png,image/jpeg" aria-label="Add photo" data-pe-photo-file/>
            </label>
            <button type="button" data-pe-photo-remove hidden>Remove photo</button>
        </div>
    </div>
    <div class="pe-create-fields">
        <label>Selling price<span class="pe-affix"><i>${catalogCurrencySymbol?html}</i><input id="CreateProductForm_sellingPrice" name="sellingPrice" type="number" min="0" max="999999999999.99" step="0.01" inputmode="decimal"/></span></label>
        <label>Purchase price <em>optional</em><span class="pe-affix"><i>${catalogCurrencySymbol?html}</i><input id="CreateProductForm_purchasePrice" name="purchasePrice" type="number" min="0" step="0.01" inputmode="decimal"/></span></label>
        <label>Stock you have now<span class="pe-affix"><input id="CreateProductForm_openingStock" name="openingStock" type="number" min="0" step="any" inputmode="decimal"/><i data-pe-unit-label>pcs</i></span></label>
        <div class="pe-tax-field">
            <span id="pe-create-tax-label">GST rate</span>
            <details class="pe-tax-picker" data-pe-tax-picker>
                <summary aria-labelledby="pe-create-tax-label pe-create-tax-value"><span id="pe-create-tax-value" data-pe-tax-value>Not set</span></summary>
                <div class="pe-tax-options" role="group" aria-labelledby="pe-create-tax-label">
                    <label><input type="radio" name="gstSlabId" value="" checked/>Not set</label>
                    <#list gstSlabs as slab><label><input type="radio" name="gstSlabId" value="${slab.gstSlabId?html}"/>${slab.slabName?html} (${slab.gstRate?c}%)</label></#list>
                </div>
            </details>
        </div>
    </div>
    <details class="pe-create-more">
        <summary><span>More details</span><small>Sales mode prices, MRP, HSN, category, expiry</small></summary>
        <h3>Sales mode prices</h3>
        <#include "ProductModePrices.html.ftl">
        <div class="pe-create-fields">
            <label>MRP<span class="pe-affix"><i>${catalogCurrencySymbol?html}</i><input id="CreateProductForm_mrpAmount" name="mrpAmount" type="number" min="0" step="0.01" inputmode="decimal"/></span></label>
            <label>HSN / SAC<input name="hsnSacCode" maxlength="20"/></label>
            <label>Category<select id="CreateProductForm_productCategoryId" name="productCategoryId">
                <option value="">No category</option><#list productCategoryList as category><option value="${category.productCategoryId?html}">${category.categoryName?html}</option></#list>
            </select></label>
            <label>Type<select id="CreateProductForm_productTypeEnumId" name="productTypeEnumId">
                <option value="PtAsset">Physical product</option><option value="PtService">Service</option><option value="PtDigitalAsset">Digital product</option>
            </select></label>
            <label>Low stock alert<span class="pe-affix"><input id="CreateProductForm_reorderPoint" name="reorderPoint" type="number" min="0" step="any" inputmode="decimal"/><i data-pe-unit-label>pcs</i></span></label>
            <label>Expiry date<input name="expiryDate" type="date"/></label>
            <label class="pe-create-wide">Description<textarea name="description" rows="2" maxlength="500"></textarea></label>
        </div>
        <#assign variantTitle="Sizes or colours">
        <#include "ProductVariants.html.ftl">
        <div class="pe-create-switches">
            <label class="pe-switch">Tax-free item<input type="checkbox" role="switch" name="isGstExempt" value="Y"/></label>
            <label class="pe-switch">Batch numbers<input type="checkbox" role="switch" name="enableBatchTracking" value="Y"/></label>
            <label class="pe-switch">Serial numbers<input type="checkbox" role="switch" name="enableSerialTracking" value="Y"/></label>
        </div>
    </details>
    <footer>
        <p role="status" data-pe-status></p>
        <a href="${sri.buildUrl('.').url?html}" class="pe-variant-cancel" data-pe-cancel-create>Cancel</a>
        <button type="submit" id="CreateProductForm_submitButton">Save product</button>
    </footer>
</form>
<img src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==" alt="" hidden onload="if(!document.getElementById('productEditorCss')){var l=document.createElement('link');l.id='productEditorCss';l.rel='stylesheet';l.href='/zenithstatic/css/product-editor.css?v=5';document.head.appendChild(l)}if(!window.initProductCreation){var j=document.createElement('script');j.src='/zenithstatic/js/product-editor.js?v=${ec.resource.getLocationReference('component://zenith-erp-app/screen/zenithstatic/js/product-editor.js').getLastModified()?c}';document.head.appendChild(j)}else{window.initProductCreation()}"/>
