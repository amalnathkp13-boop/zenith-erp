# Disposable POS regression verification

This suite runs only against a loopback, disposable runtime. Never install the QA
screen or fixtures on production. Live MARUTHI inspection is read-only and does
not establish that an un-deployed candidate is running there.

The two `POS_QA_*` organizations, products, prices and three users are synthetic
test fixtures. They have no legal registration numbers, real contact details,
provider credentials or production data. The bootstrap password is the public
Moqui demo password, copied from the disposable runtime's demo user. The screen
requires `-Dpos.qa.disposable=true`; its initializer requires platform ADMIN and
refuses to reinitialize an existing fixture. Only the three synthetic users can
invoke its fixed service/parameter allowlist. Do not expose this runtime publicly.

`staging-acceptance` selects this profile for POS PRs. It overlays the candidate
components on the checksum-pinned clean staging image, runs the existing four
billing goldens unchanged, then this suite. A dispatch can select `pos` with an
exact candidate SHA after the POS workflow is merged. Before merge, follow the
Production-Bug PR SOP: dispatch **master's** workflow with the exact candidate SHA
and `contacts_profile=none` (master does not yet offer `pos`). This independently
uses master's fixtures/asserts; the automatic PR run supplies the additional POS
suite. Record both run links. The fixture/helper paths exist only in the disposable runtime.

Native testing uses an in-memory H2 database with a loopback, SELECT-only probe.
CI uses the staging compose tmpfs PostgreSQL database. Evidence consists of
`report.json`, synthetic screenshots/PDFs, and a separate teardown proof after
the staging stack and its volumes are removed. No test report is a production
deployment claim. Never reuse a database containing customer records.

## Regressions covered

- Billing entry loads the existing POS and KOT checkout styles from the shared,
  versioned head bundle. `check-billing-first-paint.cjs` uses the real styles and
  screen link placement with delayed responses, both layouts and desktop/mobile
  viewports. It requires visible checkout frames, so a permanently hidden page
  cannot pass. `BILLING_QA_BASELINE_REF=<commit>` checks the old placement without
  modifying the checkout; the pre-fix revision reproduces the old-layout flash.
  `check-billing-entry.groovy` verifies GET-only POS hand-off, fragment redirects,
  servlet context paths and parameter encoding, excluding writes, API paths and
  the native checkout's HTML fragment refreshes for cart, token and sales modes.
  `verify-billing-loading.cjs` repeats live native/Quasar POS and KOT entry,
  including the old Kitchen URL and an already-open SPA's programmatic POS link.
  It delays production assets, requires initialized checkout with no old-layout
  frames or JavaScript errors, and independently compares stored cart amounts,
  lines and tenders before/after navigation. KOT retains its SPA navigation;
  POS legacy entry uses the existing native billing destination before rendering.
  The generic SPA entrance animation is disabled only on the KOT checkout ancestor,
  so its transform cannot move the fixed billing viewport inside the old page.

- `check-cart-item-codes.cjs` runs the production cart engine and checkout stylesheet against controlled loopback responses. Product codes must remain visible in initial server markup, live refreshes, pending and confirmed product additions, quantity and per-line mode edits, offline updates and reloads. It covers Normal/Advanced layouts, Retail/Wholesale/Custom pricing and desktop/tablet/mobile widths. The initial and live cart use the same semantic code-line class; checkout styles do not hide metadata by child position. This shared rule is independent of subscription plan. The original stylesheet reproduces the missing-code failure; the corrected stylesheet passes all 180 browser assertions. No ERP records are written by this check.

- `verify-product-lock-order.groovy` covers Postgres `40P01` deadlocks between bills that hold the same
  products in opposite cart order. For invoice sync, both offline imports, held-bill recall, kitchen tickets,
  kitchen order billing (online and offline), returns and bill edits it holds the first product and proves the path is not already holding a later one.
  It then bills opposite carts in parallel with offline replays and kitchen orders and requires no failed bill and no deadlock,
  unchanged amounts, cart-order invoice lines and exact stock. It needs PostgreSQL, not the native H2 setup.
  `-Dpos.qa.lock.rounds=40` runs a heavier load.
- `verify-default-stock.cjs` bills 20 sheets from 1,000 at a shop with no stock-enforcement
  configuration. Checkout must post 980 immediately; repeated invoice sync must leave 980,
  and both Stock Levels renderers must show that quantity. Existing opted-in shortage checks
  and explicit issue-over-QOH policy remain covered by `verify-stock-limits.cjs`.
