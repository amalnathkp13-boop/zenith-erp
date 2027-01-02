# zenith-erp-approvals

Generic approval-workflow engine (requests, steps, decisions, delegation, notifications); direct entity mutation is denied and goes through services. Used e.g. by sales-discount approval.

Part of the **ZetaERP / Zenith** multi-tenant POS/ERP (Moqui 4.0). It renders on **/apps** (Bootstrap) and **/qapps** (Quasar) wherever it has screens.

- **Depends on:** framework only (Moqui/Mantle)
- **Contents:** 7 screen file(s) · 1 service file(s) · 1 entity file(s) · 2 data file(s)
- **Screens** (`screen/`): AllRequests.xml, Approvals.xml, Delegations.xml, EditRequest.xml, EditWorkflow.xml, MyApprovals.xml, Workflows.xml
- **Services** (`service/`): ApprovalServices.xml
- **Entities** (`entity/`, namespace `zenith.erp.approvals`) · **Seed/demo data** (`data/`)

> Cross-cutting conventions — org isolation (`organizationPartyId` scoping + IDOR guards), the two render surfaces, and the four lint guards — are documented in the repo-root `CLAUDE.md` and `CONTRIBUTING.md`. Do not edit billing paths without a no-op-safe check for live tenants.
