# zenith-erp-manufacturing

Manufacturing — bills of materials and production orders over inventory.

Part of the **ZetaERP / Zenith** multi-tenant POS/ERP (Moqui 4.0). It renders on **/apps** (Bootstrap) and **/qapps** (Quasar) wherever it has screens.

- **Depends on:** base, inventory
- **Contents:** 9 screen file(s) · 2 service file(s) · 1 entity file(s) · 1 data file(s)
- **Screens** (`screen/`): BillOfMaterials.xml, EditBom.xml, EditWorkOrder.xml, JobWork.xml, Manufacturing.xml, MrpPlanning.xml, ProductionSchedule.xml, WorkCenters.xml, WorkOrders.xml
- **Services** (`service/`): ManufacturingServices.xml, MrpServices.xml
- **Entities** (`entity/`, namespace `zenith.erp.manufacturing`) · **Seed/demo data** (`data/`)

> Cross-cutting conventions — org isolation (`organizationPartyId` scoping + IDOR guards), the two render surfaces, and the four lint guards — are documented in the repo-root `CLAUDE.md` and `CONTRIBUTING.md`. Do not edit billing paths without a no-op-safe check for live tenants.
