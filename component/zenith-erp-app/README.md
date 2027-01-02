# zenith-erp-app

Application shell — the ZenithApp root screen, global navigation, shared theme + content-hashed asset bundles, and the central plan→module access gate.

Part of the **ZetaERP / Zenith** multi-tenant POS/ERP (Moqui 4.0). It renders on **/apps** (Bootstrap) and **/qapps** (Quasar) wherever it has screens.

- **Depends on:** mantle-udm, mantle-usl, base
- **Contents:** 7 screen file(s) · 2 service file(s) · 0 entity file(s) · 2 data file(s)
- **Screens** (`screen/`): AccessDenied.xml, Dashboard.xml, MyLanguage.xml, MyNotifications.xml, MyWorkspace.xml, ZenithApp.xml, zenithstatic.xml
- **Services** (`service/`): HomeDashboardServices.xml, SidebarServices.xml
- **Entities** (`entity/`, namespace `zenith.erp.app`) · **Seed/demo data** (`data/`)

> Cross-cutting conventions — org isolation (`organizationPartyId` scoping + IDOR guards), the two render surfaces, and the four lint guards — are documented in the repo-root `CLAUDE.md` and `CONTRIBUTING.md`. Do not edit billing paths without a no-op-safe check for live tenants.
