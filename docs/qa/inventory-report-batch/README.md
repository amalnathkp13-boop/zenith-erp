# Inventory report batch verification

Reports: INV-EXP-013, INV-GAT-003, INV-GAT-012, INV-DEM-001. Issue #353.

## Changes and report disposition

- **INV-EXP-013:** the current baseline already offered seven days and persisted it in the database. The patch preserves valid custom thresholds in the dropdown, stops a rejected save from reporting success, and exits immediately after a failed write-access check. Values outside 1–365 and invalid On/Off choices are rejected. Alert delivery/email scheduling is outside this change.
- **INV-GAT-003:** one status policy supplies both row dropdowns and service validation. An issued NRGP offers Issued/Closed; Returned and Overdue remain unavailable. RGP return/overdue/close rules remain intact. No unsupported cancellation status is introduced.
- **INV-GAT-012:** this report was blocked, not a confirmed stock defect. Local issue/return/close checks with an existing QA asset attached proved QOH, ATP and asset movement history unchanged. Returning a pass records its item quantity and return date without posting inventory.
- **INV-DEM-001:** both current layouts already had a working product lookup. Exact case-insensitive SKUs now rank before partial matches, including when 40 earlier product names match the same text. A one-character query works, labels identify SKUs, and submitting preserves the chosen demand type and week/month period. Products with no sales history resolve and show an honest no-history result. No forecast history or stock was fabricated.

## Local checks completed

- Real service calls, committed writes and fresh database reads: thresholds 7/12/30/365, alert On/Off, invalid thresholds/choices, foreign-organization rejection, and an existing view-only user's write guard.
- Gate-pass policies, rejection of NRGP Returned/Overdue, issue/return/close with documented existing QA stock, actual return/item quantities, and unchanged QOH/ATP/movement history after every stage.
- Actual native and Quasar lookup selection and submission, exact SKU priority among 40 partial matches, case/whitespace input, literal wildcard handling, canonical foreign IDs, groups, no-history results and preserved month/group selection.
- Actual native and Quasar alert save, full reload and reopen retained seven days. Cookie-authenticated HTTP checks exercised both screen transitions, invalid values, invalid session tokens and unsafe GETs. Moqui's JSON validation and unsafe-GET responses can use HTTP 500; assertions require the expected rejection and unchanged saved values.
- Both browser status pickers showed only Issued/Closed for an issued NRGP. The header filter still offers all statuses for searching history.
- Four static repository guards, XML parsing and diff whitespace checks.

## Re-run against an existing disposable localhost runtime

Stop the local server before opening its embedded H2 database. Deploy the five changed XML files to that runtime, preserving unrelated local overlays. Set these environment variables:

```text
REVIEW_QA_RUNTIME=<absolute existing Moqui root with SaasLocalConf.xml and saas-local H2 database>
REVIEW_QA_USER=<existing POS_QA_A writer login>
REVIEW_QA_PASSWORD=<local QA password>
INVENTORY_BATCH_FIXTURE=<absolute new JSON file outside the repository>
INVENTORY_BATCH_MODE=verify
```

From the runtime's `runtime` directory, use Java 21 source-file mode to run `RunReviewChecks.java` with `verify.groovy` as its argument. Include `WEB-INF/classes`, `WEB-INF/lib/*` and `execlib/*` from the Moqui root on the classpath. The runner requires an existing local QA database; it never installs a web-accessible QA endpoint.

The script requires the existing disposable organizations/facility/viewer. It captures every synthetic product and gate pass ID outside the repository, using the `IBATCH_QA_` prefix. It neither creates stock nor edits invoices. The initial expiry-settings snapshot for this run was empty.

Start localhost and run `python docs/qa/inventory-report-batch/http_check.py` with the same fixture/login environment. This check uses `requests` and `beautifulsoup4`, normal login cookies and real screen transitions; `INVENTORY_BATCH_URL` accepts loopback hosts only. Verify the visible dropdowns and save/reopen flow in both `/apps` and `/qapps`.

After checking, stop the server, set `INVENTORY_BATCH_MODE=cleanup` and run the same Java/Groovy command. Cleanup verifies ownership/prefixes, deletes only captured IDs and their gate-pass items/barcodes, removes the captured group, restores the original empty alert settings, asserts no captured records remain, then removes the fixture JSON. Restart localhost for review using the existing QA data. No temporary batch records remain after this run.
