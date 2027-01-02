# zenith-erp-payroll

Payroll — salary structures, pay runs and payslips, over HR.

Part of the **ZetaERP / Zenith** multi-tenant POS/ERP (Moqui 4.0). It renders on **/apps** (Bootstrap) and **/qapps** (Quasar) wherever it has screens.

- **Depends on:** base, hr
- **Contents:** 12 screen file(s) · 2 service file(s) · 2 entity file(s) · 1 data file(s)
- **Screens** (`screen/`): CtcCalculator.xml, EditPayrollRun.xml, EpfRegister.xml, EsiRegister.xml, Payroll.xml, PayrollRuns.xml, PayrollWorkspace.xml, SalaryAdvances.xml, SalaryStructures.xml, StatutoryCompliance.xml, … (12 total)
- **Services** (`service/`): PayrollServices.xml, PayrollWorkspaceServices.xml
- **Entities** (`entity/`, namespace `zenith.erp.payroll`) · **Seed/demo data** (`data/`)

> Cross-cutting conventions — org isolation (`organizationPartyId` scoping + IDOR guards), the two render surfaces, and the four lint guards — are documented in the repo-root `CLAUDE.md` and `CONTRIBUTING.md`. Do not edit billing paths without a no-op-safe check for live tenants.
