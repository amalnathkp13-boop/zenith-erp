# Compact Barcode Dashboard

Tracks #533. Reference: https://compact-barcode-dashboard-2026.ideastonetech.chatgpt.site/

The Dashboard uses compact white summary cards, a labelled lookup form, a horizontal quick-action strip, a recent-barcode table and native expandable quick actions. Styles are scoped to this dashboard and loaded with a file-modification cache version. The stylesheet link is self-closing so Quasar's m-stylesheet conversion compiles correctly.

The existing count and lookup services remain unchanged. Lookup is a native GET form, including Enter submission. The render mode selects /apps or /qapps for the form and links, keeping navigation in the current shell. Recent rows use a bounded three-row query with organization AND product-owner scope, active status, current-product dates and a deterministic timestamp/ID order. Values are HTML-escaped and View links URL-encode an exact barcode filter.

The reference's sample Shop column is replaced by actual barcode Type: barcodes are organization-owned, and this model does not assign an individual barcode to a shop. No sample products, shop assignments or summary totals are fabricated. Existing global shell/navigation design is retained.

## Local verification

Disposable runtime, port 18165, based on upstream d4f5ff25; existing synthetic Payroll/POS QA fixtures only. No new test fixtures, barcode writes, billing actions or production changes.

- Both shells render the three summary cards, lookup, four actions and recent table.
- Empty organization: 0/0/0, a real empty state, no sample rows. A foreign organization request parameter does not override the active organization.
- Existing POS fixture: 5 active barcodes, 0 templates and 0 pending jobs. The three recent codes match an independent SQL query ordered by update timestamp then barcode ID.
- Click and Enter lookup pass in both shells. Leading/trailing whitespace resolves through the unchanged lookup service. Unknown barcode shows the correct no-match message. Empty lookup restores the ordinary dashboard.
- All four shortcuts navigate successfully in both shells. Recent View opens one exact matching barcode in each shell. Export links intentionally open the existing list; actual CSV downloads from both shells contain all five scoped fixture rows.
- Eight layout checks: 1600, 800, 390 and 320 CSS pixels, both shells. No dashboard overflow; narrow tables scroll inside their own region. The quick-action menu moves into document flow on phones so it cannot cover the lookup or section labels. Enter opens/closes the native menu in both shells. Keyboard ArrowRight scrolls the narrow table (80px observed).
- Existing theme variables are retained. Light themes were observed; a separate dark-theme toggle test and physical scanner/printer test were not performed.
- All four repository guards, XML parsing and whitespace checks pass. Browser evidence is captured through the actual application, not a static mockup. Verification details are in verification.json.

Read-only JDBC comparison against the offline source fixture confirms identical existing values in eleven barcode/product/asset/POS/invoice tables; row counts and hashes are in business-state.txt. Upstream master adds the INVOICE_ITEM.GST_SUPPLY_TYPE schema column; all its values remain NULL. The comparison checks all baseline columns and separately verifies that new column. Login/session metadata is outside this business-data comparison.

Preview: http://127.0.0.1:18165/qapps/zenith/barcode/BarcodeDashboard

## Browser evidence

Before:

![Original Dashboard](before.jpg)

Desktop verification:

![Compact Dashboard](desktop.jpg)

[Full narrow-screen view](mobile.jpg) · [Empty organization](empty.jpg)
