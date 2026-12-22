# Selling Price billing cutover and verification

Selling Price uses the existing general consumer ProductPrice (List, with legacy Current compatibility). Product.mrpAmount and purchasePrice stay independent. No second product price column was added to Product.

## Behaviour changes for live tenants

- New Product shows Selling Price, Purchase Price and MRP in that order. Inventory Products shows Selling Price beside MRP, including live search, pagination and CSV.
- Retail, Wholesale and Custom inherit Selling Price when their override is blank. An explicit override, including zero, wins. Existing zero-price manager approval remains required.
- POS, KOT, sales product entry and offline catalog exports use Selling Price for defaults. Missing Selling Price is reported; a blank price is never silently replaced with MRP or purchase cost.
- CSV ListPrice is Selling Price; MRP remains MRP. A blank imported ListPrice preserves an existing price; zero is configured.
- Paid offline bills retain captured prices when synchronized, including legacy saved snapshots. Trusted service callers retain an explicitly supplied non-default rate; omitted rates use Selling Price. Replay uses the existing acknowledgement ledger and completion/stock services.
- Existing issued bill amounts/numbers are not repriced by the migration. Existing refund policy, buying calculations and inventory valuation are outside this change.

## Deployment gate: migrate before accepting traffic

This is not a production migration performed by Codex. Do not deploy the billing cutover into normal traffic before this gate is complete. The release operator must stage these components in an isolated maintenance runtime using the normal authorized deployment procedure, with user traffic and workers paused.

1. Take and verify a restorable database backup. Save its reference outside the ERP and export current ProductPrice/mode-price counts and dry-run reports.
2. As a platform administrator, select each owning organization explicitly. Include every organization's owned products and variants; facility/store filters must not omit products.
3. For clients previously billing from MRP, call zenith.pricing.SellingPriceMigrationServices.migrate#MissingSellingPrices with organizationPartyId, a stable runId, legacyMrpCutover=true, dryRun=true and no cursor initially. Save every report, productId, nextProductId and hasMore before traffic resumes. Continue the plan by nextProductId while hasMore=true. Each call is one bounded page of 100 products. Freeze this reviewed list of old-product IDs; new products must never be added to it.
4. Review copy-mrp, already-cut-over, needs-price and invalid-mrp entries. No legal values or prices are invented. Invalid/over-precision legacy MRP requires an owner decision, not silent rounding.
5. Only after confirming the backup, apply with legacyMrpCutover=true, dryRun=false, backupConfirmed=true and the exact reviewed productIds (maximum 100 per call, no paging cursor). Each old product receives its exact saved MRP, including zero, even if an older separately stored general ProductPrice differs. Every valid reviewed product is journaled, including already-equal prices, so reruns cannot overwrite later Selling Price edits. Mode overrides, purchase price, MRP and issued documents remain unchanged. Save returned backupId values.
6. Repeat the legacy dry run: migrated rows must report already-cut-over, including restored rows. A new runId must not bypass this guard. Resolve remaining missing prices with the owner before enabling sale of those products. Verify counts and representative receipts/stock for every organization, including POS and KOT.
7. Start the release normally and verify both /apps and /qapps. Keep the backup and journal through acceptance. No automatic startup migration exists.

New-product creation never invokes the migration. A new product with MRP but no Selling Price stays unpriced until an authorized user enters its sale rate. The default legacyMrpCutover=false policy remains a separate, explicit missing-only repair: it preserves configured prices and is not the old-client cutover procedure.

## Recovery

Use restore#MigratedSellingPrice with the exact captured backupId and its owning organization selected by an administrator. Recovery removes a newly created price or restores the exact prior general price (including zero or missing), then refreshes the catalog revision. Restored legacy entries remain marked as cut over; rerunning the migration cannot undo recovery or a later manual price correction. Reconcile any deliberate roll-forward by exact product with the owner rather than deleting journal history. It refuses if the migrated row or its timestamp changed; it never overwrites a later operator edit. A repeated successful restore is harmless. Reconcile a refused restore against the audit log with the owner. If migration apply fails, its page transaction rolls back; inspect the error and retry the same page after correction. Never reset issued documents or bill numbers.

## Local verification performed

All values below are existing approved synthetic QA values in a separate H2 runtime on port 18174. No production migration, printing or WhatsApp transmission was performed.

