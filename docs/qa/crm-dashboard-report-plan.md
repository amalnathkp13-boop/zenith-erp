# CRM dashboard report implementation

Source: user-supplied ZetaERP_CRM_Dashboard_UI_UX_Report.pdf, four pages, 02 Dec 2026.

Preserve global shell, tabs, typography and design scale. Update only CRM dashboard content, scoped CSS and necessary drill-down date handling. No production writes or fabricated live figures.

1. Add organization/role-scoped dashboard data and pure aggregation helpers. One validated range (today/week/month/year/custom/all); range inclusive dates, exclusive timestamp end, user timezone. Compare lead creation against preceding equivalent calendar-day period. Open pipeline uses expected close in range; won uses won date; overdue/upcoming uses due date; recent deals use update/create time. Explain each cohort. Configured currency/stage order, mixed-currency safety, no hidden-stage value omissions.
2. Render four KPIs, pipeline/trend, follow-ups/recent deals, evidence-based insights and four permission-aware quick actions. Neutral surfaces and semantic colors, retained purple accent only. Links carry exact date/record cohort. Insufficient data and load errors are explicit.
3. Test boundaries, empty data, currencies, calculation evidence, permissions and organization isolation. Browser-test both shells, responsive widths, date persistence and drill-downs. Existing full acceptance CI must pass.

Data/UI contract: script CrmDashboardData.groovy populates `dash` map with range {period,startDate,endDate,label,comparisonLabel}, generatedAt, error, missingOrg, permissions {leads,deals,activities,contacts,write}, kpis {newLeads,leadComparison,activeDeals,pipelineValue,wonDeals,wonValue,overdue}, stages [{id,label,count,value,percent}], trend [{label,count}], upcoming [{id,subject,customer,type,priority,dueLabel,url}], recentDeals [{id,name,customer,source,stage,value,updatedLabel,url}], insights [{title,body,evidence,url}], links {leads,activeDeals,wonDeals,overdue,upcoming,recentDeals,addLead,addActivity,createDeal,addContact,refresh}. All user/provider strings are escaped in the template. KPI aliases and old data-error selectors can be replaced only alongside their tests, never by removing checks.

## Verification

Run `groovy docs/qa/crm-lifecycle/check-dashboard-aggregation.groovy` from the checkout for currency/missing-value, stage coverage, calendar bucket, DST, invalid range and pinned date checks. The staging workflow runs this using its pinned runtime Groovy classpath.

After booting the disposable stack from `docs/infra/ci/docker-compose.staging.yml`, run `node docs/infra/ci/crm-dashboard-report.mjs http://127.0.0.1:8080`. The harness accepts `COMPOSE_FILE` (or the workflow's `COMPOSE`) and `CRM_DASHBOARD_ARTIFACT_DIR`. It refuses non-loopback hosts and a database without the expected temporary filesystem. Never target presentation or production data.

The browser regression verifies both shells at 390, 768, 1024 and 1440 pixels, four KPI calculations against exact synthetic records, stage order and sum, mixed currencies, date persistence, invalid/empty ranges, exact date/stage cohorts, Find and owner/search preservation, CSV and XLSX row parity, all four real entry dialogs, and restricted-role data/action visibility. Fixture cleanup uses exact synthetic IDs in `finally`. Screenshots are retained as a GitHub workflow artifact.

Local verification on 02 Dec 2026 passed both complete shell workflows and the restricted role; all synthetic records were removed. Four repository source guards and the aggregation/date harness passed. GitHub acceptance remains the final shared-runtime check recorded on the PR.
