# zenith-erp-returns

Sales returns / RMA with refunds (including to gift card), over sales and inventory.

Part of the **ZetaERP / Zenith** multi-tenant POS/ERP (Moqui 4.0). It renders on **/apps** (Bootstrap) and **/qapps** (Quasar) wherever it has screens.

- **Depends on:** mantle-udm, base, sales, inventory, giftcard
- **Contents:** 5 screen file(s) · 1 service file(s) · 1 entity file(s) · 0 data file(s)
- **Screens** (`screen/`): EditReturn.xml, FindReturn.xml, ReturnDashboard.xml, ReturnPolicies.xml, returns.xml
- **Services** (`service/`): ReturnServices.xml
- **Entities** (`entity/`, namespace `zenith.erp.returns`) · **Seed/demo data** (`data/`)

> Cross-cutting conventions — org isolation (`organizationPartyId` scoping + IDOR guards), the two render surfaces, and the four lint guards — are documented in the repo-root `CLAUDE.md` and `CONTRIBUTING.md`. Do not edit billing paths without a no-op-safe check for live tenants.
