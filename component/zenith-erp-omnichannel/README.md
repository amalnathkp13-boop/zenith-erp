# zenith-erp-omnichannel

Omnichannel fulfilment — sales channels, buy-online/pick-up-in-store pick orders, pickup slots and store stock.

Part of the **ZetaERP / Zenith** multi-tenant POS/ERP (Moqui 4.0). It renders on **/apps** (Bootstrap) and **/qapps** (Quasar) wherever it has screens.

- **Depends on:** mantle-udm, base, inventory, stores, sales
- **Contents:** 7 screen file(s) · 1 service file(s) · 1 entity file(s) · 0 data file(s)
- **Screens** (`screen/`): Channels.xml, EditPickOrder.xml, OmnichannelDashboard.xml, PickOrders.xml, PickupSlots.xml, StoreStock.xml, omnichannel.xml
- **Services** (`service/`): OmnichannelServices.xml
- **Entities** (`entity/`, namespace `zenith.erp.omnichannel`) · **Seed/demo data** (`data/`)

> Cross-cutting conventions — org isolation (`organizationPartyId` scoping + IDOR guards), the two render surfaces, and the four lint guards — are documented in the repo-root `CLAUDE.md` and `CONTRIBUTING.md`. Do not edit billing paths without a no-op-safe check for live tenants.
