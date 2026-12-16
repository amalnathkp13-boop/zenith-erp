# Inventory keyboard focus and browser verification

Report pair: **INV-UI-007** and **NV-UI-006** (the supplied filename uses NV).

Local execution on 15 December 2026: **70 checks passed**, zero attempted stock
writes and zero browser JavaScript errors. Both /apps and /qapps were exercised
in Chrome on the isolated localhost runtime. See `verification.json` for the
individual results. Actual Apple Safari was not tested.

The reports were originally blocked by unavailable keyboard/Apple hardware. They
are not evidence that every described behavior failed. Current-master localhost
retesting found a concrete Bootstrap filter-dialog keyboard defect: custom filter
launchers forward to a hidden native button, so closing loses the visible launcher;
Tab/Shift+Tab can also move into background controls. Once focus escapes, Escape
may no longer reach the dialog. This occurs on the enhanced Inventory lists.

## Change and boundaries

`inventory-keyboard.js` is limited to the existing filter dialogs for
Stock Levels, Stock Transfers and Stock Adjustments, plus the existing New
Adjustment and New Facility dialogs. It records the visible filter
launcher, keeps Tab/Shift+Tab within the dialog, supplies dialog accessibility
attributes and returns Bootstrap focus on close. When Table options closes its
menu before opening filters, its launcher hands focus to the visible summary,
which also gives Quasar a valid refocus target. Nested selection popups retain
their keyboard behavior. Boundary Tab/Shift+Tab containment covers both shells.

No query, authorization, service, form-submit, stock, receipt or billing logic is
changed. The existing design is retained. No keyboard shortcut submits a bill or
applies an adjustment as part of this check.

## Run the regression

Use a disposable local Moqui runtime with existing synthetic Inventory fixtures,
its normal login and this candidate's components. Never run against customer data.
Install/use the existing Playwright dependency. Configure:

```text
INVENTORY_QA_BASE=http://127.0.0.1:18166
INVENTORY_QA_USER=<disposable inventory user>
INVENTORY_QA_PASSWORD=<local test credential>
INVENTORY_QA_ORG=<disposable organization code>
INVENTORY_QA_OUT=<local evidence directory>
BROWSER_CHANNEL=chrome
node docs/qa/inventory-keyboard-browser/verify.cjs
```

The script uses real browser keyboard events, both renderers and the existing
native forms. It checks Enter/Space opening, Tab/Shift+Tab containment, Escape
closing and launcher refocus, plus New Adjustment/New Facility smoke checks.
Stock-writing requests are blocked and reported as failures. Any browser script
errors fail the run. It creates no business fixtures. JSON goes to the configured
evidence directory, with no credentials in output. Set
`INVENTORY_QA_SCREENSHOTS=1` for optional screenshots; external font loading can
delay browser screenshots and is independent of the keyboard assertions.

`INVENTORY_QA_ENGINE=webkit` may be used for an additional engine smoke check where
that dependency is available. **Playwright WebKit is not an actual Safari pass.**

## Coverage and limits

| Report | Local coverage | Remaining verification |
| --- | --- | --- |
| INV-UI-007 | Automated keyboard regression for the three enhanced filter dialogs, New Adjustment and New Facility on /apps and /qapps | Physical keyboard and assistive-technology review; complete all Inventory screens, viewer/writer permission combinations, valid and invalid form submissions on disposable fixtures |
| NV-UI-006 | Explicit browser/device acceptance procedure below | Actual Safari on an Apple device remains BLOCKED on this Windows host; do not label Chromium, Edge or emulated WebKit as Safari |

The automated subset does not certify every Inventory operation, every user role,
every device, stock posting or the absence of every possible regression. This
presentation-only change makes no production-deployment claim. Localhost review
uses an independent copy of an existing synthetic QA database; production and
pending browser bills are untouched.

## Actual Safari acceptance (required device follow-up)

Record tester, execution date, Apple device, OS version, actual Safari version,
surface, role and evidence for every row. Start with an isolated test tenant with
authorized real test values. Record each row as Not run, Pass, Fail, Blocked or
Not applicable; attach details for every failure. Never infer a Pass from a
screenshot captured in another browser.

1. Log in in actual Safari and open both /apps and /qapps Inventory.
2. Navigate Dashboard, Products, Warehouse, Stock Levels, Receiving, Stock
   Transfers, Stock Adjustments, Gate Passes, Catalogues, Expiry Risk, Stock Aging,
   Demand Forecast and Serial Numbers where enabled for the test organization.
3. Check layout, readable controls and horizontal overflow on desktop and small
   Apple-device viewports; test the application's real light/dark preferences.
4. With a physical keyboard where supported, Tab and Shift+Tab through search,
   warehouse filters, pagination, row actions and primary actions. Confirm a
   visible focus indicator and sensible order; no background focus inside dialogs.
5. Open/close filters with Enter/Space/Escape, including nested selections; confirm
   focus returns to the actual launcher and header Filters works repeatedly.
6. Open direct receiving. Test warehouse/product selection and date-picker
   keyboard/touch interaction. Reject invalid/missing quantities with clear errors.
7. With captured disposable IDs and baseline stock, submit one authorized receipt
   and reconcile accepted quantity; a refresh/retry must not post stock twice.
8. Create a disposable transfer, select its source/destination/product, dispatch
   and receive; verify source/destination balances once and receipt replay safety.
9. Create a disposable count, use date and batch/serial controls, save and approve
   through authorized roles; verify the exact stock difference once.
10. Download a stock CSV and a valid report PDF; confirm names/content and that
    Safari can open them. Open print preview and cancel; test physical printing
    separately if required, without treating a PDF as a printer test.
11. Repeat relevant view checks with an Inventory viewer. Confirm write controls
    are unavailable/denied without altering permission or tenant boundaries.
12. Clean up only the captured disposable fixtures after the review and record
    completion. Do not delete unrelated records or any browser's pending bills.
