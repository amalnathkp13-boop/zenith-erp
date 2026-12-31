<section class="dp-page" v-pre>
 <#assign directModules=directBasePath?replace('/Purchase/DirectPurchase','')>
 <#assign directEntry=(modCanWrite!false) && directOrg!='__NO_ORGANIZATION__'>
 <header class="dp-head"><#if directEntry><img class="dp-logo" src="/zenithstatic/img/ideaerp-wordmark.png?v=4" alt="ideaERP"/><a class="dp-tool dp-back" href="${(directModules+directBack)?html}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5m6-6-6 6 6 6"/></svg>Back</a></#if><h1>Direct Purchase</h1>
  <#if directEntry><button type="button" class="dp-tool dp-more" aria-keyshortcuts="F6" aria-expanded="false" aria-controls="dp-side"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6"/></svg><span>Bill details</span><kbd>F6</kbd></button>
  <button type="button" class="dp-tool dp-quiet" aria-keyshortcuts="F10" aria-expanded="false" aria-controls="dp-recent"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2"/></svg><span>Recent entries</span><kbd>F10</kbd></button>
  <button type="button" class="dp-tool dp-full" aria-label="Fill the whole screen" title="Fill the whole screen" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg></button></#if></header>
 <div class="dp-done" role="status" aria-live="polite" hidden></div>
 <#if directOrg=='__NO_ORGANIZATION__'><p role="status">Select a company to receive stock.</p>
 <#elseif modCanWrite!false>
 <form id="DirectPurchaseForm" method="post" action="${directBasePath?html}/receive" autocomplete="off" novalidate data-base="${directBasePath?html}" data-product="${directModules?html}/Inventory/EditProduct" data-inr="${(directCurrency=='INR')?string('1','')}" data-currency="${directCurrency?html}" data-today="${directToday?html}" data-no-location="${(!directFacilities?has_content)?string('true','')}">
  <input type="hidden" name="moquiSessionToken" value="${ec.web.sessionToken?html}"/><input type="hidden" name="requestId" value="${directRequestId?html}"/>
  <#if !directFacilities?has_content><p class="dp-setup" role="status">Add a stock location before receiving your first purchase. <a href="${directModules?html}/Inventory/FindFacility">Set up stock location</a></p></#if>
  <div class="dp-top">
   <div class="dp-field dp-vendor-field"><label for="dp-vendor">Vendor <kbd>F3</kbd></label>
    <div class="dp-combo"><input type="text" id="dp-vendor" class="dp-vendor" aria-keyshortcuts="F3" placeholder="Type the vendor’s name" autocomplete="off" spellcheck="false"/><input type="hidden" name="vendorPartyId"/>
     <div class="dp-list" hidden><div class="dp-options" role="listbox" id="dp-vendor-list" aria-label="Vendors"></div><footer><span class="dp-found" role="status"></span><a href="${directModules?html}/Contacts/Vendors" target="_blank" rel="noopener">Add a new vendor</a></footer></div></div></div>
   <#if directCurrency=='INR' && !directSalesGst><div class="dp-gst"><b>GST <kbd>F2</kbd></b><div class="dp-gst-pick"><input type="hidden" name="pricesIncludeGst" value="X"/><label class="dp-inside"><input type="checkbox" class="dp-added-box" aria-keyshortcuts="F2"/>GST added on bill</label></div></div>
   <#elseif directCurrency=='INR'><div class="dp-gst" role="radiogroup" aria-labelledby="dp-gst-title"><b id="dp-gst-title">GST bill? <kbd>F2</kbd></b><div class="dp-gst-pick"><label><input type="radio" name="pricesIncludeGst" value="X" checked/><span>No</span></label><label><input type="radio" name="pricesIncludeGst" value="Y"/><span>Yes</span></label></div></div></#if>
   <div class="dp-gst dp-paid" role="radiogroup" aria-labelledby="dp-paid-title"><b id="dp-paid-title">Paid now? <kbd>F7</kbd></b><div class="dp-gst-pick"><label><input type="radio" name="paidNow" value="N" checked/><span>No</span></label><label><input type="radio" name="paidNow" value="Y"/><span>Yes</span></label><#if directAccounts?has_content><select class="dp-account" name="paidFromAccountId" aria-label="Paid from" hidden><#list directAccounts as account><option value="${account.finAccountId?html}">${(account.finAccountName!account.finAccountId)?html}</option></#list></select></#if></div><#if directPayNote?has_content><p class="dp-pay-note" role="status" hidden>${directPayNote?html}<#if directPayLink> <a href="${directModules?html}/Accounting/CashBank" target="_blank" rel="noopener">Add it in Accounting</a></#if></p></#if></div>
   <#if directFacilities?size==1><input type="hidden" name="facilityId" data-name="${(directFacilities[0].facilityName!directFacilities[0].facilityId)?html}" value="${directFacilities[0].facilityId?html}"/>
   <#else><div class="dp-field dp-place"><label for="dp-location">Put this stock in <kbd>F4</kbd></label><select id="dp-location" aria-keyshortcuts="F4" name="facilityId"><option value="">Choose a shop or store room</option><#list directFacilities as location><option value="${location.facilityId?html}"<#if location.facilityId==((directShopScope.activeShopId)!'')> selected</#if>>${(location.facilityName!location.facilityId)?html}</option></#list></select></div></#if>
  </div>
  <div class="dp-work">
   <section class="dp-items" aria-labelledby="dp-items-title">
    <header><h2 id="dp-items-title">Items <span class="dp-count"></span></h2><p class="dp-keys"><kbd>Enter</kbd> next box <kbd>↑</kbd> <kbd>↓</kbd> change item <kbd>Alt</kbd> <kbd>Delete</kbd> remove item</p></header>
    <div class="dp-scroll">
     <div class="dp-cols" aria-hidden="true"><span>#</span><span>Product</span><span class="dp-tax"><span>HSN</span><span>GST</span></span><span>Quantity</span><span class="dp-price-head">Price</span><span class="dp-gross">Price with GST</span><span>Amount</span><span></span></div>
     <div class="dp-lines"></div>
     <p class="dp-empty">Choose the vendor, then scan or type the first product below.</p>
    </div>
   </section>
   <aside class="dp-side" id="dp-side" aria-label="Bill details" hidden>
    <header><h2>Bill details</h2><button type="button" class="dp-hide">Close <kbd>Esc</kbd></button></header>
   <div class="dp-grid">
    <div class="dp-field"><label for="dp-bill-number">Bill number</label><input type="text" id="dp-bill-number" name="vendorInvoiceNumber" maxlength="50"/></div>
    <div class="dp-field"><label for="dp-bill-date">Bill date</label><input type="date" id="dp-bill-date" name="invoiceDate" value="${directToday?html}" min="2000-01-01" max="${directToday?html}"/></div>
    <div class="dp-field"><label for="dp-received">Received on</label><input type="date" id="dp-received" name="deliveryDate" value="${directToday?html}" min="2000-01-01" max="${directToday?html}"/></div>
    <div class="dp-field"><label for="dp-freight">Freight</label><input type="text" id="dp-freight" name="freightAmount" placeholder="0.00" inputmode="decimal"/></div>
    <div class="dp-field"><label for="dp-other">Other charges</label><input type="text" id="dp-other" name="otherChargesAmount" placeholder="0.00" inputmode="decimal"/></div>
    <div class="dp-field"><label for="dp-discount">Discount</label><input type="text" id="dp-discount" name="discountAmount" placeholder="0.00" inputmode="decimal"/></div>
    <#if directCurrency=='INR' && directSalesGst><div class="dp-field dp-wide dp-below" hidden><label class="dp-inside"><input type="checkbox" class="dp-below-box"/>Prices on this bill are without GST</label></div></#if>
    <div class="dp-field dp-wide"><label for="dp-note">Note</label><input type="text" id="dp-note" name="notes" maxlength="2000"/></div>
   </div></aside>
  </div>
  <div class="dp-add dp-combo"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6v12M8 6v12M12 6v12M16 6v12M20 6v12"/></svg><input type="text" id="dp-product" class="dp-product" aria-label="Add a product" aria-keyshortcuts="/" placeholder="Scan or type a product" autocomplete="off" spellcheck="false"/><kbd>/</kbd>
    <#if directVoiceEnabled!false><button type="button" class="dp-voice-trigger" data-voice-purchase="true"
        data-search-id="dp-product" data-token="${ec.web.sessionToken?html}" data-url="${directBasePath?html}/transcribe"
        data-search-url="${directBasePath?html}/voiceProducts" data-vendor-search-url="${directBasePath?html}/vendors"
        aria-label="Voice purchase entry" title="Voice purchase entry"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11v1a7 7 0 0 0 14 0v-1M12 19v3m-3 0h6"/></svg></button></#if>
    <div class="dp-list" hidden><div class="dp-options" role="listbox" id="dp-product-list" aria-label="Products"></div><footer><span class="dp-found" role="status"></span><a href="${directModules?html}/Inventory/FindProduct" target="_blank" rel="noopener" title="Only stock-tracked products show here. Use Inventory Receiving for serial-numbered goods.">Product not listed?</a></footer></div></div>
  <div class="dp-info"><p class="dp-say" role="status"></p><p class="dp-filled"></p><p class="dp-owe"></p></div>
  <p class="dp-status" role="alert"></p>
  <div class="dp-end">
   <div class="dp-sum"><span>Total</span><small class="dp-gst-note" hidden></small><strong><#if directCurrency=='INR'>₹<#else>${directCurrency?html}&nbsp;</#if><output class="dp-total">0.00</output></strong></div>
   <button type="submit" class="dp-save" aria-keyshortcuts="F8" disabled><span>Receive stock</span><kbd>F8</kbd></button>
  </div>
 </form>
 <#else><p role="status">You have view-only access to Purchase.</p></#if>
</section>
