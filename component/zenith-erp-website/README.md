# zenith-erp-website

Website / CMS builder — sites, pages, blog, menus, media library and web/contact forms.

Part of the **ZetaERP / Zenith** multi-tenant POS/ERP (Moqui 4.0). It renders on **/apps** (Bootstrap) and **/qapps** (Quasar) wherever it has screens.

- **Depends on:** base, crm
- **Contents:** 10 screen file(s) · 2 service file(s) · 1 entity file(s) · 1 data file(s)
- **Screens** (`screen/`): Blog.xml, ContactForms.xml, EditPage.xml, EditSite.xml, MediaLibrary.xml, Menus.xml, Pages.xml, Sites.xml, WebForm.xml, Website.xml
- **Services** (`service/`): WebFormServices.xml, WebsiteServices.xml
- **Entities** (`entity/`, namespace `zenith.erp.website`) · **Seed/demo data** (`data/`)

> Cross-cutting conventions — org isolation (`organizationPartyId` scoping + IDOR guards), the two render surfaces, and the four lint guards — are documented in the repo-root `CLAUDE.md` and `CONTRIBUTING.md`. Do not edit billing paths without a no-op-safe check for live tenants.
