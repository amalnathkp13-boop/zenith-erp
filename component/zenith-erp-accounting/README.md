# zenith-erp-accounting

Double-entry accounting and financial reporting — journals, ledger/GL postings from invoices and payments, trial balance, P&L, balance sheet and cash-book, wired into the Indian GST tax stack.

Part of the **ZetaERP / Zenith** multi-tenant POS/ERP (Moqui 4.0). It renders on **/apps** (Bootstrap) and **/qapps** (Quasar) wherever it has screens.

- **Depends on:** mantle-udm, mantle-usl, base, contacts, sales, pos, expenses
- **Contents:** 33 screen file(s) · 7 service file(s) · 5 entity file(s) · 2 data file(s)
- **Screens** (`screen/`): Accounting.xml, AcctgDashboard.xml, AgingReport.xml, Asc606Transition.xml, AutoBrs.xml, Budgets.xml, CashBank.xml, CashFlowStatement.xml, ChartOfAccounts.xml, ChequeTemplates.xml, … (33 total)
- **Services** (`service/`): Asc606TransitionServices.xml, ChequeServices.xml, ConsolidationServices.xml, OwnerServices.xml, RecordServices.xml, RevenueRecognitionServices.xml, TdsServices.xml
- **Entities** (`entity/`, namespace `zenith.erp.accounting`) · **Seed/demo data** (`data/`)

> Cross-cutting conventions — org isolation (`organizationPartyId` scoping + IDOR guards), the two render surfaces, and the four lint guards — are documented in the repo-root `CLAUDE.md` and `CONTRIBUTING.md`. Do not edit billing paths without a no-op-safe check for live tenants.
