# HR-UI-001 / HR-UI-002 / HR-UI-003

The scheduled third batch changes only HR workspace loading and header actions. HR-UI-004 navigation typography stays in PR #504; no navigation-font files are changed here.

## Changes and measurements

- **HR-UI-001:** reuse the generic `Loading...` status pattern already used by POS. Project the single light-DOM status into the workspace with a native slot instead of creating another module-specific placeholder. Mark the host busy only while a request is pending. Keep the workspace footer hidden until valid data renders. Fetch errors retain Retry; module import errors expose an alert with refresh guidance. Empty data renders its proper zero/empty state only after a successful response.
- Before changing code, six normal entries made exactly one data read each; the disposable loopback proxy measured 22–60ms per read. Automation navigation-to-visible-heading times were 479–1260ms, including automation and rendering overhead. These are local observations, not production API latency or a performance target. No artificial delay, request optimization or extra fetch was added.
- **HR-UI-002:** remove Dashboard Add employee and its unused binding. The action group contains Date and View reports only. Date reuses the existing `.btn` sizing declarations and icon rule: 36px control height, 12.5px labels, 15px icons, shared padding and radius. No guessed 40px override or fixed equal widths.
- **HR-UI-003:** Directory Export/Add employee already computed to identical 36px/12.5px/15px dimensions before the change. Keep those existing shared styles and primary/secondary colors; verify both workflows rather than add a redundant restyle. Add employee remains in Directory.

Assets already use file-modified-time query versions in the workspace template, so no unrelated shell cache version changes are required.

## Verification

- Both `/apps` and `/qapps`: 14 module-error, pending, data, fetch-error, retry-pending, retry-success and empty-success observations passed. Eight additional visibility checks prove the loading status is rendered only while pending, including after Retry. No false zero KPI cards or temporary workspace footer appears while pending or failed.
- A local-only response proxy held an authenticated read, returned a controlled 503, simulated an empty successful response and rejected a module asset. It always kept the real authorization result authoritative. The helper is outside the application, never deployed and creates no browser-storage changes.
- Six repeated Pricing-sidebar → HR entries each made one read and rendered the original eight fixture employees. All seven HR destinations loaded in both shells (14 route checks).
- Dashboard and Directory control pairs match at 1600/800/390/320 CSS pixels in both shells (16 pair checks). Report navigation works. Controls retain content-sized widths and their existing colors.
- Used the real employee form once in each shell. Both records survived reload and appeared in actual CSV downloads from each shell; both exports contained all ten then-present employees, including the two temporary records across pagination. Captured employee codes/DB IDs, owned party/person/role rows and their new designation were purged exactly; the first-save workspace metadata was restored to the original absent-row state. SQL and UI confirmed the original eight employees remain.
- Checked with #504's typography overlaid **only in the disposable runtime**; both fixes coexist. The committed source diff remains separate.
- JS syntax, whitespace and all four repository lint guards pass. CI is recorded in the PR.

**Verification limit:** the in-app browser ignored both zoom keyboard shortcuts; viewport/device-scale readings did not change. No claim of actual browser-zoom verification is made. Responsive widths, including 320px, and the observed device-scale conditions were tested; manual browser zoom remains a review check.

`verification.json` records the measurements and cases. The CSV contents and local response-simulation helper are not part of the application diff. Production, issued documents, pending POS bills and browser storage were untouched.

Direct local preview: `http://127.0.0.1:18163/qapps/zenith/Hr/Dashboard`. This disposable preview includes the compatible typography from PR #504. The separate navigation-only preview remains on port 18162.

## Actual browser evidence

Before pending state:

![Before: module-specific loading message and temporary footer](before-pending.jpg)

Pending after the change:

![After: one generic loading status](pending.jpg)

Before Dashboard actions:

![Before: three Dashboard actions](before-dashboard.jpg)

Completed Dashboard:

![After: Date and View reports](dashboard.jpg)

Directory actions retained:

![Export and Add employee retained](directory.jpg)

Read failure:

![Clear error and Retry](error.jpg)
