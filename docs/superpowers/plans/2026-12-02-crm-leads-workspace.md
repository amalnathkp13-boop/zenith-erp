# CRM Leads Workspace Implementation Plan

**Goal:** Implement the supplied four-page Leads report inside the current ERP content area, preserving the entire navbar, sidebar, CRM tabs and footer.
**Architecture:** Retain Moqui XML forms and existing services for mutations and advanced capabilities. Add a scoped server-rendered directory and side panel on Leads, a small typed organization-owned technical-needs entity, and server-side query aggregation. Native forms and GET navigation work on both Bootstrap /apps and Quasar /qapps; scoped CSS and optional progressive keyboard enhancement only.
**Tech Stack:** Moqui XML/Groovy, FreeMarker, existing ERP CSS tokens, PostgreSQL; disposable Puppeteer acceptance.
**Spec:** User-supplied ZcERP_CRM_Leads_UI_Implementation_Report.pdf, read 02 Dec 2026; direct user instruction keeps navbar/sidebar constant. Reference shell is illustrative and must not be copied. No approval pause is needed: the user explicitly requested implementation and a PR.

## Constraints
- No shared shell markup/style/tab changes. New asset loading scoped to Leads.
- Preserve original routes, API contracts, imports/exports, creation/retry/save-and-add, saved views, attribution corrections, owner assignment, status transitions and real conversion.
- Active organization predicates on every new data read/write; write access server checked. No production writes. Read-only actions do not mutate CRM records.
- Existing EditLead remains accessible for all advanced data and operations. Default directory is seven columns/cards, not a replacement data contract.
- New nullable technical-needs data is additive; no existing lead content is rewritten.
- Attention means open lead with scheduled activity due today/overdue or no scheduled next activity; explicit UI explanation. Metrics and filters use identical cohorts.

## Tasks
- [x] Backend: additive LeadTechnicalNeeds entity and guarded save service; workspace query/metrics/detail model; preserve legacy query/export filters and date cohorts including Dashboard PR #361 contracts without depending on unmerged code.
- [x] Leads UI: compact header/actions, total/attention/qualified/open estimate cards, saved views/search/status/advanced filters, list/board, pagination; native three-tab record drawer with overview, technical needs and activities; existing advanced record route retained.
- [x] Verification: synthetic fixtures and real backend/UI round trips both shells; filter/export parity, owner and technical persistence, schedule/note/complete, real conversion, tenant/role guards, keyboard/responsive shell identity checks; wire CI.
- [ ] Fresh branch review, guards, PR closing the issue, staging checks green; do not merge/deploy.

## Data contract
New script `CrmLeadWorkspace.groovy` executes at the END of existing Leads actions, publishes `ws`, overrides `leadList` and count/pagination metadata for existing native advanced list and ExportList rerun.
`ws` = {metrics:{total,attention,qualified,openValue}, rows:[{leadId,name,business,city,statusId,statusLabel,interest,value,ownerName,sourceName,nextActivity:{activityId,subject,dueLabel,overdue},url}], boards:[{statusId,label,rows}], pagination:{pageIndex,pageSize,total,pageCount,previousUrl,nextUrl}, filters:{workspaceView,searchText,statusId,leadSourceId,interestCategory,assignedToUserId,viewMode}, urls:{base,newLead,importCsv,closeDrawer,exportCsv,exportXlsx}, savedViews:[{filterId,name,url}], options:{statuses,sources,owners}, selected, technical, activities, selectedStatusChoices, conversionOptions, selectedOwner, recordTab, canWrite, canCompleteIds, error}.
Use `workspaceView` all/mine/attention/qualified/unassigned; `viewMode` list/board; `selectedLeadId` and `recordTab` overview/technical/activity. Directory URLs preserve current list/date filters and actual apps/qapps shell. qvt fragments arrive through /apps/...qvt, so detect render mode, not only request URI.
Legacy field operators still honored; explicit tenant condition cannot be overridden. `pageNoLimit` export reruns must fetch the complete filtered cohort. Search matches contact name, company and mobile/phone using OR. Existing saved CRM filters keep schema, with additional workspace/search/mode keys allowlisted for Leads only.

