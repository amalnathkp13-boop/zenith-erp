# INV-EXP-002 / INV-TRS-012

## Expiry scope

Current master `b02b94db` already excludes expired lots from the upcoming 90-day
summary. The UI now labels its row counts as lots instead of items and explicitly
explains that summary totals follow search/category/supplier, while expiry-period
filters apply to the table. Expired and upcoming quantities/values stay separate.

One product with five disposable lots was reconciled on localhost:

| Lot expiry | Units | Summary scope |
| --- | ---: | --- |
| Yesterday | 100 | Expired |
| Today + 7 | 5 | Upcoming risk |
| Today + 8 | 12 | Upcoming risk |
| Today + 30 | 2 | Upcoming risk |
| Today + 100 | 3 | Outside upcoming risk |

The result is 122 units overall, 3 upcoming lots / 19 units and 1 expired lot /
100 units. With the fixture's synthetic unit value 100, the two summary values are
1,900 and 10,000. The real service, native `/apps` page and `/qapps/*.qvt` fragment
agree across All, Expired and Within 30 Days table filters. Browser review also
confirmed the visible lot labels and scope explanation.

The report's embedded screenshot is missing; its original monetary totals were
not independently verified against a live tenant.

## Interstate configuration blocker

INV-TRS-012 is a missing-prerequisite test, not a demonstrated shipping defect.
Draft transfer details now identify the missing sender/receiver State Code and
GSTIN fields and link to location settings. This is a read-only notice; it does
not prevent ordinary transfers or change tax, invoice, stock or dispatch rules.
Completed transfers do not show the draft setup notice.

**The configured interstate invoice test remains blocked until approved QA State
Code/GSTIN pairs are supplied.** They have been requested from the user. No legal
identifiers were fabricated and no live facility configuration was changed.
The notice does not substitute for testing invoice linkage, tax totals and retries
with that approved configuration; do not mark this test passed based on the notice.

## Checks

`docs/qa/check-transfer-invoice-setup.groovy` executes the actual presentation
script without database writes, using non-legal field-presence markers. It checks
missing/complete setup and the completed-transfer state.

`docs/infra/ci/expiry-risk-regression.mjs` adds the five-lot scope assertions on both
surfaces and retains its captured-ID cleanup. Node syntax and targeted local checks
pass; the full PostgreSQL/Docker suite was not run on this Windows host. Local
preview fixtures are retained for user review only, outside any live tenant.
