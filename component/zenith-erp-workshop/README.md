# zenith-erp-workshop

Workshop and job-work management over contacts, inventory and sales.

Part of the **ZetaERP / Zenith** multi-tenant POS/ERP (Moqui 4.0). It renders on **/apps** (Bootstrap) and **/qapps** (Quasar) wherever it has screens.

- **Depends on:** mantle-udm, base, contacts, inventory, sales
- **Contents:** 5 screen file(s) · 1 service file(s) · 1 entity file(s) · 0 data file(s)
- **Screens** (`screen/`): AmcContracts.xml, EditAmcContract.xml, EditServiceJob.xml, ServiceJobs.xml, workshop.xml
- **Services** (`service/`): WorkshopServices.xml
- **Entities** (`entity/`, namespace `zenith.erp.workshop`) · **Seed/demo data** (`data/`)

> Cross-cutting conventions — org isolation (`organizationPartyId` scoping + IDOR guards), the two render surfaces, and the four lint guards — are documented in the repo-root `CLAUDE.md` and `CONTRIBUTING.md`. Do not edit billing paths without a no-op-safe check for live tenants.
