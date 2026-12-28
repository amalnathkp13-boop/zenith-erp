# Selling Price billing cutover and verification

Selling Price uses the existing general consumer ProductPrice (List, with legacy Current compatibility). Product.mrpAmount and purchasePrice stay independent. No second product price column was added to Product.

## Behaviour changes for live tenants

- New Product shows Selling Price, Purchase Price and MRP in that order. Inventory Products shows Selling Price beside MRP, including live search, pagination and CSV.
- Retail, Wholesale and Custom inherit Selling Price when their override is blank. An explicit override, including zero, wins. Existing zero-price manager approval remains required.
- A missing or non-positive calculated list/rule price keeps the shared Selling Price/legacy default. The terminal grid follows the same rule. An explicitly saved zero Selling Price or mode override remains zero and requires the existing free-item approval.
- POS, KOT, sales product entry and offline catalog exports use Selling Price for defaults. Explicitly missing Selling Price is reported; unreviewed legacy products retain their previous MRP/general billing default until adoption. Purchase cost is never used as a selling fallback.
- CSV ListPrice is Selling Price; MRP remains MRP. A blank imported ListPrice preserves an existing price; zero is configured.
- Paid offline bills retain captured prices when synchronized, including legacy saved snapshots. Trusted service callers retain an explicitly supplied non-default rate; omitted rates use Selling Price. Replay uses the existing acknowledgement ledger and completion/stock services.
- Existing issued bill amounts/numbers are not repriced by the migration. Existing refund policy, buying calculations and inventory valuation are outside this change.

## Reviewed rollout without a deployment-time billing change

Deployment preserves the old effective default for every product whose general ProductPrice has not been explicitly saved or reviewed: positive MRP first, otherwise the existing eligible general price. An existing general price85 with MRP0 stays85. The nullable ProductPrice.sellingPriceReady indicator records explicit adoption; it does not duplicate the price amount. Saving Selling Price, importing ListPrice, creating sample products or applying a reviewed migration sets it to Y. An explicitly blank Selling Price stays missing even when MRP exists. New products require their intended Selling Price.

No production migration was performed. A release operator uses the existing authorized deployment and backup procedure:

1. Verify a restorable database backup. Plan during a controlled pricing window, retaining the dry-run output outside the ERP.
2. As a platform ADMIN, call zenith.pricing.SellingPriceMigrationServices.run#SellingPriceCutover with a stable runId and dryRun=true. Omit organizationPartyIds to discover every internal organization in bounded pages, or supply the reviewed organization group. Products are planned in pages of100. No active-organization preference is required for this explicit administrator operation.
3. Save manifestJson. Review each comparison: owning organization, product, MRP, prior general price, oldEffectivePrice, newSellingPrice, status and zeroRequiresApproval. Old/new effective amounts must agree for the compatibility cutover. Positive MRP is retained; zero/null MRP preserves an existing nonzero general price. Already-entered Selling Prices are preserved. Resolve needs-price/invalid-mrp with the owner rather than inventing values or silently rounding.
4. Apply with the same runId, exact saved manifestJson, dryRun=false and backupConfirmed=true. All pages are checked before the first write, and each page is checked again under its organization/product locks. A changed candidate page is rejected and must be reviewed again. Each page commits independently, so interrupted work can resume with the same manifest; completed pages and later operator edits are protected by the journal/readiness marker.
5. Save pageResults and backupIds. Verify representative POS, KOT, offline replay and stock movements for each organization. Existing issued amounts/numbers, MRP, purchase cost and mode overrides are unchanged.

For an individual page, migrate#MissingSellingPrices exposes the same bounded plan/apply operation. Use legacyMrpCutover=true; dry-run returns planDigest. Apply requires exact reviewed productIds (at most100), reviewDigest=planDigest and backupConfirmed=true. Cursor-based apply is rejected. Repeating a completed page is harmless. The separate legacyMrpCutover=false missing-only repair preserves configured general prices; it is not the compatibility cutover. No automatic startup migration or all-tenant write runs during deploy.

## Recovery

