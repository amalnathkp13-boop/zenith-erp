# zenith-erp-tax

Tax engine — GST slabs, tax-inclusive/exclusive handling, whole-rupee round-off and the GSTR stack (with the india component).

Part of the **ZetaERP / Zenith** multi-tenant POS/ERP (Moqui 4.0). It renders on **/apps** (Bootstrap) and **/qapps** (Quasar) wherever it has screens.

- **Depends on:** mantle-udm, mantle-usl, base
- **Contents:** 12 screen file(s) · 2 service file(s) · 1 entity file(s) · 1 data file(s)
- **Screens** (`screen/`): EditTaxAuthority.xml, EditTaxExemption.xml, EditTaxRate.xml, EditTaxRegistration.xml, FindTaxAuthority.xml, FindTaxExemption.xml, FindTaxRate.xml, FindTaxRegistration.xml, Gstr1Returns.xml, TaxDashboard.xml, … (12 total)
- **Services** (`service/`): TaxAccessServices.xml, TaxServices.xml
- **Entities** (`entity/`, namespace `zenith.erp.tax`) · **Seed/demo data** (`data/`)

> Cross-cutting conventions — org isolation (`organizationPartyId` scoping + IDOR guards), the two render surfaces, and the four lint guards — are documented in the repo-root `CLAUDE.md` and `CONTRIBUTING.md`. Do not edit billing paths without a no-op-safe check for live tenants.
