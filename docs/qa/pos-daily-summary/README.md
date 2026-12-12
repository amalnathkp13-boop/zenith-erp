# Compact POS Daily Summary

The reference is `IdeaERP_POS_Daily_Summary_Compact.html`. Only its main report, transaction register, item register and dialogs are implemented. Application navigation remains in the existing shell.

## Disposable preview

The sample business date is **10 December 2026**. All sample records are explicitly synthetic. The preview uses a fresh, loopback-only Moqui/H2 runtime, independently of Docker. Its runtime, database and logs are ignored under `tmp/daily-native`.

1. Prepare the standard disposable POS fixture with `docs/qa/pos-runtime/{fixture.xml,fixture-types.xml,qa-screen.xml}` and its guarded initializer. Never install the helper into production.
2. Load `earlier-credit-fixture.xml`, `cross-drawer-fixture.xml`, `cashier-scope-fixture.xml` and `cash-carry-fixture.xml` into that fresh fixture. They supply clearly synthetic historical bills/drawers dated 1–9 December 2026; no issued live bill is modified or renumbered. Use the current `docs/qa/pos-runtime/qa-screen.xml`, which exposes the guarded read-only canonical report comparisons.
3. Set `DAILY_QA_DISPOSABLE=true` and, if needed, `DAILY_QA_BASE=http://127.0.0.1:18185`.
4. Run `python docs/qa/pos-daily-summary/seed-preview.py` once. It requires an empty current-day register and emits its business date. Set `DAILY_QA_DATE` to that date for verification (the retained original preview uses `2026-12-10`). Products, sales, refunds, settlements, cancellations, cash movements and session closure go through the actual POS workflows.
5. Run `python docs/qa/pos-daily-summary/verify-runtime.py`. It reads the saved data and checks both `/apps` and `/qapps`.
6. With Playwright available, run `node docs/qa/pos-daily-summary/verify-initialization.cjs`. Set `DAILY_QA_CHROME` if using an installed Chrome executable. This checks external-script startup when inline image handlers are removed, saved-bill drill-downs, and Quasar navigation without a document reload. `DAILY_QA_DATE` defaults to the sample date above.
7. Run `python docs/qa/pos-daily-summary/verify-refund-workflow.py`. It creates an idempotent refund/closed-drawer and approved zero-total case in the separate disposable `POS_QA_B` organization, without changing the primary sample totals. It checks retained cash variance, net quantities, zero-tender allocation and positive cross-organization isolation. Its output gives the current case date; the browser regression can also run against it with `DAILY_QA_USER=pos.b.qa` and that `DAILY_QA_DATE`.

The sample login is organization `POS_QA_A`, username `pos.qa`, with the public framework demo password `moqui`. Sample data is retained only in the disposable localhost database for the requested preview.

## Financial cases

- Fifteen sales, one completed refund, one cancelled cart, split tenders, upfront credit, over-tendered cash/change, a taxable sale and whole-rupee rounding.
- A later cash collection against the historical credit bill belongs to the receiving drawer and collection day. It does not rewrite the earlier day's unpaid total or inflate item sales.
- Actual counted cash and variance stay pending for an open or unverified drawer. A closed sample drawer has a recorded shortage of ₹5.
- Item bill totals and collected amounts are allocated from saved line values. The final line absorbs cent rounding, preserving each bill's exact payable and collected totals.
- Foreign organizations and unauthorized terminals are denied. An invalid business date returns a validation response without broadening the query.
- Restricted cashiers cannot acquire an invented legacy receipt when another operator/drawer collected the real tender later. Empty-day and multi-day drawer snapshots exclude future activity.

Queries are bounded to the selected day and authorized referenced IDs. Only drawers active in that day require cumulative history since their opening. Hash sets/maps handle ID de-duplication. Drawer reconciliation calls the existing POS cash-summary service, with an optional exclusive snapshot cutoff and saved closing figures; it does not invent a competing cash balance. The existing payment report and Daily Summary use one tender calculator. Financial tender totals include saved refunds; net item quantities subtract returned quantities.

The live session-close ledger remains unchanged. Daily Summary separately shows its saved expected cash, completed cash refunds not represented in that ledger, and adjusted expected cash/variance. An explicit Float Out reference equal to the return ID (or RET-ID) offsets that refund once. Equal amounts or free-text reasons are never guessed to be links; unlinked manual cash-outs need review. Cumulative refunds follow the drawer across business days; opening cash is adjusted for prior refunds. Saved closing balances and variance are never rewritten by this report.

A legacy bill with a recorded paid amount but no saved payment rows is marked **Tender not recorded**. That amount is shown separately and excluded from verified collections; it is never invented as an Other payment. Its recorded paid balance still prevents an invented credit balance. Dates and times use the existing POS/KOT India business-day policy (`Asia/Kolkata`), independently of the operator's display timezone. No live tenant timezone or issued data was changed.

## Review regressions

`verify-cash-compatibility.groovy` runs actual services only in the guarded disposable POS fixture. The shared `pos-runtime/verify-review-safety.cjs` runner invokes it after the existing staging suites. It checks cash returns and explicit cash-outs, persisted closing cash/variance, legacy ownership, null payment dates, multi-day change, missing tender, one native return event and an operator with a Europe/Berlin display timezone at India midnight. It creates its own terminal and restores user preferences.

For a local fresh H2 runtime, set `-Ddaily.qa.master=<file>` to an unmodified `origin/master` copy of `PosServices.xml`. The regression then executes the full original `get#PosSessionCashSummary` XML action and compares every default checkout summary and financial output against the candidate. This is optional test instrumentation, never a production fallback or copied application calculator. The local before/after goldens passed; PostgreSQL and browser results must be taken from the updated-head CI run.

Exports use the authenticated report data: the full report exports the whole selected business day; transaction and item exports follow their own filters and include all matching pages. CSV text cells guard against spreadsheet formula interpretation. Printing uses the native browser print dialog, hides application navigation in the printed output, includes every report row, and restores the on-screen filters and pagination.