- Product form: Selling90, Purchase100, MRP100; edit85 then90 retained independent values. Equal desktop price columns and a stacked390px form were inspected. Created and saved through /apps and /qapps (existing save navigation returns /apps).
- Actual POS UI: 20 units at90, subtotal1800, GST324, paid2124. Stored stock1000 became980; the receipt matched stored items and totals.
- Actual discount transition:2 at90 with10% discount -> taxable162, GST29.16, payable191 after existing rounding.
- Actual KOT save/checkout:2 at90, tax32.40, payable212. Repeated checkout returned the same transaction and one payment.
- Offline export/import/replay: default90, MRP100 separate; one captured2-unit bill at180, replay acknowledged without another payment or stock deduction. Tracked stock100 became96 across the offline2 and KOT2 sales.
- Native POS invoice mirror invoked explicitly in the test runtime: stored amount90 and idempotent repeat. Scheduler execution was disabled locally and is not claimed.
- Restricted cashier: default90 add/void/close succeeded with its existing terminal assignment restored afterward.
- 26 general-price and missing-only repair assertions passed: all three modes, zero, clearing, missing-price handling, scope, dry run, copy-only-missing, preserved85/zero, idempotency, journal, recovery, unchanged completed bills.
- 20 explicit legacy-MRP cutover assertions and six persisted-replay/manifest-validation assertions passed: old blank/different/zero prices copied from MRP, equal prices journaled, old mode overrides retained, later edits protected, exact prior zero/nonzero/missing recovered, and new products excluded.
- 9 override/import assertions plus actual Product Prices savePrices transition: Retail85/zero/blank preserved Selling90 and MRP100; independent import and zero handling passed.
- Product Prices browser regression passed21 checks on /apps and /qapps: independent shop overrides, save/refresh/history navigation, invalid values/token and foreign-write rejection, with MRP and fixture Selling Price unchanged and original overrides restored. ListPrice-only import20 then25 retained blank MRP and metric unit; rejected negative input preserved the whole product/price snapshot. The force-new import probe was cleaned by exact captured product/price/history IDs.
- 7 negative assertions: backup confirmation, malformed run ID, invalid numeric values, foreign-product denial, edited-price recovery refusal and newer-price preservation.
- 21 stored billing/stock/approval assertions passed. Free pricing still uses manager approval.
- The guarded legacy-stock fixture now explicitly seeds its existing Selling Price100. All19 native legacy-stock checks passed locally, with and without opening history: physical101 ->99 and free81 ->79 for two billed units, exact-once invoice replay/audit and both Stock Levels surfaces. Two synthetic completed bills and their test stock remain in the isolated preview for review.
- The decimal manual-rate regression failed before the compatibility fix and passed afterward: default90 remains independent of MRP100, supplied75.50 is manual, two units less10 produce taxable141 and GST25.38, and a captured rate stays locked even when equal to the default. The combined35-assertion probe leaves no products, prices, modes, journals, history, session, carts, lines or tax rows.
- The four original CI billing golden cases passed through native services using rollback-only clones of docs/infra/ci/seed/billing.xml: Retail118, Wholesale604.80/payable605, Employee84, and split118 with two payments. Explicit saved Selling Prices reuse the existing100/200/100 fixture amounts; golden totals and mode overrides are unchanged. All probe products/bills/payments rolled back.

## Regression coverage and remaining gates

The standard disposable POS runtime suite now runs verify-selling-price-cutover.groovy through its administrator-only QA route:21 cutover assertions, five default/manual-price and discount assertions, and nine rollback cleanup assertions, with no fixture products/prices/mode prices/journals/history left behind. The existing workflow discovers the verifier without a workflow change.

Existing disposable POS/Sales fixtures now seed explicit ProductPrice defaults using their existing approved amounts; the intentionally unpriced fixture remains unpriced. Existing mode-price integration tests now change Selling Price while holding MRP100 stable. Form tests assert Selling Price placeholders; removal/category fixtures specify their intended sale price.

Products-list initial/live-search/CSV verification passed on both surfaces, including configured zero. Native quote/order/invoice defaults and direct draft-invoice add passed at90/MRP100; clean three-unit conversion totaled318.60 with48.60GST. Adding one draft-invoice unit totaled424.80 with64.80GST, and conversion replay kept one invoice. An isolated cloned-bill amendment probe added at90, then rolled back completely: no clone persisted and the original bill/items were unchanged. Before ready: run local guards/XML/JS checks after final edits and current-head GitHub acceptance/guards/linked-issue. Keep draft while any gate is unresolved. A green static check alone does not establish untested runtime behavior.

The isolated local preview retains synthetic evidence for the user's review; it has not been purged yet. No test bridge, credentials, runtime database or screenshots are shipped as product code.
