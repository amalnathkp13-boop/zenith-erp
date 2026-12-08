# INV-DEM-007 — discoverable operating hours

The report could not find editable hours on Demand Forecast or Warehouse. The existing default-hours dialog was a small button below the forecast chart (about 1,000px down at a 950px desktop viewport). Store-specific weekly schedules already live under Shops > store > Operating Hours.

Move the existing dialog to the Demand Forecast header as **Operating hours**, retain the Inventory writer check, and provide **Manage store operating hours** navigation to the current shell's Stores page. The dialog explains that these are default reorder hours in IST and store schedules take priority for days with configured hours.

The native dialog's width rule also targeted the fullscreen overlay rather than its content, clipping the form behind the sidebar. Scope the width to its dialog/content, keep it above the backdrop, and give native labels/controls a responsive grid. Quasar styles target this dialog's card. CSS cache version is updated.

Existing storage, midnight handling, range validation, IST clock logic, overnight windows and store override services are reused without changing forecast/reorder calculations.

## Verified locally — 2 December 2026

- Both native and Quasar: one header control visible without scrolling; save midnight through the actual UI and confirm value 0 after reload.
- Invalid opening 24, negative and text values, plus invalid closing values, rejected through forged POSTs on both shells; saved values stay unchanged. Missing/wrong session tokens and GET writes rejected. A forged posted organization cannot change POS_QA_B.
- Store-settings link resolves and opens the current shell's scoped Stores page.
- Dialog and Save control fit 1440px, 960px and 390px views. Native and Quasar screenshots inspected after dialog transitions finish.
- 35 standalone assertions against the actual existing services: midnight persistence, invalid values with no partial writes, IST opening/closing boundaries, closing 24 as next-day midnight, overnight hours, and store-schedule precedence even when fallback hours would be open.
- Temporary store/schedule removed by exact ID, original settings restored. The two settings created by browser saves are removed afterward because the initial snapshot contained neither key. POS_QA_B settings and other stores remain untouched.
- XML parsing, JS syntax, four repository guards, POS clock check and 13 clean-workspace tests pass.

Opening hours support 0–23. Closing hours support 1–24, where 24 means midnight at the end of the day. This existing policy is deliberately preserved.

## Reproduce with a local synthetic runtime

Use the existing POS_QA_A organization and local writer; no real tenant. The service check requires no existing stores in POS_QA_A and refuses to overwrite another store's schedules.

Set DEMAND_QA_RUNTIME to the absolute Moqui root containing runtime/db/h2/saas-local.mv.db. Set DEMAND_QA_USER and DEMAND_QA_PASSWORD to the local test account.

Stop the web server. From the runtime directory beneath that Moqui root, invoke Java 21 with the existing WEB-INF/classes, WEB-INF/lib/* and execlib/* on its classpath, passing this directory's absolute VerifyHours.java path. The helper loads conf/SaasLocalConf.xml, tests existing services with an effective IST clock, and restores its captured settings/store state in finally. No web endpoint or dependency is added.

Restart the application. Set NODE_PATH to the installed Playwright package directory and DEMAND_QA_OUT to an absolute local artifact directory. DEMAND_QA_BASE optionally selects a loopback URL (default http://127.0.0.1:18085); BROWSER_CHANNEL defaults to msedge.

```text
node docs/qa/demand-operating-hours/verify.cjs
```

The browser script restores the opening/closing values it initially read. When the original configuration had no rows, stop the server and remove only the captured POS_QA_A REORDER_OPEN_HOUR/REORDER_CLOSE_HOUR rows created by the check; verify the original row snapshot and restart to clear entity caches. Screenshots remain outside the repository.

Review route: /qapps/zenith/Inventory/DemandForecast. Open Operating hours at the top. Keep the PR in draft until the user approves opening it. No merge/deployment.
