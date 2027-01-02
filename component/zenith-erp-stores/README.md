# zenith-erp-stores

Multi-store / multi-shop setup and per-store resolution over inventory.

Part of the **ZetaERP / Zenith** multi-tenant POS/ERP (Moqui 4.0). It renders on **/apps** (Bootstrap) and **/qapps** (Quasar) wherever it has screens.

- **Depends on:** mantle-udm, base, inventory
- **Contents:** 3 screen file(s) · 2 service file(s) · 1 entity file(s) · 0 data file(s)
- **Screens** (`screen/`): EditStore.xml, FindStore.xml, stores.xml
- **Services** (`service/`): StoreAccessServices.xml, StoreServices.xml
- **Entities** (`entity/`, namespace `zenith.erp.stores`) · **Seed/demo data** (`data/`)

> Cross-cutting conventions — org isolation (`organizationPartyId` scoping + IDOR guards), the two render surfaces, and the four lint guards — are documented in the repo-root `CLAUDE.md` and `CONTRIBUTING.md`. Do not edit billing paths without a no-op-safe check for live tenants.
