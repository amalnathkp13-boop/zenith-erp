# zenith-erp-maintenance

Equipment and asset maintenance scheduling.

Part of the **ZetaERP / Zenith** multi-tenant POS/ERP (Moqui 4.0). It renders on **/apps** (Bootstrap) and **/qapps** (Quasar) wherever it has screens.

- **Depends on:** base
- **Contents:** 7 screen file(s) · 1 service file(s) · 1 entity file(s) · 1 data file(s)
- **Screens** (`screen/`): EditEquipment.xml, EditWorkOrder.xml, EquipmentList.xml, Maintenance.xml, MaintenanceDashboard.xml, MaintenancePlans.xml, WorkOrders.xml
- **Services** (`service/`): MaintenanceServices.xml
- **Entities** (`entity/`, namespace `zenith.erp.maintenance`) · **Seed/demo data** (`data/`)

> Cross-cutting conventions — org isolation (`organizationPartyId` scoping + IDOR guards), the two render surfaces, and the four lint guards — are documented in the repo-root `CLAUDE.md` and `CONTRIBUTING.md`. Do not edit billing paths without a no-op-safe check for live tenants.
