# zenith-erp-sales

Order-to-cash — quotations, sales orders and invoices (immutable, GST print), with the sales SOP.

Part of the **ZetaERP / Zenith** multi-tenant POS/ERP (Moqui 4.0). It renders on **/apps** (Bootstrap) and **/qapps** (Quasar) wherever it has screens.

- **Depends on:** mantle-udm, moqui-fop, mantle-usl, base, tax, contacts
- **Contents:** 29 screen file(s) · 13 service file(s) · 4 entity file(s) · 5 data file(s)
- **Screens** (`screen/`): ChallanPrint.xml, Commissions.xml, CreateCreditNote.xml, CreateDeliveryChallan.xml, CreateInvoice.xml, CreateOrder.xml, CreateQuotation.xml, CreditNotePrint.xml, DiscountApproval.xml, EditCommission.xml, … (29 total)
- **Services** (`service/`): CommissionServices.xml, DeliveryChallanServices.xml, InvoiceWorkspaceServices.xml, PaymentGatewayServices.xml, ProductEntryServices.xml, QuoteApprovalServices.xml, SalesAccessServices.xml, SalesForecastServices.xml, SalesInvoiceServices.xml, SalesInvoiceServices_backup.xml, SalesLineServices.xml, SalesOrder.secas.xml, SalesWorkspaceServices.xml
- **Entities** (`entity/`, namespace `zenith.erp.sales`) · **Seed/demo data** (`data/`)

> Cross-cutting conventions — org isolation (`organizationPartyId` scoping + IDOR guards), the two render surfaces, and the four lint guards — are documented in the repo-root `CLAUDE.md` and `CONTRIBUTING.md`. Do not edit billing paths without a no-op-safe check for live tenants.
