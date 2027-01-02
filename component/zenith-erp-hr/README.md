# zenith-erp-hr

Human resources — employees and org structure, over attendance.

Part of the **ZetaERP / Zenith** multi-tenant POS/ERP (Moqui 4.0). It renders on **/apps** (Bootstrap) and **/qapps** (Quasar) wherever it has screens.

- **Depends on:** mantle-udm, mantle-usl, base, contacts, attendance
- **Contents:** 13 screen file(s) · 4 service file(s) · 2 entity file(s) · 1 data file(s)
- **Screens** (`screen/`): Departments.xml, EditEmployee.xml, Employees.xml, Hr.xml, HrDashboard.xml, LeaveRegister.xml, LmsPortal.xml, MyAttendance.xml, MyLeaves.xml, MyPayslips.xml, … (13 total)
- **Services** (`service/`): HrServices.xml, LmsServices.xml, PerformanceServices.xml, WorkspaceServices.xml
- **Entities** (`entity/`, namespace `zenith.erp.hr`) · **Seed/demo data** (`data/`)

> Cross-cutting conventions — org isolation (`organizationPartyId` scoping + IDOR guards), the two render surfaces, and the four lint guards — are documented in the repo-root `CLAUDE.md` and `CONTRIBUTING.md`. Do not edit billing paths without a no-op-safe check for live tenants.
