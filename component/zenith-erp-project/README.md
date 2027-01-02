# zenith-erp-project

Project management — tasks and timelines.

Part of the **ZetaERP / Zenith** multi-tenant POS/ERP (Moqui 4.0). It renders on **/apps** (Bootstrap) and **/qapps** (Quasar) wherever it has screens.

- **Depends on:** mantle-udm, mantle-usl, base
- **Contents:** 4 screen file(s) · 1 service file(s) · 1 entity file(s) · 0 data file(s)
- **Screens** (`screen/`): AllTasks.xml, EditProject.xml, Project.xml, Projects.xml
- **Services** (`service/`): ProjectServices.xml
- **Entities** (`entity/`, namespace `zenith.erp.project`) · **Seed/demo data** (`data/`)

> Cross-cutting conventions — org isolation (`organizationPartyId` scoping + IDOR guards), the two render surfaces, and the four lint guards — are documented in the repo-root `CLAUDE.md` and `CONTRIBUTING.md`. Do not edit billing paths without a no-op-safe check for live tenants.
