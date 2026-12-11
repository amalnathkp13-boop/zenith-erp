<#assign posRoot = ((sri.getRenderMode() == 'qvt' || sri.getRenderMode() == 'vuet') || (ec.web.request.requestURI!'')?contains('/qapps/'))?then('/qapps/zenith/pos/', '/apps/zenith/pos/')>
<#assign requestedView = ec.web.parameters.view!''>
<#assign initialView = ['tx','reg']?seq_contains(requestedView)?then(requestedView,(ec.web.request.requestURI!'')?contains('BillNumberRegister')?then('reg','tx'))>
<link rel="stylesheet" href="/zenithstatic/css/pos-transaction-register.css?v=${ec.resource.getLocationReference('component://zenith-erp-app/screen/zenithstatic/css/pos-transaction-register.css').getLastModified()?c}"/>
<div id="idea-pos-register" v-pre class="main" data-pos-root="${posRoot}" data-initial-view="${initialView}" data-snapshot="${posRoot}${(initialView == 'reg')?then('BillNumberRegister','PosTransactions')}/snapshot">
 <header class="pagehead">
<div>
<h1>POS Transactions</h1>
<div class="sub">View transactions and verify bill number records.</div>
</div>
<div class="controls">
<button class="btn" id="print">
<span class="icon" data-i="print">
</span>Print report</button>
</div>
</header>
 <div class="printhead" id="printhead">
</div>
 <section class="work" aria-label="Transactions and bill register">
  <p id="loadStatus" role="status" class="load-status">Loading records…</p><button id="retry" class="btn" hidden>Try again</button>
  <nav class="switchbar" aria-label="Transaction views">
<button class="active" id="txTab">Transactions</button>
<button id="regTab">Bill Register</button>
<span class="rightnote" id="viewNote">Sales and payment records</span>
</nav>
  <div class="toolbar">
<label class="searchbox">
<span class="icon" data-i="search">
</span>
<input id="search" aria-label="Search records" placeholder="Search bill no., ID or customer...">
</label>
<button class="btn" id="filter">
<span class="icon" data-i="sliders">
</span>Filters <span id="filterCount" class="filtercount" hidden>
</span>
</button>
<button class="btn" id="cols">
<span class="icon" data-i="grid">
</span>Columns</button>
<button class="btn" id="saved">
<span class="icon" data-i="receipt">
</span>Saved Finds</button>
<button class="reset" id="reset">Reset</button>
<span class="spacer">
</span>
<button class="btn" id="csv">
<span class="icon" data-i="download">
</span>Export CSV</button>
</div>
  <div class="chiprow" id="chips">
</div>
  <div id="registerSummary" hidden>
<div class="summary" id="stats">
</div>
<div class="reginfo">
<span id="sequenceLabel"></span>
<button class="btn small" id="gaps">Gaps only</button>
</div>
</div>
  <div class="tablewrap">
<table class="records" id="records">
<thead id="thead">
</thead>
<tbody id="tbody">
</tbody>
</table>
</div>
  <div class="pagination">
<span id="showing">
</span>
<div>
<select id="size" aria-label="Rows per page">
<option value="10">10 per page</option>
<option value="20" selected>20 per page</option>
<option value="50">50 per page</option>
</select>
<button class="btn" id="first" aria-label="First page">«</button>
<button class="btn" id="prev" aria-label="Previous page">‹</button>
<button class="btn pagecurrent" id="pageNum" disabled>1</button>
<button class="btn" id="next" aria-label="Next page">›</button>
<button class="btn" id="last" aria-label="Last page">»</button>
</div>
</div>
 </section>
 <div class="demofoot">
<span id="scopeLabel"></span>
<span id="currencyLabel"></span>
</div>
<dialog id="modal" aria-labelledby="modalTitle"><div class="modalhead"><h2 id="modalTitle"></h2><button class="btn small" id="close" aria-label="Close dialog">×</button></div><div class="modalbody" id="modalBody"></div><div class="modalfoot" id="modalFoot"></div></dialog><div id="toast" class="toast" role="status" hidden></div></div><img alt="" hidden src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==" onload="if(window.ideaPosRegisterInit){window.ideaPosRegisterInit()}else if(!document.getElementById('idea-pos-register-script')){var s=document.createElement('script');s.id='idea-pos-register-script';s.src='/zenithstatic/js/pos-transaction-register.js?v=${ec.resource.getLocationReference('component://zenith-erp-app/screen/zenithstatic/js/pos-transaction-register.js').getLastModified()?c}';document.head.appendChild(s)}"/>
