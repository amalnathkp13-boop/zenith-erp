# TAX-PUR-008 purchase return verification

The original report was blocked by an incomplete source bill, addressed separately in PR #561. Retesting reproduced a missing stock movement when finalizing an unlinked debit note. This PR links returns to original bill lines and owned stock lots, preserves issued bill snapshots, and reconciles posted return amounts against the purchase register.

## Owner review follow-up

Both invoice lists, invoice details, payment limits and the purchase dashboard now use the same organization-scoped return calculation. Original bill totals stay visible alongside posted returns and outstanding amounts. Batch reads use at most 500 ids per query. A posted return of 236 against an original 1180 bill leaves 944 outstanding. Draft returns and notes with a different supplier, organization or currency are excluded.

A linked return cannot post without the buying organization's accounting preferences and the approved transaction mapping. Finalization also checks that exactly one unreversed journal is posted for each accounting side that requires posting before recording the return as posted. Missing or failed accounting rolls back the stock movement and return credit. Previously posted returns can be replayed without another movement.

Saved unlinked stock drafts are preserved. The returns register counts affected drafts in the active organization, and each affected detail page explains how to create and review a linked replacement before cancelling its unposted predecessor. There is no automatic conversion, cancellation or stock posting. The audit also flags invalid or foreign product references for review. Live tenant counts have not been checked.

## Accounting release blocker

The owner/accountant must still approve the supplier-credit versus buyer-debit-note workflow and its GL accounts, tax treatment and credit application. Positive posting through that approved mapping has not been verified. No accounts or mappings have been invented. General-ledger/AP aging and statutory ITC reconciliation remain outside the demonstrated purchase-register balance.

The PR is ready for review at the user's explicit request. Its review state does not remove this accounting release blocker. Do not merge or deploy until the owner resolves it and a configured accounting workflow passes end to end.

## Disposable runtime

Use the isolated loopback runtime named `tax-pur008-runtime`, its own H2 copy and `-Dpos.qa.disposable=true`. Never install these helpers in production or a shared tenant. Preserve browser data and pending bills. Overlay the Purchase component, copy `fixture.xml` to `runtime/component/zenith-erp-purchase/Pur008Fixture.xml`, `qa-screen.xml` to `runtime/component/zenith-erp-pos/screen/zenith/pos/Pos/PurchaseReturnQa.xml`, and `verify-review.groovy` to `runtime/component/zenith-erp-purchase/Pur008Review.groovy`. Disable schedulers, mail and external delivery. The helpers require the named runtime, disposable QA user and active synthetic organization. Supply the public demo credential through `PUR008_PASSWORD` without committing it.

Set `PUR008_BASE`, `PUR008_OUT` and the installed Playwright module path. The default URL is `http://127.0.0.1:18170`. `setup.cjs` refuses an existing fixture organization. The report's 10/2/100/18 arithmetic and existing mechanical SAC/state controls are synthetic test inputs.

The original `verify.cjs`, `verify-followup.cjs` and `verify-ui-and-gate.cjs` record earlier 10-to-8, full-return, replay, concurrency, tax-snapshot and immutable-source checks. Their positive posting cases used the old no-accounting-preferences path and are historical evidence. They cannot certify the new accounting guard or be rerun successfully as positive posting tests without an approved accounting fixture. They have been retained without weakening those assertions.

Run `node docs/qa/tax-pur008/verify-review.cjs` against the retained disposable review database containing those posted controls. It exercises partial/full return reads, draft exclusion, payments, round-off, written-off and overpaid balances, batches larger than 500 ids, supplier/currency/organization isolation, scoped saved-draft diagnostics, and missing-preferences/mapping rejection. Each scenario rolls its synthetic controls back, and a separate request verifies that invoices, lines, links, accounting preferences, journals, assets, movements, issuances and payments are unchanged. The runner also checks posted replay and both dashboard snapshot routes. Native lists and saved-draft warnings are reviewed separately in `/apps` and `/qapps`.

For the visible saved-draft warning, the optional helper's `reviewAssertions` transition accepts `reviewCase=seedLegacy`. It creates only `PUR008_REVIEW_LEGACY_DRAFT` in the disposable organization and retains it for local review. It does not change stock or ledger balances.

The review database and synthetic preview draft are intentionally retained for localhost review. Test-data cleanup is not claimed complete while that preview is retained. No live tenant, customer bill or browser queue is changed.
