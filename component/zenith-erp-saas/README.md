# zenith-erp-saas

Platform SaaS layer — tenant plans, billing, 'My Subscription' and SaaS-admin (/apps Bootstrap). The self-host Docker deploy lives here.

Part of the **ZetaERP / Zenith** multi-tenant POS/ERP (Moqui 4.0). It renders on **/apps** (Bootstrap) and **/qapps** (Quasar) wherever it has screens.

- **Depends on:** base, mantle-udm, mantle-usl
- **Contents:** 22 screen file(s) · 9 service file(s) · 1 entity file(s) · 2 data file(s)
- **Screens** (`screen/`): AppMarketplace.xml, CleanWorkspace.xml, Dashboard.xml, InvoiceDetail.xml, Invoices.xml, Onboarding.xml, Payments.xml, PlanAssignments.xml, Plans.xml, ProvisionTenant.xml, … (22 total)
- **Services** (`service/`): CleanWorkspaceServices.xml, MarketplaceServices.xml, SaasAccessServices.xml, SaasAdminServices.xml, SaasGateServices.xml, SaasLifecycleServices.xml, SaasPaymentServices.xml, SaasServices.xml, SaasUsageServices.xml
- **Entities** (`entity/`, namespace `zenith.erp.saas`) · **Seed/demo data** (`data/`)

> Cross-cutting conventions — org isolation (`organizationPartyId` scoping + IDOR guards), the two render surfaces, and the four lint guards — are documented in the repo-root `CLAUDE.md` and `CONTRIBUTING.md`. Do not edit billing paths without a no-op-safe check for live tenants.