- `check-print-routing.cjs` exercises QZ's slow permission prompt, overlapping probe
  and checkout, timeout/late success, failed probe, reconnect, cancellation and
  explicit fullscreen fallback with a virtual clock and no printer jobs. The browser
  group verifies actual fullscreen, printer selection, consecutive tax on/off and
  revised receipts, retry and duplicate-copy prevention on both app shells. QZ's
  external library is intercepted in those tests; no workstation service is used.
  A successful QZ send keeps fullscreen. Browser printing remains an explicit choice
  after a QZ failure because native dialogs can exit fullscreen; browsers require a
  user gesture to enter it again. QZ permission/signing configuration and a physical
  printer check remain deployment/workstation checks, not simulated test claims.
- History add-item search uses a disposable catalog with more than 520 products,
  including late Water Cup/Tea Cup matches, mixed case, codes and literal `%`/`_`.
  Both endpoints retain tenant scope; cancelling the editor leaves the issued test
  bill unchanged. The same check covers stale fullscreen flags, a denied fullscreen
  request, native exit, scrolling Close Session at short/mobile heights, and tax
  on/off receipt output. Set `POS_QA_FOCUS=history-window` to run this focused group
  on a fresh disposable runtime. `check-receipt-layout.cjs` also runs without a server.
- Assert an opened session actually committed to its authorized org/terminal before
  creating a cart. Session creation no longer calls speculative pricing/tax
  calculations or clears their errors: a failed optional warmup could roll back
  the session while returning an id, after newer Tax input validation.
- Reject empty checkout/credit, nonpositive quantities, negative price/discount,
  invalid tenders, zero non-free tender and non-cash overpayment before writing.
  Permit a legitimate zero-payable item without manufacturing a payment row.
- Reconcile cash change, split payments, actual gift-card redemption, partial/full credit, drawer cash entries,
  float-in/out and bank deposits; safe-count is an observation. Late cash credit collections
  belong to the receiving drawer. Payment Wise page/CSV/PDF subtract change once
  and count distinct bills for each method, retaining the billing-date filter contract.
- Preserve recorded partial tenders and held carts at session boundaries.
- `POS_QA_FOCUS=idle-session` checks that background status polling never resets
  the idle clock, real cashier input does, and both POS/KOT billing layouts close
  at the server deadline. Controlled disposable timestamps exercise the real
  browser timer without waiting an hour. Unpaid open/held bills survive closure,
  overnight cleanup and reopening the same counter; unfinished tenders remain
  protected. KOT online carts retain manual rates, quantities and layout across
  the expired session, and storage failure blocks navigation that would lose work.
  The full idle group also covers the actual scheduled worker when
  `POS_QA_REAL_SCHEDULER=true`.
- Preserve held sale identity, customer, manual price, line mode and tax toggle.
- Choose customer place-of-supply before the first line. Once lines or tenders exist,
  changing/clearing to a different destination is rejected without changing any rows.
  Same-destination changes preserve existing line taxes; choosing a customer never
  calls the tax refresh service. Assert normal new-line GST and invoice headers.
- Independent, idempotent offline imports, partial acknowledgements, rollback of
  invalid items/money, and preservation of the interactive cart. Browser checks retain
  unacknowledged queue entries after partial/legacy/failed responses, check GST cache
  and receipt markup, and preserve invalid-quantity lines. A differing
  historical offline total stays unacknowledged for review; no cash is invented.
- `POS_QA_FOCUS=literal-product-sync` checks literal tags, quotes, ampersands,
  comparisons and Unicode in receipt JSON across both sync surfaces and legacy
  imports. It verifies exact stored text, malformed/changed receipt rejection,
  organization and CSRF denial, and stock deduction once per completed bill.
  The online outbox cases use the same tagged product for Cash, Card, UPI, Split
  and Credit, including lost responses before/after commit and safe replay.
  The linked invoice must retain the exact description and render it as text on
  both shells; POS invoice creation and its revision rebuild use the same rule.
- Offline session close persists the actual closing cash and closes the local workspace
  immediately. On reconnection, the original user's organization syncs acknowledged
  bills before finalizing the close, including from another ERP page. The focused
  `POS_QA_FOCUS=offline-session-close` scenario covers reload, a lost close response,
  legacy/current snapshots from retired drawers, original timestamps, cash
  reconciliation, duplicate replay, and rollback of real draft/payment conflicts.
- Reopening a locally closed counter immediately reconciles that counter before
  opening a fresh session. Its saved bills remain durable, unrelated counters'
  retries do not delay opening, and reconnection syncs automatically from the
  selector. Failed synchronization keeps the selector open for retry instead of
  resuming the old drawer and showing its closure popup again.
- Concurrent completion numbers and synthetic-only amendment validation, linked
  invoice totals, tax detail and audit. No production issued bill is amended.
