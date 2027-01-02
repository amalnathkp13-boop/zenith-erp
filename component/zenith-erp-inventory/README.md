# zenith-erp-inventory

Inventory — stock on hand, transfers, adjustments, expiry dashboard and FIFO costing; org-isolated with IDOR access guards.

Part of the **ZetaERP / Zenith** multi-tenant POS/ERP (Moqui 4.0). It renders on **/apps** (Bootstrap) and **/qapps** (Quasar) wherever it has screens.

- **Depends on:** mantle-udm, mantle-usl, base, tax
- **Contents:** 26 screen file(s) · 22 service file(s) · 2 entity file(s) · 3 data file(s)
- **Screens** (`screen/`): CreateCatalogue.xml, DashboardDetails.xml, DemandForecast.xml, EditFacility.xml, EditProduct.xml, EditStockAdjustment.xml, EditStockTransfer.xml, ExpiryAlertEmail.xml, ExpiryDashboard.xml, ExpiryRiskPrint.xml, … (26 total)
- **Services** (`service/`): AdvancedForecastServices.xml, AssetCost.secas.xml, CatalogueServices.xml, DashboardServices.xml, DemandForecastingServices.xml, ExpiryRiskServices.xml, ForecastServices.xml, GatePassServices.xml, InventoryAlertServices.xml, InventoryFacility.secas.xml, InventoryProduct.secas.xml, InventoryReportServices.xml, InventoryServices.xml, InventoryStockServices.xml, ProductVariantServices.xml, QcServices.xml, ReceiptServices.xml, SerialTrackingServices.xml, StockAdjustmentServices.xml, StockTransferServices.xml, StockValuationServices.xml, WmsServices.xml
- **Entities** (`entity/`, namespace `zenith.erp.inventory`) · **Seed/demo data** (`data/`)

> Cross-cutting conventions — org isolation (`organizationPartyId` scoping + IDOR guards), the two render surfaces, and the four lint guards — are documented in the repo-root `CLAUDE.md` and `CONTRIBUTING.md`. Do not edit billing paths without a no-op-safe check for live tenants.
