# zenith-erp-marketing

Marketing campaigns over CRM, contacts and integrations.

Part of the **ZetaERP / Zenith** multi-tenant POS/ERP (Moqui 4.0). It renders on **/apps** (Bootstrap) and **/qapps** (Quasar) wherever it has screens.

- **Depends on:** base, crm, contacts, integrations
- **Contents:** 6 screen file(s) · 1 service file(s) · 1 entity file(s) · 1 data file(s)
- **Screens** (`screen/`): Campaigns.xml, ContactLists.xml, EditCampaign.xml, Marketing.xml, SmsGateways.xml, Templates.xml
- **Services** (`service/`): MarketingServices.xml
- **Entities** (`entity/`, namespace `zenith.erp.marketing`) · **Seed/demo data** (`data/`)

> Cross-cutting conventions — org isolation (`organizationPartyId` scoping + IDOR guards), the two render surfaces, and the four lint guards — are documented in the repo-root `CLAUDE.md` and `CONTRIBUTING.md`. Do not edit billing paths without a no-op-safe check for live tenants.
