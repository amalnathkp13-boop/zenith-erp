# TAX-G1-014 â€” HSN/SAC summary and invoice UQC

The report's period-selector and CDNUR blockers have separate fixes. This change addresses the remaining loss of units and recipient categories in Table 12.

New outward invoice lines capture `hsnSacCode` and `uqcCode` at creation. Product defaults are read only then, with an owning-organization check. Invoice workspace custom lines can supply an explicit UQC; `NA` is available for service products. Native credit/debit notes copy an unambiguous original line's snapshots, including after a product change. An explicit original line sequence or explicit note metadata resolves a multi-line source. Ambiguous sources are not inferred from the current product.

Generation reads issued line snapshots. It groups by recipient, HSN/SAC, UQC and normalized rate; signed credit/debit adjustments remain in their respective group. Service SAC rows use `NA` and report zero quantity, including products whose physical billing units are NOS or PCS. Explicit NonGst supplies stay in Table 8 and are excluded from Table 12; zero tax alone never infers NonGst. New invoice issue rejects incomplete or unsupported source metadata with an invoice/line-specific correction message. Pre-deployment issued lines are never edited or inferred from today's product master. Generation keeps the other draft sections available, lists up to 50 exact invoice lines needing review, and blocks export while any gap remains. An authorized tax writer may append an audited HSN/UQC review with a source reason; regeneration uses that separate review record only when the immutable source line is incomplete. It never overrides valid snapshots. Historical values must be verified against original source documents by the tenant's accountant.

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

## Review follow-up: issue-time metadata checks

GST-configured organizations validate outward product/service line HSN/UQC when a draft becomes issued. Invalid drafts return an invoice/line-specific correction message; later payment/status changes on issued invoices are not revalidated or edited. The shared pure `resolve#HsnSummaryMetadata` service supplies the same format/reporting-unit rules to issue and generation paths. It does not certify a commodity's legal classification or read today's product while filing.

POS completion validates its draft and captures the reporting UQC in the checkout transaction. This adds one nullable `PosTransactionItem.uqcCode` field, separate from its existing physical `uomId`. The existing saved `productTaxCode` supplies its HSN. Invoice mirroring copies these completed-sale snapshots, so a later master edit cannot change the saved sale's reporting unit. Invalid drafts roll back checkout and stock posting and may be retried after correcting product metadata. A GST-configured additional fee without a saved SAC must instead be represented by a classified service product; no fee SAC is invented. Amounts, tax calculations, numbering and stock calculations are reused unchanged.

Install `verify-hsn-issue.groovy` as `TaxHsnIssue.groovy` in the disposable Tax component with a guarded `verifyHsnIssue` transition: 18 assertions cover service normalization, NonGst, invalid new-issue metadata, valid issues, unchanged issued snapshots organizations without GST configuration and validation beyond the first 500 lines. Both issue hooks use stable 500-row pages rather than introducing a document line limit.

Install `verify-hsn-billing.groovy` as `TaxHsnBilling.groovy` with a guarded `verifyHsnBilling` transition. Its normal eight assertions invoke native POS checkout and native order conversion. Its default mirror check executes the original service XML action inside the fixture rollback, explicitly excluding async commit timing. Run again with form `hsnBillingReject=true` for checkout rejection and with `hsnBillingMasterEdit=true` to change the product after completion and verify captured metadata survives mirroring. Use `hsnBillingFee=true` to verify unclassified-fee rejection. All default fixtures roll back.

For the real force-new mirror wrapper and async scheduling, use a **separate disposable database clone**, independent transaction journals and `conf/HsnNativeCommitQaConf.xml`, with `-Dtax.qa.native.commit=true`. This mode commits synthetic POS fixtures so the real mirror can see them, then invokes the unchanged wrapper and verifies replay, stock and order conversion. Stop that isolated JVM and destroy its cloned H2 database after saving results. Never enable this mode on an existing user runtime or production connection.

## Historical metadata reconciliation

The implemented path is an audited, source-verified review rather than a production cutover date or a rewrite of issued lines. Generation retains the period's draft and its other sections when historical metadata is missing. It records the gap count and displays up to50 invoice/line references at a time. Download and export remain blocked until those gaps are reconciled.

An authorized tax writer verifies the original invoice or note, enters its HSN/SAC and UQC with a source/reason, and saves a separate Gstr1HsnReview record. The record captures actor and timestamp. Generate the period again after saving reviews. Generation uses the latest organization-scoped review only when the immutable source line lacks valid metadata. Process the next displayed gaps until the count is zero, then reconcile the resulting return before export. Neither today's product master nor an invented historical unit is substituted automatically. Issued invoices, amounts and numbers are unchanged.

This resolves the code's historical-metadata failure path. The accountant must still establish the actual historical classifications and units from source documents. A green check does not supply those values or certify the return for filing. Repository-owner re-review remains separate.

After the December24 upstream synchronization and wording correction, all five suites were executed again in the separate disposable localhost18175 runtime. They passed42 HSN/review assertions,18 issue-validation assertions,8 native POS/order billing assertions,22 classification assertions and36 SEZ/note assertions. The native billing verifier uses rollback-only synthetic fixtures and explicitly invokes mirroring; asynchronous scheduling is not claimed. Four local guards,13 changed XML parses and the changed JavaScript syntax check passed. Fresh current-head GitHub acceptance remains required. These results do not certify production classifications or a GSTN upload.
