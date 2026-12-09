# Walk-in billing and Contacts directory

Walk-in names and phone numbers entered during POS or KOT billing are bill details. Ordinary anonymous invoice sync keeps its generic accounting party without a Customer directory role. Anonymous credit needs an internal per-phone billing identity (`POSWALK_<org>_<phone>`) to keep receivables separate; it creates neither a Customer role nor a ContactMech/TelecomNumber. The bill snapshot still stores the entered name and phone for receipts and collection. Named credit customers retain the existing contact workflow, including a named customer who shares a phone with a previous walk-in bill.

Contacts applies one organisation-scoped exclusion list before pagination, search results, CSV/XLSX export, merge options, group member options and dashboard directory/growth counts. It covers the generic `WALKIN_<org>` accounting party, the new private billing identities, and legacy `POSCUST_<org>_<phone>` records only when their canonical name is a walk-in label. Named `POSCUST_` customers remain visible. Issued bills and pre-existing parties/phone records are not deleted or rewritten. Operational sales and credit totals still include walk-in bills.

The dashboard heading is centred across the main content with dark grey text and font weight 650. Shared navigation is unchanged.

## Disposable verification

Use a loopback-only clean Moqui/PostgreSQL stack with `-Dpos.qa.disposable=true`. Install and initialize the existing `docs/qa/pos-runtime/` fixture/helper as described in its README. Never install that helper in production. The public framework demo password is used only for synthetic fixture users.

Run:

```powershell
python docs/qa/contacts-walkin/verify-runtime.py http://127.0.0.1:18131 zenith-contacts-preview-db-1
```

The driver requires the dedicated contacts-preview database and synthetic POS organisation. It verifies real POS/KOT credit checkout and invoice sync, customer roles and phone records in PostgreSQL, bill/receipt phone retention, ordinary paid billing, cashier permissions, named customers sharing a walk-in phone, legacy placeholders including Supplier roles, default/disabled lists, CSV/XLSX exports, both billing pickers and cross-organisation separation. Synthetic sample bills and fixtures remain in the isolated database for the requested preview; discard this dedicated stack after preview to remove them.

Also run the four repository lint guards, XML parsing and `git diff --check`. Browser checks cover the centred title on desktop/mobile, Contacts lists and both `/apps` and `/qapps`.