- Tenant service/detail/receipt denial, CSRF, cashier permissions, child report
  rendering, one search-add POST, active till layouts and both app shells. Normal
  and Advanced layouts keep the desktop terminal viewport-contained with a usable
  cart and visible payment controls; narrower layouts retain their scrolling
  fallback. Wrapped headers and cart/payment reachability are checked at five widths;
  the fullscreen icon uses SVG.
  AJAX cart add/remove updates the side Bill Summary, names remain literal text,
  and Advanced mobile checkout stacks the catalog/cart and wraps readable payment buttons.

Render checks do not certify every business operation in a screen. Physical QZ
printers, scales, handheld scanners, external payment providers and Safari dark
mode need owner/device verification. Browser PDF output is not a hardware test.
The [coverage register](coverage.md) retains duplicate SOP ids with their titles;
unverified steps are not recorded as passes.

## Owner deployment handoff

Merge and deployment are separate. Only Amal deploys, following
[`SOP-commit-and-deploy.md`](../../SOP-commit-and-deploy.md). This candidate depends
on master `d9dca975d4f22a74470ae0a3b8bebe16fc57b1a3`, retaining the merged
Sales tax-inclusive invoice contract, Tax safeguards, Inventory styles and
Contacts/dashboard asset registrations. Deploy the reviewed,
complete component tree in one maintenance operation and restart Moqui so the new
POS access/services and their callers become available together. Do not copy a
child screen or JavaScript ahead of its service dependency.

One nullable column, `pos_payment.collection_session_id`, and its optional
session relationship are added. Before exposing the new services, the owner must
apply/verify this entity change using the repository's Moqui schema-update process
while POS is quiescent. Do not deploy service callers against an old schema.
Existing payment rows remain null and are interpreted as legacy original-session
tenders; no historical payments are rewritten or guessed into a new drawer.
Do not deploy `docs/qa/pos-runtime`.

**DEPLOY-GATE — billing, schema and authorization.** The owner must capture and
compare relevant MARUTHI state before/after the controlled no-op reverify required
by the [Production-Bug PR SOP](../../SOP-production-bug-PR.pdf), and record an
approved aggregate result or verification-run link. Website navigation and
synthetic tenant results do not substitute for this proof. No candidate writes
may be tested on a real tenant. Production database proof is still pending;
the author's workstation has website access but no configured SSH/database
connection. Do not mark this requirement passed from a green synthetic CI run.

Before deploying the offline change, preserve each till's pending legacy
`ZenithPosOffline` queue. The candidate now resolves each legacy record's original
terminal/session against the authenticated organization through a POST/CSRF-protected,
read-only endpoint. Only verified records are copied to the org-specific queue;
original amounts, tax flags and captured item values are not recalculated. The
original remains until the server acknowledges that exact verified offline id.
Foreign, unidentifiable, conflicting, changed or failed records remain on the device
with a visible owner-recovery notice. No legacy data is assigned to whoever logs in
next and there is no automatic assumption that an old collected total matches a new
billing total. Repeated recovery and sync must remain idempotent.

The current-master rebase and review fixes require fresh runtime/CI proof. Historical
reports and run links are not acceptance evidence for the revised head. #54 is not a
dependency; no SaaS billing protections are reverted here. Pure reference/topbar and
Tables control changes are being separated from this billing candidate.

Current-master verification is recorded in `review-reverification.json`. A fresh
run also checks Payment Wise's user-timezone report window against a runtime whose
JVM defaults to UTC: completed synthetic cash bills at 00:30 and 23:59:59.999 must
appear in that user's selected day on both CSV interfaces. The test restores the
captured original timestamp and independently asserts unchanged grand total, tax
and change. The screen, CSV and PDF use the same user-timezone parsing. This changes
report date buckets, not stored bill figures; owner financial acceptance remains
mandatory. Helpers remain under docs/qa and must never be installed on production.

The earlier author audit passed all 522 native checks (56 pages, 100 layouts); `review-reverification.json` identifies that exact tested application and framework. The product-search test waits for the rendered suggestion and response instead of an arbitrary delay. Required exact-image CI and owner financial/device acceptance remain pending.

The senior-review follow-up also corrected Cash Entry's read-only date window: displayed user-local dates were parsed in the JVM timezone, so a just-saved entry could disappear around midnight. Parse both boundaries in the user's timezone and use the next calendar day's midnight exclusively, including the last millisecond and daylight-saving day lengths. Both native interfaces verify search/reset against independently stored cash entries and include local midnight/final-millisecond entries while excluding the next day on a 25-hour DST day. `cash-entry-date-reverification.json` identifies the focused runtime run in child #59; its Cash Entry execution definitions match this parent. This does not relabel the historical full billing run as verification of the revised head. The date filter changes list/report buckets, with no change to stored entry amounts, write services or organization scoping.
