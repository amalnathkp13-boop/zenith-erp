# Purchase invoice workspace

The unified Purchase Invoices register follows the supplied invoice reference. It retains the existing ERP navigation; create/edit opens a compact full-width workspace. Legacy Vendor Bills and Log Vendor Bill URLs remain compatible, with `legacy=Y` retaining the detailed workflow and native CSV/XLSX renders.

## Behaviour and boundaries

- One searchable, organization-scoped supplier selector expands contact details; HSN/SAC is optional. Repeated product selection increases quantity. Friendly units and approved cess appear beneath the product name, leaving all row controls aligned.
- **GST bill?** is answered once per bill, with the words and stored values of Direct Purchase (`Invoice.pricesIncludeGst`): No is `X`, Yes is `N` (GST added on top), Yes with **Price includes GST** is `Y`. A shop without `SALES_WITH_GST` sees one tick, **GST added on bill**, and starts at `X`; a shop with it starts at `N`. There is one price column and its heading follows the answer. `X` also hides GST %. A typed price stays as typed when the answer changes. Only tax invoices in rupees ask; reverse charge, Bill of Supply and foreign bills do not.
- A bill saved before the choice existed has no value. It shows no answer, keeps both price boxes, and its amounts and stock cost stay as they were until someone picks an answer on a draft. Nothing is converted.
- With `Y` each line adds up to its price on the paper bill to the paisa: the tax comes from the existing GST calculator and the leftover paise stay in the taxable value. Unit prices keep six decimals, so a line of 10,000 pieces or more can be one paisa off.
- The server reverses inclusive rates through the existing GST calculator at six-decimal unit precision. Stored totals, tax split, discounts, rounding and status remain owned by native Purchase services. Unsaved figures are labelled estimates.
- **Save draft** makes no stock movement. **Create invoice & receive** is the explicit direct-purchase operation: save, receive physical quantities, update the existing buying list/PriceChangeLog, update Product.purchasePrice and set the receipt marker in one transaction. Custom/service lines create no physical stock. The buying price is pre-GST after item discount, weighted when one product occurs in several rows; Product.purchasePrice retains its existing two-decimal precision. Selling MRP is unchanged. The stock cost of a bill with a GST answer follows `SALES_WITH_GST` as in Direct Purchase: `Y` leaves GST out, otherwise the GST paid is part of the cost. A bill without an answer keeps the pre-GST cost.
- A PO reference, order-item billing link or actual GRN association selects the invoice-only version. A GRN link is authoritative even without a typed PO reference. Linking an already received direct invoice to another GRN is rejected.
- The nullable directPurchaseReceivedDate is atomic and idempotent, including service-only receipts. Existing invoices stay null and are never retroactively received. A retry cannot restore an old purchase price after later receipts, payments or returns. Posted direct invoices are immutable; native approval remains available and corrections use Purchase Returns.
- Purchase, Inventory and Pricing write permissions apply. Direct price posting requires company currency. Import invoices, complex linked bills and bin-required warehouses retain their detailed workflows. No foreign-exchange rate, GL mapping or statutory identity is invented.
- Supplier references reuse the shared validation from PR #561: case/space-insensitive within supplier, organization and financial year; leading zeros remain significant. Its history lookup is now a bounded database predicate and the native/workspace paths use one organization lock.
- Payment promises reserve amounts using the existing service; they do not pay money. Print A4/thermal and WhatsApp actions use saved invoices. WhatsApp opens a reviewable link; no message is sent by the test suites.

## Reused implementation

Native Purchase creation, line tax/totals, approval/status, payment promise and supplier access services; GST inclusive calculator; Mantle Asset receipts and ledgers; existing serial registration; Product.purchasePrice validation; Pricing default-list selection, set#PriceListItem and PriceChangeLog; scoped contact/tax registration services; ZenithReportTools escaping and formula-safe CSV downloads.

Register filters/search/paging/export run in the database. Export caps at 10,000 invoices; editor writes cap at 250 lines; serial posting caps at 1,000 units. Picker pages contain at most 31 products, stock details 201 facilities, audit/price history 100 rows. Batch metadata and aggregate stock avoid per-product queries. Saved Finds hold filters only, keyed by organization and user. JSON writes require POST, session token, module write access and active-organization ownership.

## Reproduce local verification

Use a disposable Moqui runtime with the matching framework/common components and this checkout's Zenith components. Run boot.groovy with the framework/Groovy classpath, moqui.runtime, moqui.conf and `-Dpurchase.workspace.qa.disposable=true`. Its configuration and live-connection guards accept only `jdbc:h2:mem:purchase-workspace...`; it loads clean seed/demo and the existing approved synthetic purchase-vendor-bills fixture, then destroys the memory database on exit.

**Native suite: 198 assertions passed.** Covers persisted values and unchanged foreign/issued/Sales controls, inclusive/exclusive rates, cess, composition/RCM, stock and price versions, tracked items, rollback after receipt/price writes, currency/warehouse/product ownership, marker retries, real approval permissions, view-only denial, stale versions, supplier-reference financial-year/India-midnight boundaries and concurrent duplicate submissions.

For browser checks, provision a separate empty synthetic localhost runtime with the same fixture and verify.groovy, then restore its fixture administrator role (the native suite deliberately removes it for its final denial checks). Set PURCHASE_QA_URL to its loopback origin, optionally PURCHASE_QA_CHROME to installed Chrome, and make Playwright available. Never point these runners at production or an existing customer database.

- `node docs/qa/purchase-invoice-workspace/verify.cjs`: 101 assertions covering create/save/submit, suppliers/products, optional HSN, custom items, notes, filters, Saved Finds, formula-safe CSV, print/share previews, cancellation retention, promises, stock/master-price/history UI and both /apps and /qapps at 360/768/1280/1600 pixels.
- `node docs/qa/purchase-invoice-workspace/check-rows-and-flows.cjs`: 34 assertions covering uniform rows at 1600/1366 pixels, live cess facts and distinct direct versus actual GRN-linked actions with an empty PO reference.

Browser runners create only prefixed synthetic records in their dedicated database. Close their browser contexts and stop only that owned preview, then remove its exact database files; no shared/customer/other-preview data is purged. Screenshots/logs belong in ignored tmp/, not the PR. Financial/schema deployment requires maintainer review and the normal deployment gate; this PR performs no production migration or deployment.

## Posted return balance check

On the disposable Purchase workspace runtime, append the records in
`return-balance-fixture.xml` to the test copy of the Purchase vendor-bill fixture
before initialization. Run `node docs/qa/purchase-invoice-workspace/verify-return-balance.cjs`
against fresh loopback port 18085 with the vendor-bill setup helper installed.
The browser checks both app views, the original invoice total, posted credit,
remaining balance, payment promise limit, and print preview. The source fixture
contains a posted return, a draft return, a payment already applied to the bill,
and a pending promise. This read-path fixture does not exercise accounting or
post new inventory movements.