Use restore#MigratedSellingPrice with the exact captured backupId and its owning organization selected by an administrator. Recovery removes a newly created price or restores the exact prior general price and readiness marker (including zero or missing), then refreshes the catalog revision. Restored legacy entries remain marked as cut over; rerunning the migration cannot undo recovery or a later manual price correction. Reconcile any deliberate roll-forward by exact product with the owner rather than deleting journal history. It refuses if the migrated row or its timestamp changed; it never overwrites a later operator edit. A repeated successful restore is harmless. Reconcile a refused restore against the audit log with the owner. If migration apply fails, its page transaction rolls back; inspect the error and retry the same page after correction. Never reset issued documents or bill numbers.

## December 24 owner re-review

Verified the merge with upstream cc36f4dd in a separate disposable runtime on port18177. The existing preview database, browser data and pending bills were preserved.

- 23 native review assertions passed, including a calculated zero list price falling back to saved Selling85 in both native add and grid, explicit saved zero retaining manager approval, reviewed multi-organization migration and cleanup.
- All five native golden cases passed using rollback-only clones of the current CI fixture, including the owner's new legacy product with MRP150 and no ProductPrice. The totals were118,604.80/payable605,84,split118 and legacy177 including27GST. Issued documents and the fixture were not modified.
- All14 restricted-cashier checks passed with no active-organization preference, including native payment1700 for20 units at85, stock1000->980, exactly one -20 movement, KOT price consistency and foreign-organization rejection. The temporary records were rolled back and the preference restored.
- Real Chrome HTTP/render checks passed for an explicit session and terminal auto-resume with the synthetic cashier preference cleared. Both SSR grids displayed the legacy150 price without a pending-price marker. The no-session chooser displayed assignment guidance without a pricing exception; an unknown session was denied. Temporary unsaved carts, product and session were removed by captured IDs, and the preference was restored. This is not a completed UI payment or a new /qapps browser verification.
- The standard runtime suite now also checks explicit-session and terminal-auto-resume SSR pricing with its disposable manager preference cleared, restoring it in finally. Current-head GitHub acceptance, guards and linked-issue remain required after the push.

## Earlier owner-review verification

All tests used the isolated disposable H2 runtime on port18174. No customer environment or production prices were changed.

- 37 cutover/manual-discount/cleanup checks passed: unreviewed legacy billing is preserved, MRP0/general85 remains85, reviewed migration and exact recovery work, later edits are protected, and default/manual75.50 pricing retains tax calculations.
- 21 all-organization driver and free-item checks passed: two owner plans, old/new effective equality, stale manifest rejection before writes, application, repeat, later-edit protection, blank ADMIN preference, exact cleanup, and a real zero-price-list payment blocked pending manager approval.
- 14 real restricted-cashier checks passed without ACTIVE_ORGANIZATION: existing terminal membership/assignment, Selling85/MRP100, Retail/Wholesale defaults, KOT receipt, native20-unit payment1700/completion, stock1000->980 and exactly one -20 movement; foreign-owner access denied. All temporary products, sessions, bills, payments and assets were rolled back; the synthetic cashier preference was restored.
- Four native billing golden cases passed again after these fixes:118,604.80/payable605,84 and split118 with two payments. All test products, sessions, bills and payments were rolled back.
- The product edit page was inspected and explicitly saved through the real UI: Selling90, Purchase100, MRP100, stock980. The older127.0.0.1 POS browser page had stale session/CSRF state; it is not counted as a successful new UI bill. Existing browser data and pending bills were preserved.
- Current-head acceptance remains a separate required gate after pushing; previous successful CI belongs to the previous head. PR stays draft until user approval.

## Historical verification before owner review

All values below are existing approved synthetic QA values in a separate H2 runtime on port 18174. No production migration, printing or WhatsApp transmission was performed.

