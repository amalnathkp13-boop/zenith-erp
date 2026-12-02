# CRM dashboard report implementation

Source: user-supplied ZetaERP_CRM_Dashboard_UI_UX_Report.pdf, four pages, 02 Dec 2026.

Preserve global shell, tabs, typography and design scale. Update only CRM dashboard content, scoped CSS and necessary drill-down date handling. No production writes or fabricated live figures.

1. Add organization/role-scoped dashboard data and pure aggregation helpers. One validated range (today/week/month/year/custom/all); range inclusive dates, exclusive timestamp end, user timezone. Compare lead creation against preceding equivalent calendar-day period. Open pipeline uses expected close in range; won uses won date; overdue/upcoming uses due date; recent deals use update/create time. Explain each cohort. Configured currency/stage order, mixed-currency safety, no hidden-stage value omissions.
2. Render four KPIs, pipeline/trend, follow-ups/recent deals, evidence-based insights and four permission-aware quick actions. Neutral surfaces and semantic colors, retained purple accent only. Links carry exact date/record cohort. Insufficient data and load errors are explicit.
3. Test boundaries, empty data, currencies, calculation evidence, permissions and organization isolation. Browser-test both shells, responsive widths, date persistence and drill-downs. Existing full acceptance CI must pass.

Data/UI contract: script CrmDashboardData.groovy populates `dash` map with range {period,startDate,endDate,label,comparisonLabel}, generatedAt, error, missingOrg, permissions {leads,deals,activities,contacts,write}, kpis {newLeads,leadComparison,activeDeals,pipelineValue,wonDeals,wonValue,overdue}, stages [{id,label,count,value,percent}], trend [{label,count}], upcoming [{id,subject,customer,type,priority,dueLabel,url}], recentDeals [{id,name,customer,source,stage,value,updatedLabel,url}], insights [{title,body,evidence,url}], links {leads,activeDeals,wonDeals,overdue,upcoming,recentDeals,addLead,addActivity,createDeal,addContact,refresh}. All user/provider strings are escaped in the template. KPI aliases and old data-error selectors can be replaced only alongside their tests, never by removing checks.
