# POS Quick Actions regression evidence

Baseline: `70a17c10` from `master`, including the previously merged Expenses and offline-sync work. All screenshots use the same disposable, loopback-only PostgreSQL/Moqui runtime and synthetic POS fixture. No production screenshot or customer record is included.

## Confirmed cause

The lower dashboard row always defined three grid tracks. Hiding Payments removed the middle card without removing its track: Quick Actions occupied the wide middle track and left the final track empty. Its four anchors contained icons only; their names existed solely in `title` and `aria-label`, including when all widgets were enabled.

The fix uses the visible Payments state to select the lower row's tracks, sizes Quick Actions from its content, and displays the four existing action names. It retains their icons, order, destinations and accessible names. A separate, versioned stylesheet scopes every rule to `.pos-dash-v2`; the shared theme is unchanged.

## Local verification

- 241 checks passed through `verify-dashboard-quick-actions.cjs`: all 32 combinations of the five Customize switches on both `/apps` and `/qapps`, persisted preferences, all-disabled refresh/revisit, re-enabling, keyboard focus and the four existing destinations.
- Responsive checks cover 320, 390, 768, 1024 and 1600px. Quasar's existing sidebar transition is allowed to finish before narrow geometry is measured.
- The original dashboard preferences were restored exactly. Bill, item, payment and expense counts remained unchanged; no browser exceptions occurred.
- Existing dashboard actions and all transitions, including preference writes, compare unchanged with the baseline. Both changed XML files parse; both test JavaScript files pass syntax checks; all four repository guards pass.
- Expenses, Owner Dashboard, POS services/entities and the shared theme remain unchanged in source. Classic Expenses and Owner Dashboard screenshots compare byte-for-byte with the baseline. Both pages also have identical screenshots with the candidate stylesheet enabled versus omitted, on both surfaces. Four final-source smoke cases pass after refreshing the runtime overlay. Machine-readable evidence is retained in the local review output.

The committed regression module is wired into the normal POS runtime runner and can be selected with `POS_QA_FOCUS=quick-actions`. Follow the disposable-runtime startup instructions in the [parent README](../README.md); use `POS_QA_UI_ONLY=true` only with an already initialized disposable fixture. The local run invoked this same module through a small wrapper. Full ERP/billing regression and production deployment were not performed.

## Before and after: all five switches disabled

The other dashboard widgets and the existing New Feature panel are preserved. Only the affected lower-row layout and action labels change.

| Surface | Before | After |
| --- | --- | --- |
| `/apps` | ![Before: classic surface](apps-before.png) | ![After: classic surface](apps-after.png) |
| `/qapps` | ![Before: Quasar surface](qapps-before.png) | ![After: Quasar surface](qapps-after.png) |
