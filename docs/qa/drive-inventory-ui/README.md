# Drive inventory UI reports

This change addresses 13 reports from the Bug Detected / Not Solved folder. It changes presentation and fixes the Quasar text-find macro accessor; it does not alter screen actions, transitions, calculation expressions, organization filters or stock-posting services.

| Report | Resolution |
| --- | --- |
| Catalogues Product Selector | Heading above a responsive checkbox grid, contained scrolling and live selection count; original Add submission |
| Catalogues New Catalogue | Labels and helper text above fields; Back/Create footer; native required name |
| Gate Passes Desktop Table | Nine proportional columns with Print and Update visible at desktop widths; internal scroll at smaller widths |
| Gate Passes Issue Gate Pass | Two-column form, full-width Party/Remarks and paired dates; original create action |
| Stock Adjustments New Adjustment | Warehouse/Reason in two columns, date at left, remarks full width; native Cancel/Create |
| Stock Transfers Find Options | Quasar-only grid, aligned dates and labels; native Find/Clear controls |
| Stock Levels Full View | Desktop table fits its container; 1050px internal scroll minimum at widths <=1100px |
| Stock Levels Find Options | Complete Not/comparison/Ignore Case controls, contained fields and Clear/Find footer |
| Stock Levels Value Overflow | Dedicated responsive valuation class retains every formatted currency digit |
| Inventory Date Picker White Theme | Scoped light native date controls, without overriding forced-colors mode |
| Inventory Warehouse Dropdown | Light native control and safe ID fallback for missing names; duplicate names retain distinct IDs |
| Dashboard Three Buttons | Independent native forms with aligned 44px Save Layout, Reset to Default and Close controls |
| Dashboard Date Range Alignment | Shared label track and equal native date input edges |

Bootstrap modal accessibility state is synchronized on open/close for the five scoped dialogs. The helper moves existing renderer-owned controls without replacing their handlers or changing form ownership.

## Runtime prerequisite

Deploy through the image build or staging workflow so `patch-macro-web-parameters.sh` runs on the QVT screen macro. FreeMarker GenericObjectModel requires `ec.getWeb().getParameters()` rather than bean-property access. The patch is idempotent and fails when its expected macro anchor is absent. Copying only component files to an old runtime will not apply that fix.

## Local verification

Use a disposable Moqui runtime with in-memory H2, not an existing shop database. Install `docs/infra/ci/seed/isolation.xml` followed by this directory's `fixture.xml` as demo data in a temporary component depending on `zenith-erp-inventory`. These synthetic records must never be loaded in production. They include two same-name warehouses, null/blank names, a foreign organization warehouse, Tamil/markup text, 35 products, a large stock valuation, a catalogue and five gate passes.

Set `DRIVE_UI_FIXTURE=1`, `SMOKE_USER`, `SMOKE_PASS`, and optionally `DRIVE_UI_ORGANIZATION` (default CITEST_A), `DRIVE_UI_URL` (default loopback port 18096) and `DRIVE_UI_BROWSER` (default msedge). Provide Playwright through NODE_PATH or the normal Node module resolution path.

- `node docs/qa/drive-inventory-ui/verify.cjs` checks both native renderers, viewport widths 320/390/768/1366/1920, native form ownership, date requests, warehouse identity/scope, values, filters, modal cancellation, catalogue membership, selected-row updates and Print identity. It writes screenshots/results under ignored tmp/drive-ui-evidence.
- `node docs/qa/drive-inventory-ui/verify-writes.cjs` additionally requires DRIVE_UI_H2_JAR and a loopback in-memory H2 TCP listener (default port 19123). It verifies actual database changes for Save/Close/Reset and all three creation actions, with one POST and no asset creation.
- `node docs/qa/drive-inventory-ui/verify-transfers.cjs` checks the Quasar transfer filter at all five viewport widths and submits a distinct From/Thru date range through its native Find action.
- Existing `home-dashboard-regression.mjs` and `stock-level-regression.mjs` pass against the disposable runtime through their HOME_DASH_URL / STOCK_LEVEL_URL overrides.
- XML parsing, unchanged screen parameter/action/transition comparisons, JS syntax and repository guards are checked. The party-picker shell guard runs with MinGit usr/bin on PATH; its conditions were also evaluated over the same XML sources in Python.

Native calendar and select popup visuals depend on the OS/browser. Headless Edge verifies the scoped computed colors and forced-color behavior, not every platform popup. No physical printer, production deployment or production write is part of this verification. Stop the owned temporary runtime after testing to discard the in-memory fixture and all test writes.

## Recorded result

All checks above passed on headless Microsoft Edge against a fresh, loopback-only Moqui/H2 runtime. The classic and Quasar renderer checks passed, as did the Quasar transfer filter, eight database write checks (four per renderer), both existing regression scripts, all four shell guards, XML parsing and JavaScript syntax. The final Quasar pass also verifies that live selection counts follow aria-checked updates. Tests use full page-load waits before asserting POST results.

No real tenant was contacted or modified. The owned runtime was stopped after verification, discarding the entire in-memory database and test writes. Private report PDFs and local screenshots remain outside the commit.
