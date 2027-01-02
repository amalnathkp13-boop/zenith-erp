# zenith-erp-pos

Point of sale — the billing terminal (/apps optimistic cart), multi-mode pricing, hold/recall, offline checkout, receipt printing and KOT. The flagship live surface.

Part of the **ZetaERP / Zenith** multi-tenant POS/ERP (Moqui 4.0). It renders on **/apps** (Bootstrap) and **/qapps** (Quasar) wherever it has screens.

- **Depends on:** base, tax, inventory, sales, pricing, promotions, loyalty, giftcard, integrations
- **Contents:** 74 screen file(s) · 29 service file(s) · 4 entity file(s) · 1 data file(s)
- **Screens** (`screen/`): BarcodeLabels.xml, Barcodes.xml, BillAuditReport.xml, BillAuditReportPdf.xml, BillNumberRegister.xml, BillWise.xml, BillWisePdf.xml, BillingLayout.xml, CancelledBills.xml, CancelledBillsPdf.xml, … (74 total)
- **Services** (`service/`): KitchenPrintServices.xml, KotOfflineServices.xml, KotServices.xml, PosAccessServices.xml, PosBillRevisionServices.xml, PosBillingLayoutServices.xml, PosCheckoutServices.xml, PosCreditServices.xml, PosDailySummaryServices.xml, PosFreeItemServices.xml, PosIdleServices.xml, PosItemProfitServices.xml, PosModeServices.xml, PosOfflineServices.xml, PosPriceServices.xml, PosProductPrice.secas.xml, PosReportCalculationServices.xml, PosReportServices.xml, PosServices.xml, PosSmsServices.xml, PosStockPolicyServices.xml, PosStockServices.xml, PosSyncServices.xml, PosVariantServices.xml, PosWhatsAppServices.xml, ProductModePricingServices.xml, ReceiptTemplateServices.xml, ReceiptUpiServices.xml, SalesAlertServices.xml
- **Entities** (`entity/`, namespace `zenith.erp.pos`) · **Seed/demo data** (`data/`)

> Cross-cutting conventions — org isolation (`organizationPartyId` scoping + IDOR guards), the two render surfaces, and the four lint guards — are documented in the repo-root `CLAUDE.md` and `CONTRIBUTING.md`. Do not edit billing paths without a no-op-safe check for live tenants.
