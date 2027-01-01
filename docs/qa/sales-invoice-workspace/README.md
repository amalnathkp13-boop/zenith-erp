# Sales invoice workspace verification

The register, creation screen and edit screen share one template and one scoped
JSON service on `/apps` and `/qapps`. The ERP navigation is not replaced.

## Existing code reused

- `SalesAccessServices.get#AuthorizedActiveOrganization` and
  `SecurityServices.check#ModuleWriteAccess` authorize every JSON operation.
  `SalesAccessServices.assert#RecordOrgAccess` guards requested invoice IDs; the
  loaded invoice, customer and shop owners are also checked explicitly.
- The org-strict `PartyPicker.xml` handles customer searches. Customer details,
  product selections, shops and invoice IDs are checked against the active org.
- `PricingServices.calculate#Price` supplies prices; catalog-related entity
  lookups are batched over a bounded selection.
- `SalesLineServices.validate#LineInput`, `refresh#DraftInvoiceTaxes` and
  `get#InvoicePayable` remain authoritative for validation, GST and money owed.
- `LocalizationServices.get#FinancialYearDates` preserves the existing screen's
  `INV/<financial-year>/<invoiceId>` automatic numbering policy. No issued
  invoice is renumbered or recalculated by opening the workspace.

The new metadata field holds editor-only terms, customer contact snapshots,
units and print preferences. Legal identity and financial totals are read from
the existing invoice fields. The new event entity records cancellation reasons,
activity and payment request IDs; it does not store a second financial total.

## Local runtime checks

Use an isolated synthetic tenant, never a production organization. Set
`INVOICE_QA_BASE`, `INVOICE_QA_USER`, `INVOICE_QA_PASSWORD`, `INVOICE_QA_OUT`
and optionally `INVOICE_QA_CHROME`. Credentials are supplied through the
environment, not stored in this directory.

```sh
node docs/qa/sales-invoice-workspace/verify.cjs
node docs/qa/sales-invoice-workspace/verify-buttons.cjs
```

These exercise draft persistence, stale writes, stored totals, finalization,
immutability, cancellation reasons, partial payments, invalid/foreign inputs,
POS protection, search/filter/paging, saved finds, CSV, print formats, keyboard
navigation, immediate quantity totals and both rendering shells. Sample IDs
are captured in `preview-invoices.json` so cleanup can target exact records.

`check-editor.cjs` is also called by the existing Sales staging acceptance suite.
It verifies actual keyboard entry and double-click behavior, explicit draft
persistence using the suite's independent database probe, slash focus and SVG
viewports. The existing legacy HTTP transitions and server print/CSV routes
retain their acceptance coverage.

## Changing an issued bill

An issued invoice opens on one POS-style screen (`.zinvw-bill`). Its number, items and total are never written
again. `InvoiceWorkspace.groovy` adds three actions, each locked, versioned and safe to repeat by `requestId`:

- `amend` turns quantity and rate edits into a finalized credit note (down) and/or debit note (up), linked line by
  line to the invoice. The change is kept in the note's `salesWorkspaceJson`; "now" quantities and totals are
  derived from those notes. Credit first lowers what the bill still owes; the rest is what the shop gives back.
- `changePayment` cancels the one payment on the bill and records the same amount by the new method. "Pay later"
  only cancels it. Payments made in Accounting, by link or in parts are refused.
- `changeCustomer` closes the bill with a credit note and finalizes a new invoice, with its own number, for the
  new customer. Items and payment move to it.

Money returned to the customer and stock put back on the shelf are not recorded by these actions.

Known limits of changing an issued bill:

- A note made by a change, or any note whose money is used, keeps its status; it cannot be cancelled, written off or unpaid.
- An unpaid added amount shows as due on the bill, but the home dashboard and Accounting receivables read only sales
  invoices, so they do not include debit notes.
