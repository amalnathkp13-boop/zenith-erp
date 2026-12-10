# Walk-in billing and Contacts directory

Walk-in names and phone numbers entered during billing remain bill details. Anonymous cash invoices retain the generic `WALKIN_<org>` accounting party and its Customer role. Directory visibility is separate from accounting roles.

Legacy queued credit reuses `POSCUST_<org>_<phone>` and its phone/Customer role. Explicit saved customer IDs are preserved; no new `POSWALK_` identity is generated. Explicitly naming a phone-based placeholder through Contacts or the legacy import flow promotes that same party, preserving all existing receivables, bank data and unspecified terms. Issued bill snapshots and numbers are not changed. New POS credit entry remains Contacts-only when used with PR #467; its authenticated importer retains older device queues.

Contacts applies an organization-scoped exclusion list before directory pagination, filters, exports, merge/group options and dashboard counts. It hides the generic invoice party and legacy phone-based parties only while their canonical name is a Walk-in label. Named customers remain visible. POS/KOT picker exclusions use the authorized terminal organization. Excluded billing identities cannot be edited through direct profile URLs, and reserved Walk-in names cannot be used to create directory contacts. There is no bulk production-data migration; display-name promotion happens only when a real customer is explicitly supplied. Sales and credit totals continue to include historical Walk-in bills.

The dashboard heading is centred across the main content with dark grey text and font weight 650. Shared navigation is unchanged.

## Disposable verification

Use a loopback-only clean Moqui/PostgreSQL stack with `-Dpos.qa.disposable=true`. Install and initialize the existing `docs/qa/pos-runtime/` fixture/helper as described in its README. Never install that helper in production. The public framework demo password is used only for synthetic fixture users.

Run:

```powershell
python docs/qa/contacts-walkin/verify-runtime.py http://127.0.0.1:18131 zenith-contacts-preview-db-1
```

The driver requires the dedicated contacts-preview database and synthetic POS organisation. It verifies legacy queued POS credit import, KOT credit checkout and invoice sync, customer roles and phone records in PostgreSQL, bill/receipt phone retention, ordinary paid billing, cashier permissions, named customers sharing a walk-in phone, legacy placeholders including Supplier roles, default/disabled lists, CSV/XLSX exports, both billing pickers and cross-organisation separation. Synthetic sample bills and fixtures remain in the isolated database for the requested preview; discard this dedicated stack after preview to remove them.

Also run the four repository lint guards, XML parsing and `git diff --check`. Browser checks cover the centred title on desktop/mobile, Contacts lists and both `/apps` and `/qapps`.

The focused `docs/qa/contacts-directory/verify-billing-identity.cjs` module uses the disposable POS harness and real transitions. It verifies ledger reuse, direct-edit denial, literal CSV values, and explicit contact promotion without splitting earlier dues. Directory secondary lookups are batched to avoid oversized SQL bind lists; XLSX uses literal inline strings.
