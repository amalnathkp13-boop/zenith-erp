# zenith-erp-helpdesk

Support ticketing layered over contacts.

Part of the **ZetaERP / Zenith** multi-tenant POS/ERP (Moqui 4.0). It renders on **/apps** (Bootstrap) and **/qapps** (Quasar) wherever it has screens.

- **Depends on:** base, contacts
- **Contents:** 6 screen file(s) · 2 service file(s) · 1 entity file(s) · 1 data file(s)
- **Screens** (`screen/`): CannedResponses.xml, Departments.xml, EditTicket.xml, Helpdesk.xml, SlaConfig.xml, Tickets.xml
- **Services** (`service/`): GenerativeAiServices.xml, HelpdeskServices.xml
- **Entities** (`entity/`, namespace `zenith.erp.helpdesk`) · **Seed/demo data** (`data/`)

> Cross-cutting conventions — org isolation (`organizationPartyId` scoping + IDOR guards), the two render surfaces, and the four lint guards — are documented in the repo-root `CLAUDE.md` and `CONTRIBUTING.md`. Do not edit billing paths without a no-op-safe check for live tenants.
