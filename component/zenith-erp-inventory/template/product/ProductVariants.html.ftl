<#assign variants=(productVariants.rows)![]>
<#assign variantType=(productVariants.variantType)!'VtSize'>
<section class="pe-card pe-variants" data-pe-variants data-variant-editable="${(invCanWrite!true)?c}"
         data-variant-styles="/zenithstatic/css/product-variants.css?v=${ec.resource.getLocationReference('component://zenith-erp-app/screen/zenithstatic/css/product-variants.css').getLastModified()?c}">
    <header class="pe-variant-head">
        <div class="pe-variant-switch"><strong>Variants</strong>
            <button type="button" role="switch" aria-label="Enable variants" aria-checked="${variants?has_content?c}"
                    data-variant-toggle <#if variants?has_content || !(invCanWrite!true)>disabled</#if>></button>
        </div>
        <div class="pe-variant-kind" <#if !variants?has_content>hidden</#if>>
        <select aria-label="Variant type" data-variant-type <#if !(invCanWrite!true)>disabled</#if>>
            <#list {'VtSize':'Size','VtColor':'Color','VtMaterial':'Material','VtFlavor':'Flavor','VtWeight':'Weight','VtCustom':'Custom'} as key, title>
                <option value="${key}" <#if variantType==key>selected</#if>>${title}</option>
            </#list>
        </select>
        </div>
    </header>
    <input type="hidden" name="variantsJson"/>
    <div data-variant-content <#if !variants?has_content>hidden</#if>>
        <div class="pe-variant-presets" data-variant-presets <#if !(invCanWrite!true)>hidden</#if>>
            <strong>Quick add</strong>
            <#list ['250 ml','500 ml','1 L','2 L'] as preset>
                <button type="button" data-variant-preset="${preset}">+ ${preset}</button>
            </#list>
        </div>
        <div class="pe-variant-table">
            <div class="pe-variant-columns"><strong data-variant-label>Size</strong><strong>Selling price (₹)</strong><span></span></div>
            <div data-variant-rows>
                <#list variants as row>
                    <div class="pe-variant-row" data-variant-row data-id="${row.id?html}">
                        <div class="pe-variant-columns">
                            <input aria-label="Variant name" data-label maxlength="60" value="${(row.label!'')?html}" <#if !(invCanWrite!true)>disabled</#if>/>
                            <span class="pe-variant-price"><span aria-hidden="true">₹</span>
                                <input aria-label="Variant selling price in rupees" data-price type="number" min="0" step="0.01" value="${(row.price?c)!''}" <#if !(invCanWrite!true)>disabled</#if>/>
                            </span>
                            <button type="button" data-variant-details aria-expanded="false">Details ⌄</button>
                        </div>
                        <div class="pe-variant-extra" hidden>
                            <label>Purchase price (₹)<input data-cost type="number" min="0" step="0.01" value="${(row.cost?c)!''}" <#if !(invCanWrite!true)>disabled</#if>/></label>
                            <label>Item code / barcode<input readonly value="${(row.code!'')?html}"/></label>
                        </div>
                    </div>
                </#list>
            </div>
        </div>
        <div class="pe-variant-foot" <#if !(invCanWrite!true)>hidden</#if>>
            <button type="button" data-variant-custom>+ Add custom size</button>
            <small>Barcodes are generated on save.</small>
        </div>
    </div>
    <template data-variant-template>
        <div class="pe-variant-row" data-variant-row>
            <div class="pe-variant-columns">
                <input aria-label="Variant name" data-label maxlength="60"/>
                <span class="pe-variant-price"><span aria-hidden="true">₹</span>
                    <input aria-label="Variant selling price in rupees" data-price type="number" min="0" step="0.01"/>
                </span>
                <button type="button" data-variant-details aria-expanded="false">Details ⌄</button>
            </div>
            <div class="pe-variant-extra" hidden>
                <label>Purchase price (₹)<input data-cost type="number" min="0" step="0.01"/></label>
                <label>Opening stock<input data-opening type="number" min="0" step="1" placeholder="Leave blank if untracked"/></label>
                <button type="button" data-variant-remove>Remove row</button>
            </div>
        </div>
    </template>
</section>
