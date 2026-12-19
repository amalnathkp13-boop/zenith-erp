# TAX-PUR-008 — purchase return retest (draft)

The supplied report is a blocked test, caused by the incomplete source bill. PR #561 addresses that source-state blocker separately. Retesting also reproduced a missing stock-posting workflow: finalizing an unlinked 236 debit note left the received quantity at 10 and created no issuance.

This candidate adds an explicit source-bill link, original-line tax snapshots, a selected owned stock lot, atomic finalization, replay protection and purchase-register reconciliation. The original bill's issued totals, lines and identity remain unchanged. Returns are stored as positive note magnitudes; their signed credit effect in the purchase reconciliation is negative. Payment promises are capped by that register balance. Legacy issued notes are untouched; new unlinked physical-stock lines are rejected instead of silently leaving inventory unchanged. No stock is posted by draft creation or line entry.

## Required accounting decision — do not mark ready

This is **not yet a complete supplier-credit accounting implementation**. The existing `InvoiceDebitNote` type has no supplied GL transaction mapping. The new preflight rejects an accounting-enabled organization with a missing mapping before stock or credit posting. The owner/accountant must confirm supplier credit memo versus buyer debit note, then verify/complete credit application, GL postings, AP dashboard/aging and statutory ITC reporting. The demonstrated 944 is the **Purchase register** balance; existing independent accounting reports and tax-portal filing are not certified by these tests. Do not merge/deploy or mark ready based only on the local register result. No GL accounts, statutory identities or mapping values were fabricated.

Serialized goods and refunds of already paid/promised balances deliberately fail closed into their dedicated workflows. No serial identities, cash settlement or tax-portal acknowledgement is fabricated. Native finalization/GL services are retained; their failures roll back the transaction.

## Disposable runtime

Use a separate loopback Moqui runtime named `tax-pur008-runtime`, its own H2 copy and `-Dpos.qa.disposable=true`. Never install these helpers or fixtures in production or a shared tenant. Keep existing browser data and pending bills intact. Overlay the candidate Purchase component, copy `fixture.xml` to `runtime/component/zenith-erp-purchase/Pur008Fixture.xml`, and `qa-screen.xml` to `runtime/component/zenith-erp-pos/screen/zenith/pos/Pos/PurchaseReturnQa.xml`. Disable schedulers, mail and external delivery. The helper additionally requires the named runtime and the disposable QA identity. The public demo credential must be supplied through `PUR008_PASSWORD`; no credential is committed.

Set `PUR008_BASE` (default `http://127.0.0.1:18170`), `PUR008_OUT` and the installed Playwright module path. On a fresh isolated database, run `node docs/qa/tax-pur008/setup.cjs`, `verify.cjs`, `verify-followup.cjs`, then `verify-ui-and-gate.cjs` sequentially. Setup refuses an existing fixture organization. The 10/2/100/18 arithmetic comes from the report; the pre-approved mechanical SAC/state fixture is reused from purchase-vendor-bills. No real GSTIN or supplier data is used.

Checks read stored Invoice/InvoiceItem/Asset/AssetDetail/AssetIssuance values without entity cache, independently sum movements in the runner, and exercise native forms on both `/apps` and `/qapps`. Coverage includes 10→8 and full 10→0 return, recorded tax after current registrations are inactive, concurrent/repeated posting, excess quantity, empty note, insufficient stock, foreign organization, payment promise limits, unchanged issued controls, missing-GL preflight, original-reference immutability and product tracking changes. Screenshots contain synthetic records only.

The isolated review database is intentionally retained for the user's localhost review; no production or browser data is cleared. After review, stop and discard only this named isolated runtime and its QA database copies. Cleanup has **not** been claimed complete while the requested preview is live.