- A finalized credit note made by hand now lowers what its bill, and any debit note on it, still owes.
- "Give back" only shows the amount. Paying the customer back and correcting stock stay manual.
- Reversing a payment sets a Sent or Acknowledged bill back to Finalized.
- The customer of an SEZ bill cannot be changed. A bill moved to an SEZ buyer is a normal taxed bill.
- With Mantle ledger posting set up for the organization, item and customer changes are refused and nothing is saved,
  because there is no posting rule for sales credit and debit notes. Notes made by hand have the same limit.

`check-changes.cjs` runs inside the Sales acceptance suite on invoices it creates itself, and covers the actions,
their refusals and the screen on both shells.

## Independent database proof and cleanup

On the disposable runtime only, install `qa-screen.xml` as
`zenith/sales/InvoiceWorkspaceQa.xml`, enable the existing
`-Dsales.qa.disposable=true` switch and restart. The helper rejects other
users/organizations and arbitrary prefixes; it is **not an application screen
and must never be deployed**.

```sh
node docs/qa/sales-invoice-workspace/cleanup.cjs /path/to/preview-invoices.json
```

The helper independently queries invoice headers and items. The cleanup check
reconciles taxable values, line tax, rounding, payments and balances, captures
exact owned IDs, deletes only those IDs, and confirms zero remaining fixtures.
It writes `database-proof-and-cleanup.json` outside the repository.

## Existing-record isolation regression

With the guarded helper installed and the existing disposable POS A/B fixture
accounts available, also set `INVOICE_QA_OTHER_USER` and
`INVOICE_QA_OTHER_PASSWORD`, then run:

```sh
node docs/qa/sales-invoice-workspace/verify-access.cjs
```

This creates a real draft and finalized invoice under the second organization.
The first organization must reject both detail views, draft writes, finalization,
cancellation and payment, plus actual foreign customer/shop/product selections.
The second account independently verifies that both records remain unchanged.
Cleanup deletes only the captured IDs through each owner account and confirms
zero remaining fixtures. This covers existing foreign records rather than only
nonexistent IDs.

## Limits and recovery

The register pages in the database (10/20/50 rows, with 100-row export batches),
and CSV requests above 10,000 matches ask for narrower filters. Product search
returns 25 candidates per request; a saved invoice loads its selected products
separately. Customer search uses the existing 25-result PartyPicker. If more
than 10,000 asset rows match a catalog batch, the UI reports unavailable stock
detail rather than showing a truncated stock balance; use Inventory for full
tracking. Draft writes support at most 500 lines.

A stale editor must reload its stored draft before retrying. Finalized and
cancelled items stay read-only. POS invoices use their original return
or refund workflows; other issued invoices are changed as described above. There are no new approval/status states or data
migrations for existing invoices.

## Review regression coverage

`verify-invoice-review.groovy` is installed only in the disposable Sales CI profile and run by its guarded `verifySalesReview` transition. It exercises malformed stored seller registration, invalid explicitly typed GSTIN, numbering/FY after reading an existing blank-number draft, legacy custom-number duplicates, Customer-role validation, OrderItemBilling and parent-line write guards, supported unpaid cancellation, and rejection when the receivable flow disallows cancellation. Each synthetic case rolls back its transaction.

Order-linked and adjustment/parent-linked drafts are read-only in this editor; their links are never deleted or flattened. Unregistered seller defaults are blank rather than invalid inferred GSTIN/state values. Optional customer registration and catalogue price reads isolate lookup errors, while billing writes still fail atomically. Unknown catalogue prices remain unavailable, never invented as zero prices. Register ties use the update timestamp before the invoice ID.

A4 preview embeds the existing authenticated FOP `InvoicePrint` route and its existing tax-invoice template; Open PDF opens the document for printing/saving. The format selector retains the compact thermal receipt preview. The render-mode declaration supports HTML, Quasar and Vuetify; apps/qapps have browser acceptance coverage. Issued invoices and existing numbers are never changed by opening or printing them.
