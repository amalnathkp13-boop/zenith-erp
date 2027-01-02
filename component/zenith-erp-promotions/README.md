# zenith-erp-promotions

Promotions and discount rules, over pricing and contacts.

Part of the **ZetaERP / Zenith** multi-tenant POS/ERP (Moqui 4.0). It renders on **/apps** (Bootstrap) and **/qapps** (Quasar) wherever it has screens.

- **Depends on:** mantle-udm, base, pricing, contacts
- **Contents:** 6 screen file(s) · 1 service file(s) · 1 entity file(s) · 0 data file(s)
- **Screens** (`screen/`): EditPromotion.xml, FindCoupon.xml, FindPromotion.xml, PromotionAnalytics.xml, PromotionsDashboard.xml, promotions.xml
- **Services** (`service/`): PromotionServices.xml
- **Entities** (`entity/`, namespace `zenith.erp.promotions`) · **Seed/demo data** (`data/`)

> Cross-cutting conventions — org isolation (`organizationPartyId` scoping + IDOR guards), the two render surfaces, and the four lint guards — are documented in the repo-root `CLAUDE.md` and `CONTRIBUTING.md`. Do not edit billing paths without a no-op-safe check for live tenants.
