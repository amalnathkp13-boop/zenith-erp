# zenith-erp-barcode

Barcode grids and Code128 label printing for products/inventory, with org-scoped lookups.

Part of the **ZetaERP / Zenith** multi-tenant POS/ERP (Moqui 4.0). It renders on **/apps** (Bootstrap) and **/qapps** (Quasar) wherever it has screens.

- **Depends on:** mantle-udm, base, inventory
- **Contents:** 5 screen file(s) · 1 service file(s) · 1 entity file(s) · 1 data file(s)
- **Screens** (`screen/`): BarcodeDashboard.xml, FindBarcode.xml, LabelTemplates.xml, PrintJobs.xml, barcode.xml
- **Services** (`service/`): BarcodeServices.xml
- **Entities** (`entity/`, namespace `zenith.erp.barcode`) · **Seed/demo data** (`data/`)

> Cross-cutting conventions — org isolation (`organizationPartyId` scoping + IDOR guards), the two render surfaces, and the four lint guards — are documented in the repo-root `CLAUDE.md` and `CONTRIBUTING.md`. Do not edit billing paths without a no-op-safe check for live tenants.