- Product form: Selling90, Purchase100, MRP100; edit85 then90 retained independent values. Equal desktop price columns and a stacked390px form were inspected. Created and saved through /apps and /qapps (existing save navigation returns /apps).
- Actual POS UI: 20 units at90, subtotal1800, GST324, paid2124. Stored stock1000 became980; the receipt matched stored items and totals.
- Actual discount transition:2 at90 with10% discount -> taxable162, GST29.16, payable191 after existing rounding.
- Actual KOT save/checkout:2 at90, tax32.40, payable212. Repeated checkout returned the same transaction and one payment.
- Offline export/import/replay: default90, MRP100 separate; one captured2-unit bill at180, replay acknowledged without another payment or stock deduction. Tracked stock100 became96 across the offline2 and KOT2 sales.
- Native POS invoice mirror invoked explicitly in the test runtime: stored amount90 and idempotent repeat. Scheduler execution was disabled locally and is not claimed.
- Restricted cashier: default90 add/void/close succeeded with its existing terminal assignment restored afterward.
- 26 general-price and missing-only repair assertions passed: all three modes, zero, clearing, missing-price handling, scope, dry run, copy-only-missing, preserved85/zero, idempotency, journal, recovery, unchanged completed bills.
- 20 explicit legacy-MRP cutover assertions and six persisted-replay/manifest-validation assertions passed: old blank/different prices copied from positive MRP (the current review tests supersede the former zero-overwrite expectation), equal prices journaled, old mode overrides retained, later edits protected, exact prior zero/nonzero/missing recovered, and new products excluded.
- 9 override/import assertions plus actual Product Prices savePrices transition: Retail85/zero/blank preserved Selling90 and MRP100; independent import and zero handling passed.
- Product Prices browser regression passed21 checks on /apps and /qapps: independent shop overrides, save/refresh/history navigation, invalid values/token and foreign-write rejection, with MRP and fixture Selling Price unchanged and original overrides restored. ListPrice-only import20 then25 retained blank MRP and metric unit; rejected negative input preserved the whole product/price snapshot. The force-new import probe was cleaned by exact captured product/price/history IDs.
- 7 negative assertions: backup confirmation, malformed run ID, invalid numeric values, foreign-product denial, edited-price recovery refusal and newer-price preservation.
- 21 stored billing/stock/approval assertions passed. Free pricing still uses manager approval.
- The guarded legacy-stock fixture now explicitly seeds its existing Selling Price100. All19 native legacy-stock checks passed locally, with and without opening history: physical101 ->99 and free81 ->79 for two billed units, exact-once invoice replay/audit and both Stock Levels surfaces. Two synthetic completed bills and their test stock remain in the isolated preview for review.
- The decimal manual-rate regression failed before the compatibility fix and passed afterward: default90 remains independent of MRP100, supplied75.50 is manual, two units less10 produce taxable141 and GST25.38, and a captured rate stays locked even when equal to the default. The original35-assertion probe leaves no products, prices, modes, journals, history, session, carts, lines or tax rows.
- The four original CI billing golden cases passed through native services using rollback-only clones of docs/infra/ci/seed/billing.xml: Retail118, Wholesale604.80/payable605, Employee84, and split118 with two payments. Explicit saved Selling Prices reuse the existing100/200/100 fixture amounts; golden totals and mode overrides are unchanged. All probe products/bills/payments rolled back.

## Regression coverage and remaining gates

The standard disposable POS runtime suite runs the37-check cutover verifier,23-check reviewed all-organization driver verifier and14-check real cashier verifier through guarded disposable QA routes. Temporary products/prices/mode prices/journals/history/bills/assets are cleaned or rolled back. The existing workflow discovers the verifier without a workflow change.

Existing disposable POS/Sales fixtures now seed explicit ProductPrice defaults using their existing approved amounts; the intentionally unpriced fixture remains unpriced. Existing mode-price integration tests now change Selling Price while holding MRP100 stable. Form tests assert Selling Price placeholders; removal/category fixtures specify their intended sale price.

Products-list initial/live-search/CSV verification passed on both surfaces, including configured zero. Native quote/order/invoice defaults and direct draft-invoice add passed at90/MRP100; clean three-unit conversion totaled318.60 with48.60GST. Adding one draft-invoice unit totaled424.80 with64.80GST, and conversion replay kept one invoice. An isolated cloned-bill amendment probe added at90, then rolled back completely: no clone persisted and the original bill/items were unchanged. Before ready: run local guards/XML/JS checks after final edits and current-head GitHub acceptance/guards/linked-issue. Keep draft while any gate is unresolved. A green static check alone does not establish untested runtime behavior.

The isolated local preview retains synthetic evidence for the user's review; it has not been purged yet. No test bridge, credentials, runtime database or screenshots are shipped as product code.

## Explicitly priced single SKU beside pack variants

