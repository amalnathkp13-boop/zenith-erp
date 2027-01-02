# zenith-erp-integrations

Third-party integrations — WhatsApp via the self-hosted WAHA gateway, plus the integration service seam.

Part of the **ZetaERP / Zenith** multi-tenant POS/ERP (Moqui 4.0). It renders on **/apps** (Bootstrap) and **/qapps** (Quasar) wherever it has screens.

- **Depends on:** base, contacts
- **Contents:** 10 screen file(s) · 8 service file(s) · 3 entity file(s) · 1 data file(s)
- **Screens** (`screen/`): Einvoice.xml, Ewaybill.xml, GlobalEinvoicing.xml, GstReturns.xml, GstinLookup.xml, Integrations.xml, PortalConfig.xml, StatutoryFilings.xml, Webhooks.xml, WhatsApp.xml
- **Services** (`service/`): DocumentAiServices.xml, GlobalEinvoiceServices.xml, HttpSmsServices.xml, IntegrationServices.xml, PlaidIntegrationServices.xml, ShippingIntegrationServices.xml, WebhookServices.xml, WhatsAppServices.xml
- **Entities** (`entity/`, namespace `zenith.erp.integrations`) · **Seed/demo data** (`data/`)

> Cross-cutting conventions — org isolation (`organizationPartyId` scoping + IDOR guards), the two render surfaces, and the four lint guards — are documented in the repo-root `CLAUDE.md` and `CONTRIBUTING.md`. Do not edit billing paths without a no-op-safe check for live tenants.
