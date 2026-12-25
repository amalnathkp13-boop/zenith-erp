<div v-pre>
    <button type="button" class="p2s-button p2s-primary" data-p2s-open="p2s-new-po">+ New Purchase Order</button>
    <dialog id="p2s-new-po" class="p2s-dialog p2s-create-po" aria-labelledby="p2s-create-po-title">
        <button type="button" class="p2s-button p2s-close" data-p2s-close aria-label="Close">×</button>
        <h2 id="p2s-create-po-title">New purchase order</h2>
        <p>Select your supplier</p>
        <form method="post" action="${poCreatePath}">
            <input type="hidden" name="moquiSessionToken" value="${ec.web.sessionToken?html}">
            <input type="hidden" name="organizationPartyId" value="${(organizationPartyId!'')?html}">
            <label>Supplier
                <select name="vendorPartyId" required>
                    <option value="">Select a supplier</option>
                    <#list poSuppliers as supplier><option value="${supplier.partyId?html}">${(supplier.organizationName!supplier.firstName!supplier.partyId)?html}<#if !supplier.organizationName?? && supplier.lastName??> ${supplier.lastName?html}</#if></option></#list>
                </select>
            </label>
            <label>Order date<input name="orderDate" type="date" value="${ec.l10n.format(ec.user.nowTimestamp,'yyyy-MM-dd')?html}" required></label>
            <div class="p2s-actions"><button type="button" class="p2s-button" data-p2s-close>Cancel</button>
                <button type="submit" class="p2s-button p2s-primary"<#if !poSuppliers?has_content> disabled</#if>>Create purchase order</button>
            </div>
        </form>
    </dialog>
</div>
