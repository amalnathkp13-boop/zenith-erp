# zenith-erp-expenses

Business/employee expense capture and approval, posting to accounting.

Part of the **ZetaERP / Zenith** multi-tenant POS/ERP (Moqui 4.0). It renders on **/apps** (Bootstrap) and **/qapps** (Quasar) wherever it has screens.

- **Depends on:** framework only (Moqui/Mantle)
- **Contents:** 7 screen file(s) · 1 service file(s) · 1 entity file(s) · 1 data file(s)
- **Screens** (`screen/`): Advances.xml, AllReports.xml, Categories.xml, EditReport.xml, Expenses.xml, MyExpenses.xml, PerDiemRules.xml
- **Services** (`service/`): ExpenseServices.xml
- **Entities** (`entity/`, namespace `zenith.erp.expenses`) · **Seed/demo data** (`data/`)

> Cross-cutting conventions — org isolation (`organizationPartyId` scoping + IDOR guards), the two render surfaces, and the four lint guards — are documented in the repo-root `CLAUDE.md` and `CONTRIBUTING.md`. Do not edit billing paths without a no-op-safe check for live tenants.
