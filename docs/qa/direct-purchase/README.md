# Direct Purchase receipt and costing verification

## Scope

Purchase → Direct Purchase records received inventory, supplier invoice reference/date, delivery date, freight, other charges, discount and notes. It creates one native inventory lot per entry row and retains buying price separately from landed unit cost. It does not create a payable, tax invoice or supplier payment. Do not separately auto-receive the same delivery in Purchase Invoices.

Freight/other charges and discount are allocated by buying value. An all-zero-buying-value entry uses quantity weighting. Existing lots, master buying reference and selling prices are unchanged. Serial-numbered goods and warehouses requiring bins use the detailed Inventory Receiving screen.

POS locks lots in stable ID order and consumes them by receipt/acquisition date (undated legacy stock first). The immutable sale movements capture the consumed lot cost. Item Profit uses those captured costs; it never recalculates an old sale from a newer purchase. Unknown, foreign-currency and shortage costs remain unrecorded. Older bills without captured costs are labeled **Not recorded**, and affected items are excluded from profit totals. Figures exclude GST and precede returns/expenses.

## Isolated runtime

Use a disposable Moqui Docker runtime with the current components, public demo seed, and an **in-memory** H2 database named `direct-purchase-qa`. Bind HTTP to loopback on a non-preview port (18106 was used). Set `-Ddirect.purchase.qa=true`; disable scheduled jobs and outgoing mail. Never point this harness at production or the regular localhost database.

Install these files only in the disposable runtime:

- `docs/qa/purchase-vendor-bills/fixture.xml` as a QA component data file.
- `fixture.xml` as the next QA component data file.
- `rollback.secas.xml` in that QA component's service directory.
- `qa-screen.xml` as `Purchase/DirectPurchaseQa.xml` in the purchase component.

The harness checks the JVM flag and actual JDBC URL before operating. Initialization requires the public demo administrator, and copies its password hashes only inside the disposable database to synthetic test users. Do not ship the QA screen, fixture component, or rollback SECA in the normal runtime. Stopping the container discards the whole volatile database.

Run `verify.cjs` with Playwright available, `DIRECT_PURCHASE_FIXTURE=1`, `SMOKE_PASS` set privately to the public demo login password, and optionally `DIRECT_PURCHASE_URL=http://localhost:18106`. The runner refuses remote URLs and the normal preview port 8080. A fresh database is required for each full run. `DIRECT_UI_ONLY=1` rechecks only the browser workflows against an already initialized fixture.

## Verified behavior

The full run against the updated shared-shell build passed **152 assertions**, including receipt through the browser, checkout across both lot costs, and navigation from Purchase Orders. The shared asset build check, four repository guards, and POS clock and offline acknowledgement checks also passed.

- GST follows the company setting `SALES_WITH_GST` (Company Setup, not set means No). With No, a price typed with its GST is the full cost, and GST added on the bill is added to the cost: bought at 100 plus 18% and sold at 150 without GST, the profit is 32. A discount before GST also saves its share of the GST. With Yes, the cost leaves GST out, and the page asks one question, **GST bill?** No or Yes, where Yes means the price typed has GST in it. The rare bill that adds GST below its items is a tick in **Bill details**, off for every new entry, also when the vendor's last bill had it. A request that does not fit the setting, or a product with no saved GST rate, is rejected without stock changes.
- Receiving changes only the new lot. A browser receipt for three units at 70 plus 15 freight creates a new lot at 75 per unit. The original five units still cost 60 each. The master buying reference and selling price remain unchanged.
- Matching retries and concurrent retries create one receipt. Changed retries, foreign-company products/vendors/warehouses, invalid quantities/costs, missing batch information and malformed payloads are rejected without stock changes.
- A QA-only failure injected after stock creation rolls back the header, receipt, lot and ledger writes together.
- Actual POS session/cart/item/payment/checkout services consume FIFO stock. Two units at cost 60 sold at 100 yield profit 80. Selling the remaining three older units plus three new units costs 405. Eight units sold at 100 each cost 525 in total and yield profit of 275. A later purchase at 110 leaves that profit at 275.
- An explicit zero cost is valid. Missing historical cost remains unknown.
- A two-product receipt with buying value 200, freight 20, other charges 5 and discount 5 totals 220. New lot costs become 11 and 22 per unit. Selling the first product at 100 yields profit 89.
- Invoice reference, invoice/delivery dates and notes persist. A duplicate supplier reference within the same financial year, negative charges, excessive discounts, future delivery and invalid calendar dates are rejected atomically.
- A view-only account has no receive button; a direct POST is redirected by the module write gate and leaves stock unchanged.
- The Purchase Orders tab row opens Direct Purchase in both `/apps` and `/qapps`. Both also support vendor/product search, fractional quantities, batch entry, charge totals and actual receipt submission. Regional names remain intact and markup is escaped. Desktop and narrow viewport checks show no page overflow or browser exceptions. The existing application sidebar may need collapsing on narrow screens.

The regular Docker preview was then checked read-only in both renderers: the form, invoice/delivery dates, optional charges and initialized client load. With no stock location, the form remains visible, offers a setup link, and disables receiving. No receipt was submitted in the regular database. The existing POS customizer remains available.

Only synthetic fixture data was written during verification. Screenshots and raw runtime logs remain local and are not committed. Production and the regular local database receive no QA fixtures or test transactions.
