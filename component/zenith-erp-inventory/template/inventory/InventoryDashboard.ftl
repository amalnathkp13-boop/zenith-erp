<#-- Inventory dashboard. Figures come from the actions in InventoryDashboard.xml; styles are in inventory-dashboard.css. -->
<#assign period = {'today':'today', 'week':'this week', 'month':'this month', 'year':'this year', 'all':'so far'}[presetActive!'custom']!'on these dates'>
<#macro icon name><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><#switch name>
<#case 'box'><path d="m12 3 9 5-9 5-9-5 9-5ZM3 8v9l9 5 9-5V8M12 13v9"/><#break>
<#case 'rupee'><path d="M6 4h12M6 9h12M6 4h4a5 5 0 0 1 0 10H6l8 7"/><#break>
<#case 'in'><path d="M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4"/><#break>
<#case 'out'><path d="M12 15V3M7 8l5-5 5 5M4 17v4h16v-4"/><#break>
<#case 'low'><path d="M12 4 2.5 20h19L12 4ZM12 10v4M12 17v.1"/><#break>
<#case 'empty'><circle cx="12" cy="12" r="9"/><path d="m6 6 12 12"/><#break>
<#case 'clock'><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/><#break>
<#case 'tag'><path d="M3 12V4h8l10 10-8 8L3 12ZM7.5 8.5v.1"/><#break>
<#case 'list'><path d="M6 3h9l4 4v14H6zM9 11h7M9 15h7"/><#break>
<#case 'move'><path d="M4 8h16m-4-4 4 4-4 4M20 16H4m4-4-4 4 4 4"/><#break>
<#case 'edit'><path d="M4 20h4L19 9l-4-4L4 16v4ZM13 7l4 4"/><#break>
<#case 'search'><circle cx="11" cy="11" r="7"/><path d="m16 16 5 5"/><#break>
<#case 'trend'><path d="m3 17 6-6 4 4 8-9M15 6h6v6"/><#break>
</#switch></svg></#macro>
<#macro todo href ic tone count label><a class="ivd-todo ivd-${(count == 0)?then('zero', tone)}" href="${href?html}"><span class="ivd-ic"><@icon ic/></span><strong>${count?string(',##0')}</strong><span>${label}</span></a></#macro>
<link rel="stylesheet" href="/zenithstatic/css/inventory-dashboard.css?v=9"/>
<div class="inv-dashboard ivd" v-pre>
<header class="ivd-header">
    <div><h1>Inventory Dashboard</h1><p>Your stock and what needs attention.<#if warehouseScopeLabel?has_content && warehouseOptions?size lt 2> Stock shown for ${warehouseScopeLabel?html}.</#if></p></div>
    <div class="ivd-filters">
        <#if (warehouseOptions?size > 1)>
        <form class="ivd-warehouse" method="get" action=".">
            <select name="dashFacilityId" aria-label="Warehouse" onchange="this.form.submit()">
                <option value="">All warehouses</option>
                <#list warehouseOptions as w><option value="${w.facilityId?html}"<#if dashFacilityId == w.facilityId> selected</#if>>${((w.facilityName!'')?trim?has_content)?then(w.facilityName!'', 'Warehouse ' + w.facilityId)?html}</option></#list>
            </select>
            <input type="hidden" name="dashDate" value="${(dashDate!'')?html}"/><input type="hidden" name="dashDateTo" value="${(dashDateTo!'')?html}"/><input type="hidden" name="dateMode" value="${(dateMode!'')?html}"/>
        </form>
        </#if>
        <nav class="ivd-periods" aria-label="Dashboard dates">
            <#list {'today':['Today', urlToday], 'week':['This Week', urlWeek], 'month':['This Month', urlMonth], 'year':['This Year', urlYear], 'all':['All Time', urlAll]} as key, tab>
            <a href="${tab[1]?html}"<#if presetActive == key> aria-current="true"</#if>>${tab[0]}</a>
            </#list>
            <details class="ivd-date">
                <summary<#if presetActive == 'custom'> aria-current="true"</#if>><i class="fa fa-calendar" aria-hidden="true"></i>${(presetActive == 'custom')?then(mvWindowLabel, 'Custom')}</summary>
                <form method="get" action="."><input type="hidden" name="dashFacilityId" value="${dashFacilityId?html}"/><input type="hidden" name="dateMode" value="custom"/>
                    <label>From<input type="date" name="dashDate" value="${(dashDate!'')?html}" required></label>
                    <label>To<input type="date" name="dashDateTo" value="${(dashDateTo!'')?html}" required></label>
                    <button type="submit">Show</button>
                </form>
            </details>
        </nav>
    </div>
