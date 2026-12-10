# INV-INT-001 / INV-DAS-009

## Findings and change

The completed POS stock path passes the report's quantities on master `b02b94db`.
No further billing write-path change is needed for that reproduction.

The dashboard date defect reproduces: an empty January 2027 range still shows
1,260 in, 29 out and 21 historical detail records in the isolated local database.
Its chart uses the selected dates, its cards use a fixed seven-day window, and its
recent/detail queries have no date conditions.

The dashboard and drill-down now use shared calendar boundaries in the user's
time zone. Movement cards compare the selected period with the immediately
preceding period of equal calendar length. Recent rows and detail counts use the
same selected interval. All-time movement views have no artificial trend comparison.
Labels identify stock valuation as a current balance snapshot; changing a movement
date filter does not recalculate that balance or imply zero existing stock.

## Local verification, 2026-12-09

- A two-unit completed POS bill changes physical/free stock from 101/81 to 99/79.
- Repeating completion does not deduct again.
- A synced two-unit offline bill changes 99/79 to 97/77; replay preserves 97/77.
- An empty January 2027 range now shows 0 in, 0 out, no recent rows and 0 detail
  records on both `/apps` and the native `/qapps/*.qvt` fragment route.
- Reversed ranges normalize consistently; invalid dates render a validation message.
- Current stock valuation is identical between the empty and all-time date views.
- Browser review confirmed the date context survives View All and returns zero rows.

The report's original unexplained valuation difference did not reproduce in the
isolated current build; no valuation or inventory ledger logic was changed.

## Repeatable checks

Run `docs/qa/check-inventory-movement-range.groovy` with Moqui's Groovy classpath
and the repository path as its argument. It executes the actual service script and
checks inclusivity, reversal, missing endpoints, default/all-time modes, invalid
dates, an IST legacy zone and 23/25-hour DST days without database writes.

`docs/infra/ci/inventory-dashboard-regression.mjs` adds native HTTP assertions for
the empty period and filtered detail counts using its documented local fixture.
Its full PostgreSQL fixture suite was not run on this Windows host; targeted real
service/native HTTP checks used an isolated H2 runtime. Node syntax checks and the
four static source guards pass. Disposable preview data is retained locally for
user review only; no live tenant, pending browser bill or issued customer bill was changed.
