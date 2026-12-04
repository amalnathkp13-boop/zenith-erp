# Sales Dashboard percentage regression

## Confirmed defect

`SalesDashboard.xml` calculated the main sales, invoice and quote values using the
selected dates, but always calculated the percentage chips using the most recent
30 days against the preceding 30 days. Selecting Today or a historical range did
not change those chips. The label also always said `vs last 30 days`, although the
baseline was the preceding 30-day interval. The percentage formula itself was
correct; a large increase alone does not prove an arithmetic error.

The customer card has a separate mismatch: its value is the total customer count,
while its former percentage compared new customer creation counts in two 30-day
windows. It now says `All time total` rather than implying growth of that count.

## Corrected behavior

- Sales, generated invoices and active quotes use their displayed selected-period
  value and the immediately preceding interval with the same number of calendar
  days. Today compares against yesterday; seven selected days compare against the
  immediately preceding seven days. Labels identify the actual interval.
- Prior-period invoice queries reuse the same organization, shop, currency,
  invoice-type and status filtering as the displayed value. Quote comparison
  preserves the organization and mixed-vendor exclusions of the displayed count.
- All time has no preceding finite period, so it says `No comparison for all time`.
- A zero prior value remains `no prior data`; no fabricated 100% or infinite growth
  is shown. A positive prior value and zero current value give -100.0%. Legitimate
  very large percentages remain unchanged, rounded to one decimal place.
- Calendar-day boundaries use the user's time zone, including daylight-saving
  changes. KPI values, the six-month chart and the shared application shell keep
  their existing queries/layout.

## Executable regression

From the repository root, using an existing Moqui distribution's libraries:

```sh
java -cp '<moqui>/WEB-INF/lib/*' groovy.ui.GroovyMain \
  docs/qa/sales-dashboard-percent/check-percentages.groovy
```

An optional first argument supplies the absolute path to `SalesDashboard.xml`.
The harness executes the actual invoice-summary and comparison scripts with
synthetic query results; it starts no server, initializes no Moqui factory and
makes no database or network calls. It is a focused executable check, not a claim
to validate Moqui SQL aggregation or browser rendering.

Before the fix, the first assertion failed:

```text
Today must compare selected sales 150 with yesterday 100, got 102400.0%
```

After the fix:

```text
PASS Sales Dashboard: selected/current and prior calendar periods, historical/week/month/year/30-day ranges, DST/leap/midnight boundaries, zero baselines, decline, large legitimate percentages, rounding, org/shop/currency/status/type filters and all-time customer semantics
```

The synthetic case deliberately includes older sales inside the old 30-day
window, so merely changing the chip label cannot make the test pass. Boundary
fixtures at the inclusive start, exclusive end and just before the prior period
detect incorrect period placement. Existing runtime regression binding in
`docs/qa/sales-runtime/check-dashboard-and-register.groovy` now includes the
`activeQuotes` count already supplied by the real screen.

## Remaining runtime verification

On a disposable tenant, render both `/apps/zenith/sales/SalesDashboard` and
`/qapps/zenith/sales/SalesDashboard` after selecting Today, a historical custom
range and All time. Independently aggregate selected/prior sales invoices and
quotes from the database, check the chip value/label and confirm no changes to
invoice rows. Check the shared navigation and the six-month charts still render.
Do not run this against a live tenant or include customer data in evidence.

Local results: the focused Groovy harness passed, all four repository lint guards
passed, XML parsed and `git diff --check` passed. Browser/DB results are pending
independent disposable-runtime verification.
