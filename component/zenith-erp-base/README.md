# zenith-erp-base

Foundation component — company settings, shared/AI (Copilot) services, the number-format helper, and the security seed (roles, groups, org-isolation EntityFilters).

Part of the **ZetaERP / Zenith** multi-tenant POS/ERP (Moqui 4.0). It renders on **/apps** (Bootstrap) and **/qapps** (Quasar) wherever it has screens.

- **Depends on:** mantle-udm, mantle-usl
- **Contents:** 1 screen file(s) · 8 service file(s) · 3 entity file(s) · 1 data file(s)
- **Screens** (`screen/`): PartyPicker.xml
- **Services** (`service/`): AiServices.xml, CompanyServices.xml, LocalizationServices.xml, NotificationServices.xml, RoleAccessServices.xml, SecurityServices.xml, SequenceServices.xml, ShopServices.xml
- **Entities** (`entity/`, namespace `zenith.erp.base`) · **Seed/demo data** (`data/`)

> Cross-cutting conventions — org isolation (`organizationPartyId` scoping + IDOR guards), the two render surfaces, and the four lint guards — are documented in the repo-root `CLAUDE.md` and `CONTRIBUTING.md`. Do not edit billing paths without a no-op-safe check for live tenants.
