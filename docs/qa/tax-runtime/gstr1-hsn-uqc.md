# TAX-G1-014 — HSN/SAC summary and invoice UQC

The report's period-selector and CDNUR blockers have separate fixes. This change addresses the remaining loss of units and recipient categories in Table 12.

New outward invoice lines capture `hsnSacCode` and `uqcCode` at creation. Product defaults are read only then, with an owning-organization check. Invoice workspace custom lines can supply an explicit UQC; `NA` is available for service products. Native credit/debit notes copy an unambiguous original line's snapshots, including after a product change. An explicit original line sequence or explicit note metadata resolves a multi-line source. Ambiguous sources are not inferred from the current product.

Generation reads issued line snapshots. It groups by recipient, HSN/SAC, UQC and normalized rate; signed credit/debit adjustments remain in their respective group. Service SAC rows use `NA` and report zero quantity, including products whose physical billing units are NOS or PCS. Explicit NonGst supplies stay in Table 8 and are excluded from Table 12; zero tax alone never infers NonGst. Invoice issue warns about incomplete or unsupported source metadata and continues. Generation records exact review gaps; incomplete exports remain blocked until source-verified reviews are saved. Pre-deployment issued lines are never edited or inferred from today's product master. Generation keeps the other draft sections available, lists up to 50 exact invoice lines needing review, and blocks export while any gap remains. An authorized tax writer may append an audited HSN/UQC review with a source reason; regeneration uses that separate review record only when the immutable source line is incomplete. It never overrides valid snapshots. Historical values must be verified against original source documents by the tenant's accountant.

JSON uses `hsn.hsn_b2b` and `hsn.hsn_b2c` from May 2025; earlier periods retain the combined `hsn.data` table without mixing units or rates. Already saved JSON is exported unchanged. The native summary displays recipient, unit, quantity, taxable value and all four tax components.

References:

- [GSTN Table 12 advisory, April 2025](https://tutorial.gst.gov.in/downloads/news/updated_advisory_hsn_table12_25042025.pdf): May 2025 recipient split.
- [GSTN GSTR-1 manual](https://tutorial.gst.gov.in/userguide/returns/Creation_of_Outward_Supplies_Return_in_GSTR-1.htm): unique HSN/UQC/rate groups.
- [SAP GSTN service-unit rejection guidance](https://userapps.support.sap.com/sap/support/knowledge/en/3852184): service UQC `NA` and zero reported quantity.

## Reproduce and verify

Use only the disposable Tax QA runtime described in this directory. Install the existing fixture and helper, and additionally copy `verify-gstr1-hsn.groovy` to the disposable tax component as `TaxG1Hsn.groovy`. The optional `verifyGstr1Hsn` helper transition must never be installed in a live runtime. It is not part of the automatic acceptance profile until that profile also installs this extra script.

Run the three helper transitions as `tax.qa`, supplying the authenticated session token:

1. `verifyGstr1Hsn` â€” 33 assertions: mixed units/rates/recipients; signed notes; tax/cess reconciliation; service quantities; leading zeros; April/May boundary; product snapshot capture and later master edits; native note inheritance; immutable source lines/export snapshots; five invalid-metadata rejections and preservation of the prior draft.
2. `verifyGstr1Classification` â€” existing 22 assertions, unchanged.
3. `verifyGstr1SezNilNotes` â€” existing 36 assertions. Its custom synthetic lines now include explicit SAC/UQC input; no assertions were removed.

Each HSN positive fixture is rolled back. Each invalid case has its own transaction because service validation correctly marks the transaction rollback-only. The temporary empty draft used to prove rollback preservation is deleted by its exact generated ID and organization. Existing fixture HSN/rate combinations are mechanical controls, not commodity tax-rate advice or portal-upload certification.

UI checks on both `/apps` and `/qapps`: saved summary shows distinct B2B/B2C rows with UQC; invoice item UQC saves, normalizes lowercase input and reloads; desktop table columns and narrow-screen item dialog remain readable. Download JSON and compare its summary with the saved source snapshots. Product creation/edit offers the service `NA` option.

No tax arithmetic, stock deduction, invoice numbering or issued-document editing workflow is changed. This is a draft return generator; full GSTN upload/schema certification and turnover-dependent HSN digit requirements still require the filing workflow's validation.

## Review follow-up: billing must remain fail-soft

GST metadata enrichment warns when details are incomplete; it never rejects checkout, invoice issue, bill revision or backlog invoice mirroring. Organization ownership checks remain strict. Valid new POS lines capture HSN/UQC atomically at completion. Mirroring and bill revision copy the completed sale's metadata, including missing units, so a later product edit cannot invent a historical unit. Additional fees remain billable without assigning an invented SAC. Their incomplete invoice lines appear as filing review gaps.

`verify-hsn-issue.groovy` contains 18 assertions for service normalization, NonGst, warning-only issue, unchanged issued snapshots, non-GST organizations and warnings beyond the first 500 lines.

`verify-hsn-billing.groovy` invokes native checkout, invoice mirroring/replay, stock posting and order conversion. Run its normal case, then `hsnBillingReject=true` (missing-unit compatibility), `hsnBillingFee=true` (fee checkout and actual bill revision), `hsnBillingMasterEdit=true` (saved snapshots survive a product edit), `hsnBillingMissingHsn=true` (missing-HSN compatibility), and `hsnBillingLegacy=true` (backlog sale has no saved unit and must not inherit today's unit). Names of existing helper flags are retained for compatibility; the missing-unit/fee cases now assert successful billing instead of rejection. All normal fixture mutations roll back.

For the actual force-new mirror wrapper and commit timing, use a separate disposable database clone with `conf/HsnNativeCommitQaConf.xml` and `-Dtax.qa.native.commit=true`. Stop that owned JVM and remove only its exact synthetic cloned database after results are saved. Never enable native commit mode on a user or production runtime.

## Historical metadata reconciliation

The implemented path is an audited, source-verified review rather than a production cutover date or a rewrite of issued lines. Generation retains the period's draft and its other sections when historical metadata is missing. It records the gap count and displays up to50 invoice/line references at a time. Download and export remain blocked until those gaps are reconciled.

An authorized tax writer verifies original invoices/notes, supplies HSN/SAC, UQC and a source/reason, and saves separate `Gstr1HsnReview` records. The record captures actor and timestamp; issued lines, values and numbering remain unchanged. Single-line and bulk review use the same authorized writer. The bulk form accepts up to 500 tab-separated spreadsheet rows (invoice ID, line sequence, HSN/SAC, UQC, source/reason). It validates the whole batch before any writes, rejects foreign/duplicate/invalid lines atomically, and supports every line type the generator can flag, including fees/shipping. No review overrides a valid saved snapshot. No historical value is inferred from the current product master.

Generate the period again after a batch and reconcile the remaining gaps before export. The 50-line on-screen preview is not an import limit. `verify-hsn-review-batch.groovy` tests the full 500-line bound, source immutability, audit details, other line types, five invalid atomic batches and spreadsheet parsing. Install it only in the disposable Tax QA helper as `TaxHsnReviewBatch.groovy` with guarded transition `verifyHsnReviewBatch`.

This supplies a bounded bulk path for historical metadata reconciliation. The accountant must still establish the actual historical classifications and units from source documents. A green check does not supply those values or certify the return for filing. Repository-owner re-review remains separate.

The December24 results below are historical baseline evidence, not verification of this review revision: 42 HSN/review, 18 issue, 8 native billing, 22 classification and 36 SEZ/note assertions passed before the latest review. Fresh review verification results, current-head acceptance and runtime limits are recorded in the PR description. No result certifies production classifications or a GSTN upload.
