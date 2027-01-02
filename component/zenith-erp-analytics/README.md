# zenith-erp-analytics

Cross-module analytics and KPI dashboards aggregating sales, POS, inventory and store data.

Part of the **ZetaERP / Zenith** multi-tenant POS/ERP (Moqui 4.0). It renders on **/apps** (Bootstrap) and **/qapps** (Quasar) wherever it has screens.

- **Depends on:** mantle-udm, base, sales, pos, stores, inventory
- **Contents:** 9 screen file(s) · 2 service file(s) · 1 entity file(s) · 0 data file(s)
- **Screens** (`screen/`): AnalyticsDashboard.xml, BasketInsights.xml, CeoDashboard.xml, DailySales.xml, EmbeddedBiBuilder.xml, FootfallData.xml, ProductAnalytics.xml, SalesTargets.xml, analytics.xml
- **Services** (`service/`): AnalyticsServices.xml, BiServices.xml
- **Entities** (`entity/`, namespace `zenith.erp.analytics`) · **Seed/demo data** (`data/`)

> Cross-cutting conventions — org isolation (`organizationPartyId` scoping + IDOR guards), the two render surfaces, and the four lint guards — are documented in the repo-root `CLAUDE.md` and `CONTRIBUTING.md`. Do not edit billing paths without a no-op-safe check for live tenants.
