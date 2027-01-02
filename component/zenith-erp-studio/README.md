# zenith-erp-studio

Low-code customisation — custom entities and fields, automations, saved filters, print templates and dashboards.

Part of the **ZetaERP / Zenith** multi-tenant POS/ERP (Moqui 4.0). It renders on **/apps** (Bootstrap) and **/qapps** (Quasar) wherever it has screens.

- **Depends on:** framework only (Moqui/Mantle)
- **Contents:** 9 screen file(s) · 3 service file(s) · 3 entity file(s) · 1 data file(s)
- **Screens** (`screen/`): AutomationEmail.xml, Automations.xml, CustomEntities.xml, CustomFields.xml, Dashboards.xml, EditCustomEntity.xml, PrintTemplates.xml, SavedFilters.xml, Studio.xml
- **Services** (`service/`): AutomationEngineServices.xml, ExtensibilityServices.xml, StudioServices.xml
- **Entities** (`entity/`, namespace `zenith.erp.studio`) · **Seed/demo data** (`data/`)

> Cross-cutting conventions — org isolation (`organizationPartyId` scoping + IDOR guards), the two render surfaces, and the four lint guards — are documented in the repo-root `CLAUDE.md` and `CONTRIBUTING.md`. Do not edit billing paths without a no-op-safe check for live tenants.