</header>
<#if dateNotice?has_content><p class="ivd-notice" role="alert">${dateNotice?html} Showing today.</p></#if>

<#if showKpis>
<div class="ivd-kpis">
    <a class="ivd-kpi" href="${qaLevels?html}"><span class="ivd-label">Current Stock Value</span><strong>₹${stockValueDispK}</strong>
        <small>${totalUnitsDisp} units<#if !unitsDeltaZero>, ${unitsDeltaAbsDisp} ${unitsDeltaUp?then('more','fewer')} than 7 days ago</#if></small><span class="ivd-more">View stock</span><span class="ivd-ic ivd-blue"><@icon 'rupee'/></span></a>
    <a class="ivd-kpi" href="${qaProducts?html}"><span class="ivd-label">Total Items</span><strong>${totalItemsDisp}</strong>
        <small>${productsInStockDisp} in stock now</small><span class="ivd-more">View products</span><span class="ivd-ic ivd-violet"><@icon 'box'/></span></a>
    <a class="ivd-kpi" href="${qaRecent?html}"><span class="ivd-label">Stock In</span><strong>${weekInDisp}</strong>
        <small>units came in ${period}</small><span class="ivd-more">View movements</span><span class="ivd-ic ivd-green"><@icon 'in'/></span></a>
    <a class="ivd-kpi" href="${qaRecent?html}"><span class="ivd-label">Stock Out</span><strong>${weekOutDisp}</strong>
        <small>units went out ${period}</small><span class="ivd-more">View movements</span><span class="ivd-ic ivd-amber"><@icon 'out'/></span></a>
</div>
</#if>

<nav class="ivd-actions" aria-label="Shortcuts">
    <#if invCanWrite!false><a class="ivd-add" href="${qaProducts?html}"><@icon 'box'/>Add product</a></#if>
    <a href="${qaReceive?html}"><@icon 'in'/>Receive stock</a>
    <a href="${qaTransfer?html}"><@icon 'move'/>Move stock</a>
    <a href="${qaAdjust?html}"><@icon 'edit'/>Correct a count</a>
    <a href="${qaLevels?html}"><@icon 'search'/>Check stock</a>
    <a href="${qaForecast?html}"><@icon 'trend'/>Sales forecast</a>
</nav>

<#if showHealth>
<section class="ivd-card ivd-attention">
    <header><h2>Needs attention</h2><span>Click a box to see the list</span></header>
    <#if lowStockCount + outOfStockCount + expiringSoon + missingPrice + compTotal == 0><p class="ivd-done">Nothing to fix. Your stock is in good shape.</p></#if>
    <div class="ivd-todos">
        <@todo href=qaOutOfStock ic='empty' tone='red' count=outOfStockCount label='Out of stock'/>
        <@todo href=qaLowstock ic='low' tone='amber' count=lowStockCount label='Low Stock Items'/>
        <@todo href=qaExpiring ic='clock' tone='amber' count=expiringSoon label='Expired or expiring soon'/>
        <@todo href=qaNoPrice ic='tag' tone='blue' count=missingPrice label='No selling price'/>
        <@todo href=qaIncomplete ic='list' tone='blue' count=compTotal label='Missing details'/>
    </div>
</section>
</#if>

<div class="ivd-two">
<#if showMovements>
<section class="ivd-card">
    <header><h2>Stock In and Out<small>${mvWindowLabel}</small></h2></header>
    <#if mvHasUnits>
    <div id="inventoryOverviewChart"></div>
    <img alt="" style="display:none" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" onload="zInventoryChart(this,function(){var el=document.getElementById('inventoryOverviewChart');if(!el||el.dataset.ready)return;el.dataset.ready='true';zInventoryFitChart(el,{chart:{type:'bar',height:330,toolbar:{show:false},fontFamily:'Inter, sans-serif'},series:[{name:'Stock In',data:${mvInJson}},{name:'Stock Out',data:${mvOutJson}}],xaxis:{categories:${mvLabelsJson},tickAmount:8,labels:{rotate:0,hideOverlappingLabels:true,style:{colors:'#667085'}},axisTicks:{show:false},axisBorder:{color:'#EAECF0'}},colors:['#17B26A','#F79009'],plotOptions:{bar:{columnWidth:Math.min(55,${mvBucketCount}*9+4)+'%',borderRadius:3}},dataLabels:{enabled:false},legend:{position:'top',horizontalAlign:'left',markers:{radius:3}},yaxis:{min:0,forceNiceScale:true,labels:{style:{colors:'#667085'},formatter:function(v){return Math.round(v*100)/100;}}},grid:{borderColor:'#EAECF0',strokeDashArray:3},tooltip:{theme:'light'}});})"/>
    <#else>
    <div class="ivd-empty ivd-chart-empty"><span class="ivd-ic ivd-blue"><@icon 'move'/></span><strong>No stock moved</strong><p>Receive, sell or move stock and it will show here.</p><#if presetActive != 'all'><a href="${urlAll?html}">Show all time</a></#if></div>
    </#if>
