# Warehouse name uniqueness

Facility CRUD services now reject a newly assigned name already used by another facility in the same organization. Comparison trims existing and submitted names and ignores case. A lock on the owning Party serializes cooperating create/rename requests. The database comparison returns at most one row; no facility history is loaded.

Existing duplicates are not renamed or deleted. An unchanged name permits unrelated edits. Different organizations may use the same name. Existing access and location-validation rules remain unchanged.

The warehouse list reuses its already rendered names to show an inline create error without closing the dialog. The server remains authoritative for edits, stale lists and direct API callers. Shared generated assets must be deployed together with `SharedAssets.groovy`.

## Disposable verification

`warehouse-name-uniqueness.groovy` runs against the existing POS_QA_A/B fixtures only with `pos.qa.disposable=true`. It exercises actual create/update/store calls, exact/case/padded duplicates, legacy padded names, cross-organization reuse and unrelated edits. It deletes only captured empty fixture facility IDs.

`warehouse-name-browser.cjs` requires Playwright and WAREHOUSE_QA_BASE (loopback only), WAREHOUSE_QA_USER, WAREHOUSE_QA_PASSWORD, WAREHOUSE_QA_OUT and optionally WAREHOUSE_QA_BROWSER. It checks both renderers, inline duplicate errors with the dialog kept open and no create POST, and backend rejection when the browser check is bypassed. It creates no facilities.

Runtime results and CI status belong in the PR. No production deployment or existing duplicate cleanup is performed.
