# zenith-erp-pricing

Price lists and volume/mode pricing — per-product Retail/Wholesale/Employee prices.

Part of the **ZetaERP / Zenith** multi-tenant POS/ERP (Moqui 4.0). It renders on **/apps** (Bootstrap) and **/qapps** (Quasar) wherever it has screens.

- **Depends on:** mantle-udm, base, contacts
- **Contents:** 7 screen file(s) · 8 service file(s) · 1 entity file(s) · 1 data file(s)
- **Screens** (`screen/`): EditPriceList.xml, EditPricingRule.xml, FindPriceList.xml, FindPricingRule.xml, PriceChangeHistory.xml, PricingDashboard.xml, pricing.xml
- **Services** (`service/`): AssignmentServices.xml, DashboardServices.xml, HistoryServices.xml, PriceListServices.xml, PricingServices.xml, ProductPriceServices.xml, RuleServices.xml, SellingPriceMigrationServices.xml
- **Entities** (`entity/`, namespace `zenith.erp.pricing`) · **Seed/demo data** (`data/`)

> Cross-cutting conventions — org isolation (`organizationPartyId` scoping + IDOR guards), the two render surfaces, and the four lint guards — are documented in the repo-root `CLAUDE.md` and `CONTRIBUTING.md`. Do not edit billing paths without a no-op-safe check for live tenants.
