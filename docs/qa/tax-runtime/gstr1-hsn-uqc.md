# TAX-G1-014 — HSN/SAC summary and invoice UQC

The report's period-selector and CDNUR blockers have separate fixes. This change addresses the remaining loss of units and recipient categories in Table 12.

New outward invoice lines capture `hsnSacCode` and `uqcCode` at creation. Product defaults are read only then, with an owning-organization check. Invoice workspace custom lines can supply an explicit UQC; `NA` is available for service products. Native credit/debit notes copy an unambiguous original line's snapshots, including after a product change. An explicit original line sequence or explicit note metadata resolves a multi-line source. Ambiguous sources are not inferred from the current product.

Generation reads issued line snapshots. It groups by recipient, HSN/SAC, UQC and normalized rate; signed credit/debit adjustments remain in their respective group. Service SAC rows use `NA` and report zero quantity. Incomplete or unsupported source metadata produces an invoice/line-specific error and rolls back regeneration, retaining the previous draft. This does not backfill or unlock historical issued documents. Historical gaps require source reconciliation through the organization's approved accounting process.

JSON uses `hsn.hsn_b2b` and `hsn.hsn_b2c` from May 2025; earlier periods retain the combined `hsn.data` table without mixing units or rates. Already saved JSON is exported unchanged. The native summary displays recipient, unit, quantity, taxable value and all four tax components.

References:

- [GSTN Table 12 advisory, April 2025](https://tutorial.gst.gov.in/downloads/news/updated_advisory_hsn_table12_25042025.pdf): May 2025 recipient split.
- [GSTN GSTR-1 manual](https://tutorial.gst.gov.in/userguide/returns/Creation_of_Outward_Supplies_Return_in_GSTR-1.htm): unique HSN/UQC/rate groups.
- [SAP GSTN service-unit rejection guidance](https://userapps.support.sap.com/sap/support/knowledge/en/3852184): service UQC `NA` and zero reported quantity.

## Reproduce and verify

Use only the disposable Tax QA runtime described in this directory. Install the existing fixture and helper, and additionally copy `verify-gstr1-hsn.groovy` to the disposable tax component as `TaxG1Hsn.groovy`. The optional `verifyGstr1Hsn` helper transition must never be installed in a live runtime. It is not part of the automatic acceptance profile until that profile also installs this extra script.

Run the three helper transitions as `tax.qa`, supplying the authenticated session token:

1. `verifyGstr1Hsn` — 30 assertions: mixed units/rates/recipients; signed notes; tax/cess reconciliation; service quantities; leading zeros; April/May boundary; product snapshot capture and later master edits; native note inheritance; immutable source lines/export snapshots; five invalid-metadata rejections and preservation of the prior draft.
2. `verifyGstr1Classification` — existing 22 assertions, unchanged.
3. `verifyGstr1SezNilNotes` — existing 36 assertions. Its custom synthetic lines now include explicit SAC/UQC input; no assertions were removed.

Each HSN positive fixture is rolled back. Each invalid case has its own transaction because service validation correctly marks the transaction rollback-only. The temporary empty draft used to prove rollback preservation is deleted by its exact generated ID and organization. Existing fixture HSN/rate combinations are mechanical controls, not commodity tax-rate advice or portal-upload certification.

UI checks on both `/apps` and `/qapps`: saved summary shows distinct B2B/B2C rows with UQC; invoice item UQC saves, normalizes lowercase input and reloads; desktop table columns and narrow-screen item dialog remain readable. Download JSON and compare its summary with the saved source snapshots. Product creation/edit offers the service `NA` option.

No tax arithmetic, stock deduction, invoice numbering or issued-document editing workflow is changed. This is a draft return generator; full GSTN upload/schema certification and turnover-dependent HSN digit requirements still require the filing workflow's validation.
