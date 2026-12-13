<main class="main" id="posDailySummary" v-pre>
<input type="hidden" data-daily-report value="${dailySummaryJson?html}"/>
<div class="ds-message" role="alert" id="dsError" hidden></div>
<div class="pagehead">
<div>
<h1>Daily Summary</h1>
<div class="sub">POS sales, collections and cash reconciliation for the selected business day.</div>
</div>
<div class="controls">
<input type="date" id="date" name="filterDate" value="${dailySummary.filterDate?html}" aria-label="Business date">
<select id="terminal" name="terminalId" aria-label="Terminal">
<option value="all">All terminals</option>

</select>
<button class="btn" id="print">
<span class="icon" data-i="print">
</span>Print</button>
<button class="btn primary" id="export">
<span class="icon" data-i="download">
</span>Export CSV</button>
</div>
</div>
<#if salesRecapEnabled!false>
<div style="margin:0 0 16px">
<button type="button" class="btn" data-url="${sri.buildUrl('draftSalesRecap').url?html}" data-token="${ec.web.sessionToken?html}" onclick="
  var button = this, status = button.nextElementSibling, page = button.closest('#posDailySummary');
  button.disabled = true;
  status.textContent = 'Drafting sales recap…';
  fetch(button.dataset.url, {method:'POST', credentials:'same-origin',
    body:new URLSearchParams({moquiSessionToken:button.dataset.token, filterDate:page.querySelector('#date').value, terminalId:page.querySelector('#terminal').value})})
    .then(function (response) { if (!response.ok) throw new Error(); return response.json(); })
    .then(function (data) { status.textContent = data.success ? 'AI draft for ' + data.date + '. Verify against Daily Summary.\n' + data.recap : data.error; })
    .catch(function () { status.textContent = 'Could not load the recap. Try again.'; })
    .finally(function () { button.disabled = false; });">Draft sales recap</button>
<p role="status" style="white-space:pre-wrap;overflow-wrap:anywhere;margin-top:8px"></p>
</div>
</#if>
<section class="report" aria-label="Daily financial report">
<div class="reporthead">
<div>
<h2 id="reportTitle">Daily sales report</h2>
<div class="reportmeta" id="reportMeta">
</div>
</div>
<div id="reportStatus">
</div>
</div>
<div class="reportbody">
<section class="reportsection">
<h3>Sales summary</h3>
<div id="sales">
</div>
</section>
<section class="reportsection">
<h3>Payment summary</h3>
<div id="payments">
</div>
</section>
</div>
<section class="recon">
<div class="sectionhead">
<h3>Cash reconciliation</h3>
<button class="detail-link" data-view="sessions">View session details <span aria-hidden="true">→</span>
</button>
</div>
<div id="recon" class="recongrid">
</div>
<div class="note" id="reconNote">
</div>
</section>
</section>
<section class="transactions" id="transactions">
<div class="txhead">
<div>
<h2>Transactions</h2>
<div class="sub" id="txSub" style="margin-top:3px">
</div>
</div>
<button class="btn small" id="exportTx">
<span class="icon" data-i="download">
</span>Export transactions</button>
</div>
<div class="tablebox">
<div class="tabletools">
<div class="seg" id="segments">
<button class="active" data-filter="all">All</button>
<button data-filter="Sale">Sales</button>
<button data-filter="Return">Returns</button>
<button data-filter="Credit collection">Credit collections</button>
<button data-filter="Cancelled">Cancelled</button>
</div>
<div style="display:flex;gap:7px;flex-wrap:wrap">
<input class="search" id="search" placeholder="Search bill or customer…" aria-label="Search transactions">
<select class="search" style="min-width:110px" id="method" aria-label="Payment method">
<option value="all">All payments</option>
<option>Cash</option>
<option>UPI</option>
<option>Card</option>
<option>Credit</option>
<option>Split</option>
</select>
</div>
</div>
<div class="tablewrap">
<table class="records">
<thead>
<tr>
<th>Bill / reference</th>
<th>Time</th>
<th>Type</th>
<th>Customer</th>
<th>Payment</th>
<th class="num">Bill total (₹)</th>
<th class="num">Collected (₹)</th>
<th>Status</th>
</tr>
</thead>
<tbody id="rows">
</tbody>
</table>
</div>
<div class="pagination">
<span id="pageInfo">
</span>
<div>
<label for="size">Rows</label>
<select id="size">
<option>5</option>
<option selected>10</option>
<option>20</option>
<option>50</option>
</select>
<button class="btn small" id="prev" aria-label="Previous page">‹</button>
<span id="pageNum">
</span>
<button class="btn small" id="next" aria-label="Next page">›</button>
</div>
</div>
</div>
</section>
<section class="transactions itemsection" id="itemSales">
<div class="txhead">
<div>
<h2>Item-wise Sales</h2>
<div class="sub" id="itemSub" style="margin-top:3px">
</div>
</div>
<button class="btn small" id="exportItems">
<span class="icon" data-i="download">
</span>Export items</button>
</div>
<div class="tablebox itembox">
<div class="tabletools">
<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
<input class="search" id="itemSearch" placeholder="Search item or SKU…" aria-label="Search items">
<select class="search" id="itemCategory" style="min-width:135px" aria-label="Item category">
<option value="all">All categories</option>
</select>
</div>
<div style="display:flex;gap:7px;align-items:center">
<label for="itemSort" class="sub">Sort by</label>
<select class="search" id="itemSort" style="min-width:130px">
<option value="total">Bill total (high to low)</option>
<option value="sold">Quantity sold (high to low)</option>
<option value="collected">Collected (high to low)</option>
<option value="name">Item name (A–Z)</option>
</select>
</div>
</div>
<div class="tablewrap">
<table class="records itemrecords">
<thead>
<tr>
<th>Item / SKU</th>
<th class="num">Quantity Sold</th>
<th class="num">Bill Total (₹)</th>
<th class="num">Collected (₹)</th>
</tr>
</thead>
<tbody id="itemRows">
</tbody>
<tfoot id="itemTotals">
</tfoot>
</table>
</div>
<div class="pagination">
<span id="itemInfo">
</span>
<div>
<label for="itemSize">Rows</label>
<select id="itemSize">
<option selected>5</option>
<option>10</option>
<option>20</option>
</select>
<button class="btn small" id="itemPrev" aria-label="Previous item page">‹</button>
<span id="itemPageNum">
</span>
<button class="btn small" id="itemNext" aria-label="Next item page">›</button>
</div>
</div>
</div>
<div class="note">Bill total and collected are net of refunds. Collected is allocated proportionately to item lines; earlier credit collections are excluded. Amounts come from saved bill lines and payments.</div>
</section>
<div class="footer">
<span>IdeaERP · POS Daily Summary</span>
<span>Saved POS records · selected business day</span>
</div>
<dialog id="modal" aria-labelledby="modalTitle"><div class="modalhead"><h2 id="modalTitle"></h2><button type="button" class="close" aria-label="Close" id="close">&#215;</button></div><div class="modalbody" id="modalBody"></div><div class="modalfoot"><button type="button" class="btn" id="close2">Close</button></div></dialog></main><img alt="" width="1" height="1" style="display:none" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" onload="if(window.initPosDailySummary){window.initPosDailySummary();}else{var s=document.createElement('script');s.src='/zenithstatic/js/pos-daily-summary.js?v=${ec.resource.getLocationReference('component://zenith-erp-app/screen/zenithstatic/js/pos-daily-summary.js').getLastModified()?c}';s.onload=function(){window.initPosDailySummary();};document.head.appendChild(s);}"/>