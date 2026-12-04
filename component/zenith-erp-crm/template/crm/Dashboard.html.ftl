<#macro action url label extraClass="">
    <#if url?has_content><a class="${extraClass?html}" href="${url?html}">${label?html}</a></#if>
</#macro>
<#macro metric key title count detail url destination tone icon>
    <article class="zcrm-metric" data-metric="${key}">
        <span class="zcrm-dashboard-icon zcrm-tone-${tone}" aria-hidden="true"><i class="fa fa-${icon}"></i></span>
        <div>
            <h4>${title?html}</h4>
            <strong class="zcrm-kpi-value">${(count!"—")?string?html}</strong>
            <p>${detail?html}</p>
            <@action url=url label=destination />
        </div>
    </article>
</#macro>
<#assign range = dash.range!{}, links = dash.links!{}, perms = dash.permissions!{}, kpis = dash.kpis!{}>
<#assign dashboardUrl = links.dashboard!"", period = range.period!"today">
<#assign presets = {"today":"Today", "week":"This Week", "month":"This Month", "year":"This Year", "all":"All Time"}>
<div>
    <link rel="stylesheet" href="/zenithstatic/css/crm-dashboard.css?v=2"/>
    <div class="zcrm-dashboard" v-pre data-period="${period?html}">
    <header class="zcrm-dashboard-header">
        <div>
            <h3>CRM Dashboard</h3>
            <p>Track your leads, deals and customer activities.</p>
        </div>
        <div class="zcrm-dashboard-filters">
            <details class="zcrm-dashboard-date"<#if period == "custom"> open</#if>>
                <summary>
                    <i class="fa fa-calendar" aria-hidden="true"></i>
                    ${(range.label!"Date range")?html}
                </summary>
                <form id="crm-dashboard-range" method="get"<#if dashboardUrl?has_content> action="${dashboardUrl?html}"</#if>>
                    <input type="hidden" name="period" value="custom">
                    <label>Start date <input name="startDate" type="date" value="${(range.startDate!"")?string?html}" required></label>
                    <label>End date <input name="endDate" type="date" value="${(range.endDate!"")?string?html}" required></label>
                    <button type="submit">Apply</button>
                </form>
            </details>
            <nav class="zcrm-dashboard-periods" aria-label="Dashboard date presets">
                <#list presets as value, title>
                    <a href="${dashboardUrl?html}?period=${value}"<#if period == value> aria-current="true"</#if>>${title?html}</a>
                </#list>
            </nav>
        </div>
    </header>

    <#if (dash.error!"")?has_content>
        <div class="zcrm-error" role="alert">
            <p>${dash.error?html}</p>
            <@action url=links.refresh!(dashboardUrl + "?period=" + period) label="Retry" />
        </div>
    <#elseif dash.missingOrg!false>
        <p class="zcrm-empty">Select an organization to view its CRM dashboard.</p>
    <#else>
        <#assign leadDetail = "Created in range" >
        <#if (kpis.leadComparison!"")?has_content>
            <#assign leadDetail = kpis.leadComparison?string + (period != "all" && (range.comparisonLabel!"")?has_content)?then(" · " + range.comparisonLabel, "")>
        </#if>
        <section class="zcrm-dashboard-metrics" aria-label="CRM summary">
            <@metric key="newLeads" title="New Leads" count=(perms.leads!false)?then(kpis.newLeads!"—","—")
                detail=(perms.leads!false)?then(leadDetail,"Lead access required")
                url=links.leads!"" destination="View leads" tone="green" icon="users"/>
            <@metric key="activeDeals" title="Active Deals" count=(perms.deals!false)?then(kpis.activeDeals!"—","—")
                detail=(perms.deals!false)?then("Expected to close in range · " + (kpis.pipelineValue!"—")?string,"Deal access required")
                url=links.activeDeals!"" destination="View active deals" tone="blue" icon="cubes"/>
            <@metric key="wonDeals" title="Won Deals" count=(perms.deals!false)?then(kpis.wonDeals!"—","—")
                detail=(perms.deals!false)?then("Won in range · " + (kpis.wonValue!"—")?string,"Deal access required")
                url=links.wonDeals!"" destination="View won deals" tone="green" icon="trophy"/>
            <@metric key="overdue" title="Overdue Follow-ups" count=(perms.activities!false)?then(kpis.overdue!"—","—")
                detail=(perms.activities!false)?then("Incomplete and past due in range","Activity access required")
                url=links.overdue!"" destination="View overdue follow-ups"
                tone=((kpis.overdue!0) != 0)?then("red","neutral") icon="calendar"/>
        </section>

        <div class="zcrm-dashboard-grid">
            <section class="zcrm-dashboard-panel" aria-labelledby="crm-dashboard-pipeline-heading">
                <div class="zcrm-dashboard-panel-heading">
                    <h4 id="crm-dashboard-pipeline-heading">Sales Pipeline</h4>
                    <@action url=links.activeDeals!"" label="View pipeline" />
                </div>
                <#if !(perms.deals!false)>
                    <p class="zcrm-empty">Deal access is required to view the pipeline.</p>
                <#elseif (kpis.activeDeals!0) == 0>
                    <p class="zcrm-empty">No open deals are expected to close in this range. <@action url=links.createDeal!"" label="Create a deal" /></p>
                <#else>
                    <p class="zcrm-dashboard-caption">Open deals expected to close in range · ${(kpis.pipelineValue!"—")?string?html} total</p>
                    <ul class="zcrm-dashboard-stages">
                        <#list dash.stages![] as stage>
                            <li class="zcrm-dashboard-stage" data-stage-id="${(stage.id!"")?html}">
                                <div>
                                    <#if (stage.url!"")?has_content>
                                        <@action url=stage.url label=stage.label />
                                    <#else>
                                        <span>${stage.label?html}</span>
                                    </#if>
                                    <strong><span class="zcrm-stage-count">${stage.count?string?html}</span> deals</strong>
                                </div>
                                <div class="zcrm-dashboard-stage-track" aria-hidden="true">
                                    <span style="width:${stage.percent?c}%"></span>
                                </div>
                                <span class="zcrm-stage-value">${stage.value?string?html}</span>
                            </li>
                        </#list>
                    </ul>
                </#if>
            </section>

            <section class="zcrm-dashboard-panel" aria-labelledby="crm-dashboard-trend-heading">
                <div class="zcrm-dashboard-panel-heading">
                    <h4 id="crm-dashboard-trend-heading">Lead Trend</h4>
                    <@action url=links.leads!"" label="View leads" />
                </div>
                <#assign trend = dash.trend![]>
                <#if !(perms.leads!false)>
                    <p class="zcrm-empty">Lead access is required to view the trend.</p>
                <#elseif (kpis.newLeads!0) == 0 || !trend?has_content>
                    <p class="zcrm-empty">No leads were created in this range. <@action url=links.addLead!"" label="Add a lead" /></p>
                <#else>
                    <p class="zcrm-dashboard-caption">Leads created in the selected range</p>
                    <#assign peak = 1>
                    <#list trend as bucket>
                        <#if bucket.count gt peak><#assign peak = bucket.count></#if>
                    </#list>
                    <#assign chartStart = 40, chartWidth = 504, baseline = 132, chartHeight = 108>
                    <#assign coordinates = []>
                    <#list trend as bucket>
                        <#assign x = (trend?size == 1)?then(chartStart + chartWidth / 2, chartStart + chartWidth * bucket?index / (trend?size - 1))>
                        <#assign y = baseline - chartHeight * bucket.count / peak>
                        <#assign coordinates += [{"x": x?round, "y": y?round}]>
                    </#list>
                    <svg class="zcrm-dashboard-trend" viewBox="0 0 560 148" role="img" aria-label="Lead creation trend. Use View lead counts by period for the underlying counts.">
                        <line x1="40" x2="544" y1="24" y2="24"/>
                        <line x1="40" x2="544" y1="78" y2="78"/>
                        <line x1="40" x2="544" y1="132" y2="132"/>
                        <text x="34" y="29" text-anchor="end">${peak?string?html}</text>
                        <text x="34" y="137" text-anchor="end">0</text>
                        <polygon points="${coordinates?first.x?c},132 <#list coordinates as point>${point.x?c},${point.y?c} </#list>${coordinates?last.x?c},132"/>
                        <polyline points="<#list coordinates as point>${point.x?c},${point.y?c}<#sep> </#sep></#list>"/>
                        <#list coordinates as point>
                            <circle cx="${point.x?c}" cy="${point.y?c}" r="3.5">
                                <title>${trend[point?index].label?html} · ${trend[point?index].count?string?html} leads</title>
                            </circle>
                        </#list>
                    </svg>
                    <div class="zcrm-dashboard-chart-labels" aria-hidden="true">
                        <span>${trend?first.label?html}</span>
                        <#if trend?size gt 1><span>${trend?last.label?html}</span></#if>
                    </div>
                    <details class="zcrm-dashboard-trend-data">
                        <summary>View lead counts by period</summary>
                        <table>
                            <caption>Leads created per period</caption>
                            <thead><tr><th scope="col">Period</th><th scope="col">Leads</th></tr></thead>
                            <tbody><#list trend as bucket><tr><th scope="row">${bucket.label?html}</th><td>${bucket.count?string?html}</td></tr></#list></tbody>
                        </table>
                    </details>
                </#if>
            </section>

            <section class="zcrm-dashboard-panel zcrm-dashboard-upcoming" aria-labelledby="crm-dashboard-upcoming-heading">
                <div class="zcrm-dashboard-panel-heading">
                    <h4 id="crm-dashboard-upcoming-heading">Upcoming Follow-ups</h4>
                    <@action url=links.upcoming!"" label="View all follow-ups" />
                </div>
                <#if !(perms.activities!false)>
                    <p class="zcrm-empty">Activity access is required to view follow-ups.</p>
                <#elseif !(dash.upcoming![])?has_content>
                    <p class="zcrm-empty">No upcoming follow-ups are due in this range. <@action url=links.addActivity!"" label="Schedule a follow-up" /></p>
                <#else>
                    <ul class="zcrm-dashboard-records">
                        <#list dash.upcoming as item>
                            <#assign priority = item.priority!"Normal">
                            <li class="zcrm-dashboard-record" data-record-id="${item.id?html}">
                                <div>
                                    <#if (item.url!"")?has_content>
                                        <@action url=item.url label=item.subject />
                                    <#else>
                                        <strong>${item.subject?html}</strong>
                                    </#if>
                                    <span class="zcrm-dashboard-caption">${(item.customer!"Unlinked customer")?html} · ${(item.type!"Follow-up")?html}</span>
                                </div>
                                <span class="zcrm-dashboard-badge zcrm-tone-${(["high","medium","urgent"]?seq_contains(priority?lower_case))?then("amber","neutral")}">${priority?html}</span>
                                <span>${item.dueLabel?html}</span>
                            </li>
                        </#list>
                    </ul>
                </#if>
            </section>

            <section class="zcrm-dashboard-panel zcrm-dashboard-recent" aria-labelledby="crm-dashboard-recent-heading">
                <div class="zcrm-dashboard-panel-heading">
                    <h4 id="crm-dashboard-recent-heading">Recent Deals</h4>
                    <@action url=links.recentDeals!"" label="View all deals" />
                </div>
                <#if !(perms.deals!false)>
                    <p class="zcrm-empty">Deal access is required to view recent deals.</p>
                <#elseif !(dash.recentDeals![])?has_content>
                    <p class="zcrm-empty">No deals were created or updated in this range.</p>
                <#else>
                    <ul class="zcrm-dashboard-records">
                        <#list dash.recentDeals as deal>
                            <li class="zcrm-dashboard-record" data-record-id="${deal.id?html}">
                                <div>
                                    <#if (deal.url!"")?has_content>
                                        <@action url=deal.url label=deal.name />
                                    <#else>
                                        <strong>${deal.name?html}</strong>
                                    </#if>
                                    <span class="zcrm-dashboard-caption">${(deal.customer!"Unlinked customer")?html} · ${(deal.source!"No source")?html}</span>
                                </div>
                                <span class="zcrm-dashboard-badge zcrm-tone-${(deal.won!false)?then("green","blue")}">${deal.stage?html}</span>
                                <div><strong>${deal.value?string?html}</strong><span class="zcrm-dashboard-caption">${(deal.updatedLabel!"")?html}</span></div>
                            </li>
                        </#list>
                    </ul>
                </#if>
            </section>
        </div>

        <div class="zcrm-dashboard-grid zcrm-dashboard-bottom">
            <section class="zcrm-dashboard-panel" aria-labelledby="crm-dashboard-insights-heading">
                <div class="zcrm-dashboard-panel-heading">
                    <h4 id="crm-dashboard-insights-heading">AI Insights</h4>
                    <@action url=links.refresh!"" label="Refresh" />
                </div>
                <p class="zcrm-dashboard-caption">Rule-based recommendations from CRM records · ${(range.label!"Selected range")?html}.<#if (dash.generatedAt!"")?has_content> Last generated ${dash.generatedAt?string?html}.</#if></p>
                <#if (dash.insightError!"")?has_content>
                    <p class="zcrm-empty">${dash.insightError?html}</p>
                <#elseif !(dash.insights![])?has_content>
                    <p class="zcrm-empty">There isn’t enough CRM data in this range to generate an insight.</p>
                <#else>
                    <ul class="zcrm-dashboard-insights">
                        <#list dash.insights as insight>
                            <li class="zcrm-insight">
                                <strong>${insight.title?html}</strong>
                                <p>${insight.body?html}</p>
                                <p class="zcrm-insight-evidence">${insight.evidence?html}</p>
                                <#if (insight.url!"")?has_content><a href="${insight.url?html}" aria-label="View Details: ${insight.title?html}">View Details</a></#if>
                            </li>
                        </#list>
                    </ul>
                </#if>
            </section>

            <section class="zcrm-dashboard-panel" aria-labelledby="crm-dashboard-actions-heading">
                <div class="zcrm-dashboard-panel-heading">
                    <h4 id="crm-dashboard-actions-heading">Quick Actions</h4>
                </div>
                <#assign quickActions = {"addLead":"Add Lead", "addActivity":"Add Activity", "createDeal":"Create Deal", "addContact":"Add Contact"}>
                <#assign unavailableAction = false>
                <div class="zcrm-dashboard-quick">
                    <#list quickActions as route,title>
                        <#if (links[route]!"")?has_content>
                            <@action url=links[route] label=title extraClass=(route == "addLead")?then("zcrm-dashboard-primary","") />
                        <#else>
                            <#assign unavailableAction = true>
                            <button type="button" disabled>${title?html}</button>
                        </#if>
                    </#list>
                </div>
                <#if unavailableAction>
                    <p class="zcrm-dashboard-caption">You don’t have permission to use the disabled actions.</p>
                </#if>
            </section>
        </div>
    </#if>
    </div>
</div>
