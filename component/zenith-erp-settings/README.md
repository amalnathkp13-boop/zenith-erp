# zenith-erp-settings

Tenant settings — company setup, users and roles; org-isolated.

Part of the **ZetaERP / Zenith** multi-tenant POS/ERP (Moqui 4.0). It renders on **/apps** (Bootstrap) and **/qapps** (Quasar) wherever it has screens.

- **Depends on:** mantle-usl, base
- **Contents:** 10 screen file(s) · 1 service file(s) · 0 entity file(s) · 0 data file(s)
- **Screens** (`screen/`): ChangePassword.xml, CompanySetup.xml, EditRole.xml, ImportData.xml, PosStockChecks.xml, RoleEditor.xml, Roles.xml, Settings.xml, TwoFactor.xml, Users.xml
- **Services** (`service/`): SettingsServices.xml
- **Entities** (`entity/`, namespace `zenith.erp.settings`) · **Seed/demo data** (`data/`)

> Cross-cutting conventions — org isolation (`organizationPartyId` scoping + IDOR guards), the two render surfaces, and the four lint guards — are documented in the repo-root `CLAUDE.md` and `CONTRIBUTING.md`. Do not edit billing paths without a no-op-safe check for live tenants.
