# TAX-PUR-005: vendor bill state resolution and supplier references

Reproduced on master `9b9d218f` in a separate localhost runtime, using the existing
`purchase-vendor-bills/fixture.xml` synthetic parties and approved tax metadata.
No production/customer data, issued customer document or browser storage was used.

## Confirmed baseline

Two identical supplier-reference submissions produced invoice IDs 100969 and
100970. The first bill stayed at zero: adding a taxable line failed when its
buyer's separate TaxRegistration state hint was absent, although the buyer's
IndiaGstConfig already held the configured state. The supplier still had a valid
state. This is a reproducible resolver gap, distinct from genuinely missing setup.

## Correction

- Reuse authorized invoice states, Indian party registrations and unambiguous
  numeric postal states. If the buyer registration has no state, use its own
  configured IndiaGstConfig state/GSTIN. GSTIN-derived states are validated;
  no jurisdiction or tax rate is invented. Missing states still reject the line.
- Guard supplier references on both native create paths and draft reference edits.
  Compare trimmed, case-insensitive references within buying organization,
  supplier and financial year. Preserve leading zeros and entered display text.
  The supplier invoice date is used when present, otherwise the bill date.
- Use the existing country financial-year service, supplying calendar dates in
  India's timezone for Indian organizations so midnight does not cross into the
  preceding UTC fiscal year. Other organizations retain the current user's zone.
- Serialize guarded create/edit transactions with the buying-party row lock.
  This prevents concurrent native submissions from creating the same reference.
- Preserve unchanged legacy duplicate references on unrelated draft edits. No
  historical duplicate is deleted, renumbered or automatically combined. An
  undated conflicting legacy reference requires review before reuse.

No UI redesign, schema/index migration, GST rate change, payment operation or
stock-posting change is included. Cancelled/issued bills retain their reference;
new reference creation cannot silently reuse it within that financial year.

## Verification

The final runs passed **51 checks**: 41 in `verify.cjs`, 10 in
`verify-followup.cjs`. See the two JSON evidence files.

- Duplicate, case/space variants, numeric leading zeros, next fiscal year,
  concurrent creates and concurrent renames; own-reference and existing legacy
  draft saves; foreign supplier/product/organization denial.
- Existing issued control unchanged; issued reference remains reserved; overlong
  reference rejected; same reference remains independent in another organization.
- Config-only buyer state: base 100 + CGST 9 + SGST 9 = 118. Interstate: base 100
  + IGST 18 = 118. Missing state rejects with zero lines/value; existing registration
  behavior remains valid. Explicit zero-rate and composition bills retain 100.
- Actual create/add/retry transitions through Log Vendor Bill and Purchase
  Invoices on both `/apps` and `/qapps`; saved bill details render, zero browser
  JavaScript errors. Existing bill receipt persists without changing its total.
- The synthetic account lacks INVOICE_APPROVE; approval is correctly denied and
  leaves the received bill unchanged. No approval permission was weakened.
- Bill entry/validation leaves the inspected physical-stock and payment controls
  unchanged. This is not a new receipt/return/POS-stock implementation.

These results do not certify GSTN upload, GSTR-2B portal matching, real supplier
setup or production deployment. A tenant with no valid supplier/buyer state must
complete its real setup. TAX-PUR-008 and TAX-G1-014 are separate work.

## Running locally

Use a separate native Moqui runtime named `tax-pur005-runtime`, started with
`-Dpos.qa.disposable=true`. Install `qa-screen.xml` only in that runtime as
`zenith-erp-pos/screen/zenith/pos/Pos/PurchaseBillQa.xml`. Copy the existing
`purchase-vendor-bills/fixture.xml` into the disposable Purchase component as
`VendorBillQaFixture.xml`, and this directory's `legacy-fixture.xml` as
`Pur005LegacyFixture.xml`. Initialize once using the existing synthetic POS QA
account. The helper checks the runtime name, JVM flag, exact synthetic users and
active organizations on every transition; it is not installed in production.

Supply the disposable credential through the environment, never commit it:

```text
PUR005_BASE=http://127.0.0.1:18169
PUR005_PASSWORD=<disposable credential>
PUR005_OUT=<local evidence directory>
node docs/qa/tax-pur005/verify.cjs
node docs/qa/tax-pur005/verify-followup.cjs
```

The follow-up suite expects the same synthetic account's approval permission to
remain absent. The legacy-reference regression uses the captured baseline bills
or their supplied synthetic legacy fixture on a fresh disposable runtime.

The independent runtime and synthetic bill records are retained for the user's
requested localhost review. Discard that entire isolated copy after review; never
purge production or a browser's pending POS bills. No production data needs repair
to run these checks. Keep the PR **draft until the user explicitly says open**.
