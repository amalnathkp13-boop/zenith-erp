<#macro icon name>
    <svg class="pe-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"
         stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
        <#switch name>
            <#case "close"><path d="m6 6 12 12M18 6 6 18"/><#break>
            <#case "save"><path d="M4 3h13l4 4v14H3V3h1ZM7 3v7h10V3M7 21v-7h10v7"/><#break>
            <#case "more_horiz"><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><#break>
            <#case "warehouse"><path d="m3 9 9-6 9 6v12H3V9ZM7 21V12h10v9M7 16h10"/><#break>
            <#case "history"><path d="M3 12a9 9 0 1 1 3 6.7M3 5v7h7M12 7v5l3 2"/><#break>
            <#case "arrow_back"><path d="m12 19-7-7 7-7M5 12h15"/><#break>
            <#case "delete_outline"><path d="M3 6h18M8 6V3h8v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/><#break>
            <#case "image"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8" cy="8" r="1.5"/><path d="m3 17 5-5 4 4 4-6 5 7"/><#break>
            <#case "sell"><path d="M3 3h8l10 10-8 8L3 11V3Z"/><circle cx="7.5" cy="7.5" r="1"/><#break>
            <#case "inventory"><rect x="4" y="3" width="16" height="5" rx="1"/><path d="M5 8v13h14V8M9 12h6"/><#break>
            <#case "inventory_2"><path d="m3 7 9-4 9 4v10l-9 4-9-4V7Zm0 0 9 4 9-4M12 11v10M7.5 5l9 4"/><#break>
            <#case "chevron_right"><path d="m9 18 6-6-6-6"/><#break>
            <#case "expand_more"><path d="m6 9 6 6 6-6"/><#break>
            <#case "qr_code_2"><path d="M3 4v16M6 4v16M10 4v16M12 4v16M16 4v16M19 4v16M22 4v16"/><#break>
            <#case "receipt_long"><path d="M5 3h14v19l-3-2-4 2-4-2-3 2V3ZM8 7h8M8 11h8M8 15h5"/><#break>
        </#switch>
    </svg>
</#macro>
<#macro field key title required=false placeholder="">
    <label class="pe-field">${title}<#if required> <span class="pe-required">*</span></#if>
        <input name="${key}" value="${(product[key]!'')?html}" placeholder="${placeholder?html}"
               <#if required>required</#if> maxlength="${(key=='pseudoId')?then(100,255)?c}"/>
    </label>
</#macro>
<#macro choice key title options>
    <label class="pe-field">${title}
        <select name="${key}">
            <#assign selected=product[key]!''>
            <#if selected?has_content && !options?keys?seq_contains(selected)>
                <option value="${selected?html}" selected>${selected?html}</option>
            </#if>
            <#list options as value, label>
                <option value="${value?html}" <#if selected==value>selected</#if>>${label?html}</option>
            </#list>
        </select>
    </label>
</#macro>
<#macro toggle key label className>
    <#assign enabled=(product[key]!'N')=='Y'>
    <label class="${className}">
        <span>${label}</span>
        <input type="hidden" name="${key}" value="${enabled?then('Y','N')}"/>
        <input class="pe-toggle" type="checkbox" role="switch" data-pe-toggle="${key}" <#if enabled>checked</#if>/>
    </label>
</#macro>
<#macro sectionHead title iconName tone="">
    <header class="pe-section-head">
        <span class="pe-section-icon ${tone}"><@icon name=iconName/></span>
        <h2>${title}</h2>
        <#nested>
    </header>
</#macro>
<#macro accordion title iconName tone="">
    <details>
        <summary>
            <span class="pe-advanced-icon ${tone}"><@icon name=iconName/></span>
            <span>${title}</span><span class="pe-chevron"><@icon name="expand_more"/></span>
        </summary>
        <div class="pe-details-body"><#nested></div>
    </details>
