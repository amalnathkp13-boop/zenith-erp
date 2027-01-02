# zenith-erp-quality

Quality control and checks over inventory.

Part of the **ZetaERP / Zenith** multi-tenant POS/ERP (Moqui 4.0). It renders on **/apps** (Bootstrap) and **/qapps** (Quasar) wherever it has screens.

- **Depends on:** base, inventory
- **Contents:** 8 screen file(s) · 1 service file(s) · 1 entity file(s) · 1 data file(s)
- **Screens** (`screen/`): Certificates.xml, EditInspection.xml, EditNcr.xml, Inspections.xml, NonConformances.xml, Parameters.xml, Quality.xml, Templates.xml
- **Services** (`service/`): QualityServices.xml
- **Entities** (`entity/`, namespace `zenith.erp.quality`) · **Seed/demo data** (`data/`)

> Cross-cutting conventions — org isolation (`organizationPartyId` scoping + IDOR guards), the two render surfaces, and the four lint guards — are documented in the repo-root `CLAUDE.md` and `CONTRIBUTING.md`. Do not edit billing paths without a no-op-safe check for live tenants.
