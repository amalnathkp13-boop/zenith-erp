# zenith-erp-india

India localisation — the GST/GSTR stack, e-invoice and e-way-bill seams, HSN and country-specific extensions across tax/sales/purchase/pos and more (services + data only, no own screens).

Part of the **ZetaERP / Zenith** multi-tenant POS/ERP (Moqui 4.0). It renders on **/apps** (Bootstrap) and **/qapps** (Quasar) wherever it has screens.

- **Depends on:** mantle-udm, mantle-usl, base, tax, sales, purchase, contacts, inventory, accounting, pos, crm, hr, payroll
- **Contents:** 0 screen file(s) · 15 service file(s) · 11 entity file(s) · 7 data file(s)
- **Screens** (`screen/`): (none)
- **Services** (`service/`): BankReconciliationServices.xml, EinvoiceServices.xml, EwayBillServices.xml, FacilityLocation.secas.xml, GstServices.xml, GstServices.xml, Gstr1Services.xml, Gstr2Services.xml, IndiaContactServices.xml, IndiaPosServices.xml, IndiaPurchaseServices.xml, IndiaTaxServices.xml, StatutoryPayrollServices.xml, TallyExportServices.xml, TdsServices.xml
- **Entities** (`entity/`, namespace `zenith.erp.india`) · **Seed/demo data** (`data/`)

> Cross-cutting conventions — org isolation (`organizationPartyId` scoping + IDOR guards), the two render surfaces, and the four lint guards — are documented in the repo-root `CLAUDE.md` and `CONTRIBUTING.md`. Do not edit billing paths without a no-op-safe check for live tenants.