</#macro>
<#macro dialog id title>
    <dialog id="${id}" class="pe-dialog" aria-labelledby="${id}-title">
        <header><h2 id="${id}-title">${title}</h2>
            <button type="button" class="pe-icon-button" data-pe-close-dialog aria-label="Close" autofocus><@icon name="close"/></button>
        </header>
        <div class="pe-dialog-body"><#nested></div>
    </dialog>
</#macro>
<#assign productsUrl=sri.buildUrl('../FindProduct').url>
<#assign stylesheet=ec.resource.getLocationReference('component://zenith-erp-app/screen/zenithstatic/css/product-edit.css')>
<#assign editorScript=ec.resource.getLocationReference('component://zenith-erp-app/screen/zenithstatic/js/product-editor.js')>
<#assign stockUnits={'NOS':'Nos','KGS':'Kg','MTR':'M','PCS':'Pcs','LTR':'L'}>
<#assign isService=(product.productTypeEnumId!'')=='PtService'>

<div id="productEditor" class="pe-edit">
    <img src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==" alt="" hidden
         onload="if(!document.getElementById('productEditCss')){var l=document.createElement('link');l.id='productEditCss';l.rel='stylesheet';l.href='/zenithstatic/css/product-edit.css?v=${stylesheet.getLastModified()?c}';document.head.appendChild(l)}if(!window.initProductEditor){var j=document.createElement('script');j.src='/zenithstatic/js/product-editor.js?v=${editorScript.getLastModified()?c}';document.head.appendChild(j)}else{window.initProductEditor()}"/>
    <div class="pe-page-head">
        <div>
            <h1>Edit Product</h1>
            <p>Update product information, pricing and inventory settings.</p>
        </div>
        <div class="pe-actions">
            <span role="status" class="pe-status" data-pe-status <#if (productSaved!'')=='Y'>data-saved="true"</#if>>
                <#if !invCanWrite>View-only access<#elseif (productSaved!'')=='Y'>Changes saved<#else>No unsaved changes</#if>
            </span>
            <a href="${productsUrl?html}" class="pe-button" data-pe-leave>Cancel</a>
            <#if invCanWrite>
                <button class="pe-button pe-primary" type="submit" form="productEditorForm"><@icon name="save"/> Save Changes</button>
            </#if>
            <details class="pe-more">
                <summary class="pe-button" aria-label="More actions" title="More actions"><@icon name="more_horiz"/></summary>
                <div class="pe-menu">
                    <button type="button" data-pe-open-dialog="pe-stock-dialog"><@icon name="warehouse"/> View stock</button>
                    <button type="button" data-pe-open-dialog="pe-price-dialog"><@icon name="history"/> Price history</button>
                    <a href="${productsUrl?html}" data-pe-leave><@icon name="arrow_back"/> Back to products</a>
                    <#if invCanWrite><button type="button" class="pe-danger-text" data-pe-open-dialog="pe-delete-dialog"><@icon name="delete_outline"/> Delete product</button></#if>
                </div>
            </details>
        </div>
    </div>
    <form id="productEditorForm" method="post" action="${sri.buildUrl('updateProduct').url?html}" data-pe-save="edit">
        <input type="hidden" name="moquiSessionToken" value="${(ec.web.sessionToken!'')?html}"/>
        <input type="hidden" name="productId" value="${productId?html}"/>
        <input type="hidden" name="imageData"/>
        <input type="hidden" name="removeImage" value="N"/>
        <div class="pe-layout">
            <section class="pe-card pe-identity">
                <@sectionHead title="Product details" iconName="inventory_2"/>
                <fieldset class="pe-product-grid" <#if !invCanWrite>disabled</#if>>
                    <div class="pe-product-image">
                        <label class="pe-upload" for="pe-image-file" data-pe-drop <#if invCanWrite>tabindex="0"</#if>>
                            <span class="pe-upload-placeholder" data-pe-no-image <#if productImage?has_content>hidden</#if>>
                                <@icon name="image"/> <span><#if invCanWrite>Add image<#else>No image</#if></span>
                            </span>
                            <img alt="Product image" data-pe-image <#if productImage?has_content>src="${productImage.imageData?html}"<#else>hidden</#if>/>
                        </label>
                        <input type="file" id="pe-image-file" accept="image/png,image/jpeg" data-pe-file hidden/>
                        <button type="button" class="pe-image-remove" data-pe-remove-image
                                <#if !invCanWrite || !productImage?has_content>hidden</#if>>Remove image</button>
                        <span class="pe-hint">Optional</span>
                    </div>
                    <div class="pe-fields pe-identity-fields">
                        <@field key="productName" title="Product name" required=true/>
                        <div>
                            <@field key="pseudoId" title="Item code"/>
                            <#if invCanWrite>
                                <button class="pe-link pe-barcode-review" type="button"
                                        data-pe-barcode-review="${sri.buildUrl('reviewBarcodeConflict').url?html}" disabled>Review Barcode Conflict</button>
                            </#if>
                        </div>
                        <@choice key="productTypeEnumId" title="Product type" options={'PtAsset':'Physical product','PtService':'Service','PtDigitalAsset':'Digital product'}/>
                        <@choice key="uqcEnumId" title="Unit of measure" options={'':'Not set','NOS':'Numbers (Nos)','KGS':'Kilogram (Kg)','MTR':'Metre (M)','PCS':'Pieces (Pcs)','LTR':'Litre (L)','NA':'Not applicable (services)'}/>
                    </div>
                    <p class="pe-image-status pe-hint" role="status" data-pe-image-status></p>
                </fieldset>
            </section>
            <#assign variantDeleteUrl=sri.buildUrl('deleteVariant').url>
            <#assign variantTitle="Variants">
            <#include "ProductVariants.html.ftl">
            <section class="pe-card pe-pricing">
                <@sectionHead title="Pricing &amp; tax" iconName="sell" tone="pe-orange">
                    <button type="button" class="pe-link pe-history-link" data-pe-open-dialog="pe-price-dialog"><@icon name="history"/> Price history</button>
                </@sectionHead>
                <fieldset class="pe-fields" <#if !invCanWrite>disabled</#if>>
                    <label class="pe-field">Selling Price
                        <span class="pe-prefix"><span aria-hidden="true">₹</span>
                            <input name="sellingPrice" type="number" min="0" step="0.01" inputmode="decimal" value="${(sellingPrice?c)!''}"/>
                        </span>
                    </label>
                    <label class="pe-field">Purchase price
                        <span class="pe-prefix"><span aria-hidden="true">₹</span>
                            <input name="purchasePrice" type="number" min="0" step="0.01" inputmode="decimal" value="${(product.purchasePrice?c)!''}"/>
                        </span>
                    </label>
                    <label class="pe-field">MRP
                        <span class="pe-prefix"><span aria-hidden="true">₹</span><input name="mrpAmount" type="number" min="0" step="0.01" inputmode="decimal" value="${(product.mrpAmount?c)!''}"/></span>
                    </label>
                    <label class="pe-field">GST rate
                        <select name="gstSlabId">
                            <option value="">Not set</option>
                            <#list gstSlabs as slab>
                                <option value="${slab.gstSlabId?html}" <#if (product.gstSlabId!'')==slab.gstSlabId>selected</#if>>${slab.slabName?html}</option>
                            </#list>
                            <#if product.gstSlabId?has_content && !gstSlabs?map(slab -> slab.gstSlabId)?seq_contains(product.gstSlabId)>
                                <option value="${product.gstSlabId?html}" selected disabled>Current rate (${product.gstSlabId?html})</option>
                            </#if>
                        </select>
                    </label>
                    <div data-pe-hsn <#if isService>hidden</#if>><@field key="hsnCode" title="HSN code" placeholder="Enter HSN code"/></div>
                    <div data-pe-sac <#if !isService>hidden</#if>><@field key="sacCode" title="SAC code" placeholder="Enter SAC code"/></div>
                    <@toggle key="isGstExempt" label="Tax-free item" className="pe-setting pe-tax-free"/>
                </fieldset>
            </section>
            <section class="pe-card pe-inventory">
                <@sectionHead title="Inventory settings" iconName="inventory" tone="pe-green"/>
                <div data-pe-inventory <#if isService>hidden</#if>>
                    <fieldset class="pe-tracking-grid" <#if !invCanWrite>disabled</#if>>
                        <@toggle key="enableBatchTracking" label="Batch / lot tracking" className="pe-setting"/>
                        <@toggle key="enableSerialTracking" label="Serial number tracking" className="pe-setting"/>
                    </fieldset>
                    <div class="pe-inventory-bottom">
                        <fieldset <#if !invCanWrite>disabled</#if>>
                            <label class="pe-field">Reorder point
                                <input name="reorderPoint" type="number" min="0" step="any" inputmode="decimal"
                                       value="${(product.reorderPoint?c)!''}" placeholder="No low-stock alert"/>
                            </label>
                            <p class="pe-hint">Alert when stock reaches this quantity.</p>
                        </fieldset>
                        <div class="pe-stock-tile">
                            <div><span>Stock on hand</span>
                                <strong>${ec.l10n.format(totalQoh,'#,##0.######')} <span data-pe-stock-unit>${(stockUnits[product.uqcEnumId!'']!product.uqcEnumId!'')?html}</span></strong>
                            </div>
                            <button type="button" class="pe-link" data-pe-open-dialog="pe-stock-dialog">View stock <@icon name="chevron_right"/></button>
                        </div>
                    </div>
                </div>
                <p data-pe-service class="pe-service-note pe-hint" <#if !isService>hidden</#if>>Stock tracking does not apply to services.</p>
            </section>
            <section class="pe-card pe-advanced">
                <h2>Additional settings</h2>
                <div class="pe-advanced-grid">
                    <@accordion title="Barcode &amp; bill printing" iconName="qr_code_2" tone="pe-blue">
                        <fieldset <#if !invCanWrite>disabled</#if>>
                            <label class="pe-field">Barcode
                                <input value="${(productModePricing.generatedBarcode!'Not set')?html}" data-pe-current-barcode readonly/>
                            </label>
                            <p class="pe-hint">Uses the item code.</p>
                            <label class="pe-field">Print name on bills
                                <input name="printName" value="${(product.printName!'')?html}" maxlength="255"
                                       placeholder="${(product.productName!'Uses product name')?html}"/>
                            </label>
                            <p class="pe-hint">Leave blank to use the product name.</p>
                        </fieldset>
                    </@accordion>
                    <@accordion title="Sales mode pricing" iconName="sell" tone="pe-orange">
                        <fieldset <#if !invCanWrite>disabled</#if>>
                            <#include "ProductModePrices.html.ftl">
                        </fieldset>
                    </@accordion>
                    <@accordion title="Description &amp; internal notes" iconName="receipt_long">
                        <fieldset <#if !invCanWrite>disabled</#if>>
                            <label class="pe-field">Product description
                                <textarea name="description" maxlength="500" rows="2" placeholder="Add a short product description">${(product.description!'')?html}</textarea>
                            </label>
                            <label class="pe-field">Notes
                                <textarea name="comments" maxlength="2000" rows="3" placeholder="Add a note for your team">${(product.comments!'')?html}</textarea>
                            </label>
                            <p class="pe-hint">Not printed on customer bills.</p>
                        </fieldset>
                    </@accordion>
                </div>
            </section>
        </div>
    </form>
    <@dialog id="pe-stock-dialog" title="Stock by store / warehouse">
        <div class="pe-table-scroll" tabindex="0" role="region" aria-label="Warehouse stock">
            <table>
                <thead><tr><th scope="col">Store / warehouse</th><th scope="col">On hand</th><th scope="col">Free to sell</th><th scope="col">Stock value (₹)</th></tr></thead>
                <tbody>
                    <#list stockByStore as stock>
                        <tr><td>${stock.name?html}</td><td>${ec.l10n.format(stock.qoh,'#,##0.######')}</td>
                            <td>${ec.l10n.format(stock.atp,'#,##0.######')}</td><td>${ec.l10n.format(stock.value,'#,##0.00')}</td></tr>
                    <#else><tr><td colspan="4" class="pe-empty">No stock records for this product.</td></tr>
                    </#list>
                </tbody>
                <tfoot><tr><th scope="row">Total</th><td>${ec.l10n.format(totalQoh,'#,##0.######')}</td>
                    <td>${ec.l10n.format(totalAtp,'#,##0.######')}</td><td>${ec.l10n.format(totalStockValue,'#,##0.00')}</td></tr></tfoot>
            </table>
        </div>
        <p class="pe-hint">Use Receiving or Stock Adjustments to update inventory.</p>
    </@dialog>
    <@dialog id="pe-price-dialog" title="Price history">
        <div class="pe-table-scroll" tabindex="0" role="region" aria-label="Product price history">
            <table>
                <thead><tr><th scope="col">Old price (₹)</th><th scope="col">New price (₹)</th><th scope="col">Updated on</th><th scope="col">Updated by</th><th scope="col">Reason / source</th></tr></thead>
                <tbody>
                    <#list priceHistory as row>
                        <tr><td>${ec.l10n.format(row.previousPrice!0,'#,##0.00')}</td><td>${ec.l10n.format(row.newPrice!0,'#,##0.00')}</td>
                            <td>${ec.l10n.format(row.changeDate,'dd-MM-yyyy HH:mm')}</td><td>${(row.changedByUserId!'')?html}</td><td>${(row.changeReason!'')?html}</td></tr>
                    <#else><tr><td colspan="5" class="pe-empty">No price changes recorded yet.</td></tr>
                    </#list>
                </tbody>
            </table>
        </div>
    </@dialog>
    <@dialog id="pe-discard-dialog" title="Discard unsaved changes?">
        <p>Your edits will be lost if you continue.</p>
        <div class="pe-actions">
            <button type="button" class="pe-button" data-pe-close-dialog>Keep editing</button>
            <a class="pe-button pe-primary" data-pe-discard>Discard changes</a>
        </div>
    </@dialog>
    <#if invCanWrite>
        <@dialog id="pe-delete-dialog" title="Delete product?">
            <p>Remove <strong>${(product.productName!'this product')?html}</strong> from active inventory and billing? Current stock must be zero. Past bills and stock history are kept.</p>
            <div class="pe-actions">
                <button type="button" class="pe-button" data-pe-close-dialog>Cancel</button>
                <button type="button" class="pe-button pe-danger" data-pe-delete>Delete product</button>
            </div>
        </@dialog>
        <dialog class="pe-dialog" data-pe-barcode-dialog aria-labelledby="pe-barcode-title">
            <header><h2 id="pe-barcode-title">Review Barcode Conflict</h2></header>
            <div class="pe-dialog-body">
                <p role="status" data-pe-barcode-message></p>
                <div class="pe-actions">
                    <button type="button" class="pe-button" data-pe-barcode-cancel autofocus>Cancel</button>
                    <button type="button" class="pe-button pe-primary" data-pe-barcode-confirm="${sri.buildUrl('transferBarcodeConflict').url?html}" hidden>Release barcode and save item code</button>
                </div>
            </div>
        </dialog>
        <form id="productDeleteForm" method="post" action="${sri.buildUrl('deleteProduct').url?html}" data-pe-save="delete">
            <input type="hidden" name="moquiSessionToken" value="${(ec.web.sessionToken!'')?html}"/>
            <input type="hidden" name="productId" value="${productId?html}"/>
        </form>
    </#if>
</div>
