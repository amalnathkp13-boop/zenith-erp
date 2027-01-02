# zenith-erp-contacts

Customers and vendors (parties) with GSTIN validation and the org-scoped PartyPicker, plus a contacts dashboard.

Part of the **ZetaERP / Zenith** multi-tenant POS/ERP (Moqui 4.0). It renders on **/apps** (Bootstrap) and **/qapps** (Quasar) wherever it has screens.

- **Depends on:** mantle-udm, mantle-usl, base, tax
- **Contents:** 12 screen file(s) · 2 service file(s) · 1 entity file(s) · 1 data file(s)
- **Screens** (`screen/`): ContactProfile.xml, Contacts.xml, ContactsDashboard.xml, CustomerGroups.xml, Customers.xml, EditContact.xml, EditCustomerGroup.xml, FindContact.xml, GstinLookup.xml, MergeContacts.xml, … (12 total)
- **Services** (`service/`): ContactServices.xml, GstinServices.xml
- **Entities** (`entity/`, namespace `zenith.erp.contacts`) · **Seed/demo data** (`data/`)

> Cross-cutting conventions — org isolation (`organizationPartyId` scoping + IDOR guards), the two render surfaces, and the four lint guards — are documented in the repo-root `CLAUDE.md` and `CONTRIBUTING.md`. Do not edit billing paths without a no-op-safe check for live tenants.