</section>
</#if>
<#if showRecent>
<section class="ivd-card">
    <header><h2>Latest movements<small>${mvWindowLabel}</small></h2><a href="${qaRecent?html}">View all</a></header>
    <#if recentMovesHas>
    <ul class="ivd-list">
        <#list recentMoves as r><#if r?index lt 6>
        <li><span class="ivd-ic ivd-${r.isIn?then('green','amber')}"><@icon r.isIn?then('in','out')/></span>
            <div><strong>${r.name?html}</strong><small>${r.isIn?then('Stock In','Stock Out')}, ${r.dateDisp}</small></div>
            <div class="ivd-num"><strong>${r.qtyDisp}</strong><small>${r.amtDisp}</small></div></li>
        </#if></#list>
    </ul>
    <#else><div class="ivd-empty"><p>No stock movements in this period.</p></div></#if>
</section>
</#if>
</div>

<div class="ivd-two">
<#if showLowstock>
<section class="ivd-card">
    <header><h2>Low Stock Items<small>At or below the reorder level you set</small></h2><a href="${qaLowstock?html}">View all</a></header>
    <#if lowStockList?has_content>
    <ul class="ivd-list">
        <#list lowStockList as l><#if l?index lt 6>
        <li><div><strong>${l.name?html}</strong><span class="ivd-bar ivd-red"><i style="width:${l.pct}%"></i></span></div>
            <div class="ivd-num"><strong>${l.qohDisp} left</strong><small>reorder at ${l.rpDisp}</small></div></li>
        </#if></#list>
    </ul>
    <#else>
    <div class="ivd-empty">
        <#if trackedCount == 0><p>No product has stock tracking turned on, so nothing can be flagged here.</p>
        <#elseif noReorderCount == trackedCount><p>No product has a reorder level yet. Set one and this list will warn you before it runs out.</p>
        <#else><p>Nothing is running low.</p></#if>
        <#if trackedCount == 0 || noReorderCount gt 0><a href="${qaProducts?html}">Open products</a></#if>
    </div>
    </#if>
    <#if noReorderCount gt 0 && noReorderCount != trackedCount><p class="ivd-note">${(noReorderCount == 1)?then('1 tracked product has no reorder level, so it is', noReorderCount?string(',##0') + ' tracked products have no reorder level, so they are')} not checked.</p></#if>
</section>
</#if>
<#if showWarehouse>
<section class="ivd-card">
    <header><h2>Where your stock value is<small>₹${stockValueDispK} in total</small></h2><a href="${qaLevels?html}">View stock</a></header>
    <#if topValueList?has_content>
    <#if (warehouseList?size > 1)>
    <h3>By warehouse</h3>
    <ul class="ivd-list">
        <#list warehouseList as w>
        <li><div><strong>${w.name?html}</strong><span class="ivd-bar ivd-blue"><i style="width:${w.pct}%"></i></span></div>
            <div class="ivd-num"><strong>₹${w.valueDisp}</strong><small>${w.unitsDisp} units</small></div></li>
        </#list>
    </ul>
    <h3>Top products</h3>
    </#if>
    <ul class="ivd-list">
        <#list topValueList as p>
        <li><div><strong>${p.name?html}</strong><span class="ivd-bar ivd-violet"><i style="width:${p.pct}%"></i></span></div>
            <div class="ivd-num"><strong>₹${p.valueDisp}</strong><small>${p.unitsDisp} units</small></div></li>
        </#list>
    </ul>
    <#else><div class="ivd-empty"><p>No stock on hand here.</p><a href="${qaReceive?html}">Receive stock</a></div></#if>
</section>
</#if>
</div>
<p class="ivd-foot"><a href="${urlSettings?html}">Choose what this page shows</a></p>
<img alt="" style="display:none" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" onload="(function(img){var root=img.parentNode,m=location.pathname.match(/^(.*\/Inventory)(?:\/|$)/);if(!m)return;root.querySelectorAll('a').forEach(function(a){var n=(a.getAttribute('href')||'').match(/\/Inventory\/(.*)$/);if(n)a.href=m[1]+'/'+n[1];});root.querySelectorAll('form').forEach(function(f){f.action=location.pathname;});})(this)"/>
</div>
