<section id="directPurchase" class="dp-page" v-pre>
 <header class="dp-heading"><div><h1>Direct Purchase</h1><p>Choose a vendor, add products, and receive stock.</p></div><span class="dp-badge">New stock · its own purchase cost</span></header>
 <#if directOrg=='__NO_ORGANIZATION__'><p role="status">Select a company to receive stock.</p>
 <#elseif modCanWrite!false>
 <form id="DirectPurchaseForm" class="dp-card" method="post" action="${directBasePath?html}/receive" data-no-location="${(!directFacilities?has_content)?string('true','')}" data-currency="${directCurrency?html}" data-products-url="${directBasePath?html}/products" data-vendors-url="${directBasePath?html}/searchPartyList">
  <input type="hidden" name="moquiSessionToken" value="${ec.web.sessionToken?html}"/><input type="hidden" name="requestId" value="${directRequestId?html}"/>
  <#if !directFacilities?has_content><p class="dp-setup" role="status">Add a stock location before receiving your first purchase. <a href="${directBasePath?replace('/Purchase/DirectPurchase','/Inventory/FindFacility')?html}">Set up stock location →</a></p></#if>
  <h2 class="dp-step">1. Purchase details <small>Amounts in ${directCurrency?html}</small></h2>
  <div class="dp-top">
   <label>Vendor<input type="search" class="dp-vendor" list="dp-vendors" autocomplete="off" placeholder="Search and select a vendor" required/><datalist id="dp-vendors"></datalist><input type="hidden" name="vendorPartyId"/></label>
   <#if directFacilities?size==1><input type="hidden" name="facilityId" value="${directFacilities[0].facilityId?html}"/><span class="dp-location">Stock location: <b>${directFacilities[0].facilityName?html}</b></span>
   <#else><label>Stock location<select name="facilityId" required><option value="">Choose a stock location</option><#list directFacilities as location><option value="${location.facilityId?html}">${location.facilityName?html}</option></#list></select></label></#if>
  </div>
  <div class="dp-documents">
   <label><span>Invoice number <small>Optional</small></span><input name="vendorInvoiceNumber" type="text" maxlength="50" placeholder="Number on the supplier’s bill"/></label>
   <label>Invoice date<input name="invoiceDate" type="date" value="${directToday?html}" required/></label>
   <label>Delivery date<input name="deliveryDate" type="date" value="${directToday?html}" max="${directToday?html}" required/></label>
  </div>
  <h2 class="dp-step">2. Products</h2>
  <div class="dp-lines"></div>
  <button type="button" class="dp-add">＋ Add another product</button>
  <details class="dp-charges"><summary>3. Extra costs or discount <small>Optional</small></summary>
   <div class="dp-charges-grid"><label>Freight / delivery charge<input name="freightAmount" type="number" value="0" min="0" step="0.01" inputmode="decimal"/></label><label>Other charges<input name="otherChargesAmount" type="number" value="0" min="0" step="0.01" inputmode="decimal"/></label><label>Discount<input name="discountAmount" type="number" value="0" min="0" step="0.01" inputmode="decimal"/></label></div>
   <p>Extra costs and discounts are shared across these products and included in the new stock’s cost. Old stock is unchanged.</p>
   <label><span>Notes <small>Optional</small></span><textarea name="notes" maxlength="2000" placeholder="Anything to remember about this delivery"></textarea></label>
  </details>
  <details class="dp-note"><summary>About stock and purchase costs</summary><p>Each delivery keeps its own cost. Existing stock and selling prices stay unchanged. Stock-tracked products appear here; use Inventory Receiving for serial-numbered goods. This records stock only. It does not create a supplier invoice or payment.</p></details>
  <footer class="dp-footer"><div class="dp-totals"><small>Products</small><output class="dp-subtotal">0.00</output><small>Extra costs</small><output class="dp-extra">0.00</output><small>Discount</small><output class="dp-discount">0.00</output><small><b>Total stock cost</b></small><output class="dp-total">0.00</output></div><button type="submit" class="dp-save" disabled>Receive stock</button></footer>
  <p class="dp-status" role="status" aria-live="polite">Loading entry…</p>
 </form>
 <#else><p role="status">You have view-only access to Purchase.</p></#if>
 <section class="dp-history"><h2>Recent direct purchases</h2>
 <#if directRecent?has_content><#list directRecent as receipt><details class="dp-card"><summary><strong>#${receipt.directPurchaseId?html}</strong><span>${(directVendorNames[receipt.vendorPartyId]!receipt.vendorPartyId)?html}</span><span><#if receipt.vendorInvoiceNumber?has_content>Invoice ${receipt.vendorInvoiceNumber?html} · </#if>${ec.l10n.format(receipt.receivedDate,'dd MMM yyyy HH:mm')?html}</span><strong>${receipt.currencyUomId?html} ${ec.l10n.format(receipt.totalCost,'#,##0.00')?html}</strong></summary><div class="dp-scroll"><table><thead><tr><th>Product</th><th>Qty received</th><th>Buying price</th><th>Stock cost / unit</th></tr></thead><tbody><#list (directItems[receipt.directPurchaseId]![]) as line><tr><td>${line.productName?html}</td><td>${ec.l10n.format(line.quantity,'0.######')?html}</td><td>${ec.l10n.format(line.unitPrice!line.unitCost,'0.######')?html}</td><td>${ec.l10n.format(line.unitCost,'0.######')?html}</td></tr></#list></tbody></table></div><p>Invoice date: ${ec.l10n.format(receipt.invoiceDate!receipt.receivedDate,'dd MMM yyyy')?html} · Delivery date: ${ec.l10n.format(receipt.deliveryDate!receipt.receivedDate,'dd MMM yyyy')?html}</p><p>Products: ${ec.l10n.format(receipt.subtotal!receipt.totalCost,'#,##0.00')?html} · Freight: ${ec.l10n.format(receipt.freightAmount!0,'#,##0.00')?html} · Other charges: ${ec.l10n.format(receipt.otherChargesAmount!0,'#,##0.00')?html} · Discount: ${ec.l10n.format(receipt.discountAmount!0,'#,##0.00')?html}</p><#if receipt.notes?has_content><p>${receipt.notes?html}</p></#if></details></#list>
 <#else><p>Direct purchases you receive will appear here.</p></#if>
 </section>
</section>