POS previously removed the base SKU from its variant picker and rejected it on add, even after an independent Selling Price was saved. Physical base SKUs with an explicitly adopted, valid Selling Price are now offered as `(single)` beside their existing child SKUs. Selection-only parents and unadopted legacy parents remain excluded. No price, purchase cost, MRP, pack conversion or issued bill is rewritten.

The picker and add path reuse `PosVariantParentLines.groovy` and `ProductPriceServices.get#SellingPrices`. Held-cart recall, both offline replay versions and KOT use the same eligibility check with their existing authorized session/terminal context. Existing manual overrides and free-item approval still apply. Single and pack stock remain separate SKUs; this change does not unpack stock automatically.

Verification in an isolated disposable H2 runtime:

- Before the fix, the priced base was absent and the shared guard rejected it. After the fix, all 14 focused assertions passed, including Selling200 independent of Purchase100/MRP220, pack1800 unchanged, selection-only/legacy-parent exclusion, a native 20-unit payment4000 and stock1000 to980 with one -20 movement. Temporary native fixtures rolled back.
- The real force-new variant-selection service added separate single/pack lines at200/1800. Replaying the same request added no extra quantity.
- All 17 restricted-cashier HTTP assertions passed with ACTIVE_ORGANIZATION cleared: saved single85, child option retained, payment1700 for20 units, stock1000 to980 exactly once, KOT receipt85, foreign-owner denial and no temporary fixture residue.
- Actual localhost POS UI: single200 and pack1800 appeared in the existing picker; Retail, Wholesale and the fixture's Custom mode retained200. A one-single cash payment completed and Bill History displayed200. No printing or WhatsApp transmission was performed.
- A synthetic local preview is retained for the user's review, separately from the rolled-back automated probes. It contains no live account or product data. The /qapps POS entry handed off to the same /apps terminal as designed. The saved UI bill was independently read from the database: one single line at200, one payment200, stock1000 to999 and one -1 movement, with Purchase100/MRP220 unchanged. Current-head GitHub acceptance remains a separate gate before ready for review.

## PR 698 offline and KOT re-review

The catalogue previously marked every variant parent as selection-only, even when its single SKU had an explicitly saved Selling Price. Consequently an online-added single could not be paid after disconnection. The same flag also blocked KOT search. A shared pure eligibility closure now uses the already authorized price batches and their readiness snapshots in the recovery guard, POS catalogue and KOT menu. No extra catalogue query, persisted field, client pricing copy or new endpoint is introduced.

Verified on the isolated localhost runtime with synthetic fixtures:

- The pre-fix catalogue returned requiresVariant=true for Selling200/Purchase100/MRP220. The corrected catalogue returns false for that single and true for an unpriced parent.
- All22 restricted-cashier HTTP assertions passed, including missing-preference billing/stock checks, single-versus-selection-only catalogue flags, KOT eligibility, foreign-owner denial and rolled-back fixture cleanup. The catalogue tax-export probe temporarily selects only its synthetic organization and restores the blank preference; the billing/stock probes still run without it.
- Real Chrome: add one single online at200, disconnect only the QA tab, cash-pay200 offline, reconnect; History shows a normal200 bill. Separately, add the single while already offline, pay200 and reconnect; the second normal200 bill appears. Both pending entries were acknowledged. No real account/browser data was cleared.
- Real Chrome: an unpriced parent refuses an offline add with variant-selection guidance and leaves the cart empty. Its online picker offers only the separate pack, with no unpriced single option.
- Independent stored-state verification: the two review UI bills each contain one single at200 and one payment200; the original online draft was reused. Stock999 became997 with exactly two additional -1 movements. Replaying both saved sync snapshots returned their existing acknowledgements without another bill, payment or movement. No unpriced parent line was stored; the prior issued preview bill and Purchase100/MRP220 remained unchanged.
- KOT actual menu search/add displays a single line200 independently from the pack1800. The unchanged offline lookup/quote code also passed five assertions against the actual exported KOT workspace: single200 allowed, selection-only parent rejected. A full offline KOT checkout/payment was not performed locally.

The synthetic preview remains separate from the rollback-only probes. No issued bill was edited/renumbered, no production migration or live test was performed, and no printing/WhatsApp transmission occurred. Current-head CI and reviewer re-review remain separate gates.
