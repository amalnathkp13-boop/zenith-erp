# Selling Price billing cutover and verification

Selling Price uses the existing general consumer ProductPrice (List, with legacy Current compatibility). Product.mrpAmount and purchasePrice stay independent. No second product price column was added to Product.

## Behaviour changes for live tenants

- New Product shows Selling Price, Purchase Price and MRP in that order. Inventory Products shows Selling Price beside MRP, including live search, pagination and CSV.
- Retail, Wholesale and Custom inherit Selling Price when their override is blank. An explicit override, including zero, wins. Existing zero-price manager approval remains required.
- POS, KOT, sales product entry and offline catalog exports use Selling Price for defaults. Missing Selling Price is reported; a blank price is never silently replaced with MRP or purchase cost.
- CSV ListPrice is Selling Price; MRP remains MRP. A blank imported ListPrice preserves an existing price; zero is configured.
- Paid offline bills retain captured prices when synchronized. Replay uses the existing acknowledgement ledger and completion/stock services.
- Existing issued bill amounts/numbers are not repriced by the migration. Existing refund policy, buying calculations and inventory valuation are outside this change.

## Deployment gate: migrate before accepting traffic

This is not a production migration performed by Codex. Do not deploy the billing cutover into normal traffic before this gate is complete. The release operator must stage these components in an isolated maintenance runtime using the normal authorized deployment procedure, with user traffic and workers paused.

1. Take and verify a restorable database backup. Save its reference outside the ERP and export current ProductPrice/mode-price counts and dry-run reports.
2. As a platform administrator, select each owning organization explicitly. Include every organization's owned products and variants; facility/store filters must not omit products.
3. Call zenith.pricing.SellingPriceMigrationServices.migrate#MissingSellingPrices with organizationPartyId, a stable runId, dryRun=true and no cursor initially. Save the report, nextProductId and hasMore. Continue by nextProductId while hasMore=true. Each call is one bounded page of 100 products.
4. Review preserved, copy-mrp, needs-price, invalid-selling-price and invalid-mrp entries. No legal values or prices are invented. Invalid/over-precision legacy MRP requires an owner decision, not silent rounding.
5. Only after confirming the backup, repeat the reviewed pages with dryRun=false and backupConfirmed=true. Only missing Selling Price is copied from the exact existing MRP. Configured Selling Price/zero and mode overrides are retained. Save returned backupId values.
6. Repeat the dry run: migrated rows must be preserved. Resolve remaining missing prices with the owner before enabling sale of those products. Verify counts and representative receipts/stock for every organization, including POS and KOT.
7. Start the release normally and verify both /apps and /qapps. Keep the backup and journal through acceptance. No automatic startup migration exists.

## Recovery

Use restore#MigratedSellingPrice with the exact captured backupId and its owning organization selected by an administrator. Recovery removes the newly created price or restores the previous missing price, then refreshes the catalog revision. It refuses if the migrated row or its timestamp changed; it never overwrites a later operator edit. A repeated successful restore is harmless. Reconcile a refused restore against the audit log with the owner. If migration apply fails, its page transaction rolls back; inspect the error and retry the same page after correction. Never reset issued documents or bill numbers.

## Local verification performed

All values below are existing approved synthetic QA values in a separate H2 runtime on port 18174. No production migration, printing or WhatsApp transmission was performed.

- Product form: Selling90, Purchase100, MRP100; edit85 then90 retained independent values. Equal desktop price columns and a stacked390px form were inspected. Created and saved through /apps and /qapps (existing save navigation returns /apps).
- Actual POS UI: 20 units at90, subtotal1800, GST324, paid2124. Stored stock1000 became980; the receipt matched stored items and totals.
- Actual discount transition:2 at90 with10% discount -> taxable162, GST29.16, payable191 after existing rounding.
- Actual KOT save/checkout:2 at90, tax32.40, payable212. Repeated checkout returned the same transaction and one payment.
- Offline export/import/replay: default90, MRP100 separate; one captured2-unit bill at180, replay acknowledged without another payment or stock deduction. Tracked stock100 became96 across the offline2 and KOT2 sales.
- Native POS invoice mirror invoked explicitly in the test runtime: stored amount90 and idempotent repeat. Scheduler execution was disabled locally and is not claimed.
- Restricted cashier: default90 add/void/close succeeded with its existing terminal assignment restored afterward.
- 26 core service assertions passed: all three modes, zero, clearing, missing-price handling, scope, dry run, copy-only-missing, preserved85/zero, idempotency, journal, recovery, unchanged completed bills.
- 9 override/import assertions plus actual Product Prices savePrices transition: Retail85/zero/blank preserved Selling90 and MRP100; independent import and zero handling passed.
- 7 negative assertions: backup confirmation, malformed run ID, invalid numeric values, foreign-product denial, edited-price recovery refusal and newer-price preservation.
- 21 stored billing/stock/approval assertions passed. Free pricing still uses manager approval.

## Regression coverage and remaining gates

Existing disposable POS/Sales fixtures now seed explicit ProductPrice defaults using their existing approved amounts; the intentionally unpriced fixture remains unpriced. Existing mode-price integration tests now change Selling Price while holding MRP100 stable. Form tests assert Selling Price placeholders; removal/category fixtures specify their intended sale price.

Products-list initial/live-search/CSV verification passed on both surfaces, including configured zero. Before ready: run local guards/XML/JS checks after final edits, run current-head GitHub acceptance/guards/linked-issue, and exercise sales quote-to-order-to-invoice plus added-line amendment at runtime. Keep draft while any gate is unresolved. A green static check alone does not establish untested runtime behavior.

The isolated local preview retains synthetic evidence for the user's review; it has not been purged yet. No test bridge, credentials, runtime database or screenshots are shipped as product code.
