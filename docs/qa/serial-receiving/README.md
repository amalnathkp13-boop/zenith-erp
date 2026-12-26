# Serial receiving regression

These files are test helpers, never deployable component data. Use an isolated local Moqui/H2 runtime with the existing synthetic POS_QA_A/B and CITEST_ORG_A fixtures. Never point them at a customer database. The report quantities/prices are used only in disposable examples.

## Native service assertions

Reuse `docs/qa/facility-location/RunReviewChecks.java`, Java 21 and that helper's REVIEW_QA_RUNTIME/SaasLocalConf setup. It expects the disposable runtime's `runtime/db/h2/saas-local.mv.db`; its configuration must point to that owned copy. Stop its HTTP process before opening the file database from a second JVM.

Run the Java helper with `-Dpos.qa.disposable=true` and the runtime's `WEB-INF/classes`, `WEB-INF/lib/*` and `execlib/*` classpath. Pass the absolute `docs/qa/po-serial-receipt.groovy` path. Assertions create and roll back only their reserved fixtures; they cover invalid and successful receipts plus compatibility of the existing single-registration API.

## Actual browser receipt and replay

1. In that disposable runtime, execute `preview-fixture.groovy` using the same helper. It retains a synthetic CI-owned phone and three synthetic purchase orders. APPS has four units so retrying a two-unit receipt tests duplicate protection while another two units remain; QAPPS has two units. REVIEW remains available for manual inspection. Existing receipt data is not reset on rerun.
2. Copy `qa-screen.xml` to the runtime component's `screen/zenith/inventory/Inventory/FiveQaAcceptance.xml`. That child directory is required for discovery. The snapshot is read-only, limited to the fixed CI-owned preview product and guarded by the disposable flag, demo writer and active CI organization. It does not expose generic entity reads.
3. Start the owned runtime with `-Dpos.qa.disposable=true`, authenticate as its existing demo writer and use CITEST_ORG_A. Bind only to loopback. Set SERIAL_QA_BASE, SERIAL_QA_OUT, SERIAL_QA_USER, SERIAL_QA_PASSWORD, optional SERIAL_QA_BROWSER, SERIAL_QA_PO_APPS=QA_SERIAL_PO_APPS and SERIAL_QA_PO_QAPPS=QA_SERIAL_PO_QAPPS. Run `node docs/qa/po-serial-receipt.cjs` with Playwright installed outside this repository.
4. The browser sends real native form receipts on both renderers, compares database-backed stock/serial/audit snapshots, retries each receipt, and verifies unchanged state. A rerun retains already verified receipts and checks their state/rejection again. Screenshots/results are written outside the repo to SERIAL_QA_OUT.
5. Discard the dedicated QA database/runtime after user review. No production record or issued document is altered; the fixed preview receipts remain intentionally available until that review.

The tests are not certification of physical scanners, actual Apple Safari, PostgreSQL concurrency or downstream POS serial-selection/status semantics.
