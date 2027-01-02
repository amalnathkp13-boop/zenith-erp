# zenith-erp-purchase

Procurement — RFQs, purchase orders and vendor bills/GRN (GROWTH/PRO plan).

Part of the **ZetaERP / Zenith** multi-tenant POS/ERP (Moqui 4.0). It renders on **/apps** (Bootstrap) and **/qapps** (Quasar) wherever it has screens.

- **Depends on:** mantle-udm, mantle-usl, base, tax, contacts, accounting, inventory, pricing
- **Contents:** 24 screen file(s) · 16 service file(s) · 3 entity file(s) · 2 data file(s)
- **Screens** (`screen/`): CreatePurchaseInvoice.xml, CreatePurchaseOrder.xml, Dashboard.xml, DirectPurchase.xml, EditPurchaseInvoice.xml, EditPurchaseInvoice.xml, EditPurchaseOrder.xml, EditRfq.xml, FindPurchaseInvoice.xml, FindPurchaseOrder.xml, … (24 total)
- **Services** (`service/`): DirectPurchaseServices.xml, GoodsReceiptServices.xml, InvoiceWorkspaceServices.xml, JobWorkServices.xml, LinkedReturnServices.xml, OperationsServices.xml, OrderWorkspaceServices.xml, PaymentServices.xml, PurchaseBill.secas.xml, PurchaseInvoiceServices.xml, PurchaseServices.xml, ReorderServices.xml, ReturnServices.xml, RfqServices.xml, VendorBillValidationServices.xml, VendorEvaluationServices.xml
- **Entities** (`entity/`, namespace `zenith.erp.purchase`) · **Seed/demo data** (`data/`)

> Cross-cutting conventions — org isolation (`organizationPartyId` scoping + IDOR guards), the two render surfaces, and the four lint guards — are documented in the repo-root `CLAUDE.md` and `CONTRIBUTING.md`. Do not edit billing paths without a no-op-safe check for live tenants.