Backend owns CrmEntities.xml, new script + service files, CrmServices.xml saved-view changes only. UI owns Leads.xml, new template/CSS/optional JS. Root coordinates Crm.xml export allowlist and CI/smoke integration. Tests own new test/fixture files.

## Review focus
- Complete-PK `.one()` can ignore extra predicates; explicitly verify ownership or use bounded lists.
- EntityList predicates must return Boolean; avoid Groovy-truth timestamps.
- Quasar replaces stylesheet links with m-stylesheet: self-close tags inside one root; user text in v-pre.
- Forms and exports retain combined search/source/status/owner/date/cohort/attention filters.
- Converted/lost leads do not count as open potential/attention; no unrecorded currency is assumed.

## Scope extension: Pipeline in the same PR

The user supplied ZcERP_CRM_Leads_Pipeline_UI_Report.pdf and explicitly requested both changes in one PR. This supplements the detailed Leads report; it does not replace its technical-needs/drawer requirements. Continue the same branch and issue.

- [x] Improve only Pipeline content: compact header, four opportunity KPIs, period/owner/search/stage filters and saved views, board/list toggle over the exact same filtered opportunity records. Cards include value/currency, probability, expected close, human owner and next task. Retain native detailed opportunity operations and exports.
- [x] New opportunity supports direct qualified deal or deliberate handoff from an existing qualified lead. Prefill known lead contact/business/value/owner without retyping. Use existing guarded conversion, customer-match review and opportunity services. Preserve leadId relationship/source history; do not put enquiry records on the deal board. Additional opportunities for an existing contact remain possible without re-running conversion.
- [x] Verify board/list/filter/export parity; qualified-only handoff and direct creation; actual linked customer/opportunity, stage and won/lost reasons, detail routes, read-only/org isolation and responsive shell identity.

Pipeline backend owns new `CrmPipelineWorkspace.groovy`, `PipelineWorkspaceServices.xml`, optional new acceptance test/fixture. Pipeline UI owns `Pipeline.xml`, new scoped `PipelineWorkspace.ftl` and assets. Existing CrmServices.xml is being edited for Leads saved-view validation by root; avoid concurrent edits without coordination. Root owns integration, issue/PR and final validation. Existing EditOpportunity remains canonical detail route; no new shared shell or navigation.

## Verification handoff

PR #364 contains both reports on `feat/crm-leads-workspace`. Implementation and static review are complete. Disposable runs have verified the standard Leads interface, all Quasar Leads groups, real customer/deal conversion, permissions, responsive navigation, and editing pre-existing technical values across interfaces. Pipeline creation, replay safety and explicit outcomes have passed on the standard interface; the final complete Pipeline and GitHub staging runs remain the completion gate. CI retains the existing create/drag/audit smoke and exercises the new on-demand primary action.

Acceptance also reproduced a pre-existing opportunity close-date timezone defect in both Pipeline creation and the existing detail editor: a submitted 9 December became 7 December on reload for a US/Central user with an Asia/Kolkata JVM. Matching the date-time entity with Timestamp service parameters and normalizing source lead calendar dates preserves caller midnight. The targeted regression now verifies POST 9 December, database 9 December 06:00 UTC, and the detail editor still showing 9 December. Full Pipeline/CI verification remains the final gate.

Final local acceptance passed both Pipeline interfaces (11 workflow groups), Quasar Leads (14 groups), the standard Leads workflows, prefilled cross-interface editing and exact cleanup. GitHub staging on 68800885 passed the full existing regression suite, including opportunity creation/drag/audit. Final visual review found the shared 700px table minimum clipping phone cards; page-scoped overrides now pass all 8 module/interface/phone-tablet geometry cases, with every cell visible and tablet columns scrollable. The final updated commit must pass staging before the PR is made ready; no merge or deployment is part of this task.
