# zenith-erp-crm

CRM — leads, opportunities, pipeline, activities and follow-ups, with org-scoped activity logging.

Part of the **ZetaERP / Zenith** multi-tenant POS/ERP (Moqui 4.0). It renders on **/apps** (Bootstrap) and **/qapps** (Quasar) wherever it has screens.

- **Depends on:** mantle-udm, mantle-usl, base, contacts, integrations
- **Contents:** 39 screen file(s) · 18 service file(s) · 9 entity file(s) · 3 data file(s)
- **Screens** (`screen/`): Activities.xml, ActivityDetail.xml, ContactDetail.xml, Contacts.xml, Crm.xml, CrmCallLog.xml, CrmExport.xml, CrmSettings.xml, Dashboard.xml, DataPrivacy.xml, … (39 total)
- **Services** (`service/`): ActivityWorkspaceServices.xml, CampaignWorkspaceServices.xml, ContactWorkspaceServices.xml, CrmAssignment.secas.xml, CrmCallServices.xml, CrmLeadIntakeServices.xml, CrmPipelineServices.xml, CrmReminderServices.xml, CrmRotationServices.xml, CrmServices.xml, CrmTargetServices.xml, FollowUpWorkspaceServices.xml, LeadWorkspaceServices.xml, PipelineWorkspaceServices.xml, WaApiServices.xml, WaWorkflowServices.xml, WaWorkspaceServices.xml, WhatsAppServices.xml
- **Entities** (`entity/`, namespace `zenith.erp.crm`) · **Seed/demo data** (`data/`)

> Cross-cutting conventions — org isolation (`organizationPartyId` scoping + IDOR guards), the two render surfaces, and the four lint guards — are documented in the repo-root `CLAUDE.md` and `CONTRIBUTING.md`. Do not edit billing paths without a no-op-safe check for live tenants.
