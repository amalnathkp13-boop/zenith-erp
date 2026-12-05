# SKU validation review checks

The Inventory editor accepts printable item codes, including spaces and symbols used by POS, barcodes and CSV imports. It rejects new trailing-comma codes, length over 100 and control characters before barcode sync. Unchanged legacy codes compare after trimming. Shared Product CRUD retains normalization and length/control-character checks; organization-scoped case-insensitive duplicates produce an advisory message rather than a new hard block. Existing barcode/scan conflict checks and caller authorization remain unchanged. The internal SECA validator does not require a separate interactive login or Inventory permission. No role grants were changed.

`verify.groovy` exercises actual services: a pre-authorized no-user writer, existing QA cashier POS create/update, the CSV row upsert, an authorized primary Code128 assignment, printable editor codes, padded unchanged legacy codes, trailing-comma rejection, shared length/control rejection and advisory duplicates on create/update. It also verifies that the cashier's existing direct barcode-management restriction remains enforced. Captured products and barcodes are deleted by exact ID and zero residue is asserted.

Stop localhost, set `REVIEW_QA_RUNTIME` to the existing local Moqui root, `REVIEW_QA_USER`, `REVIEW_QA_CASHIER` and `REVIEW_QA_PASSWORD` to existing disposable QA identities, then run Java 21 from the runtime's `runtime` directory:

```powershell
$rt = $env:REVIEW_QA_RUNTIME
java '-Dh2.bindAddress=127.0.0.1' -cp "$rt/WEB-INF/classes;$rt/WEB-INF/lib/*;$rt/execlib/*" /absolute/path/to/RunReviewChecks.java /absolute/path/to/verify.groovy
```

Local verification: 22 service assertions passed. The actual native and Quasar CSV screens imported/updated one spaced code without skipped rows; an Inventory edit preserved that imported code. Both editors blocked a newly entered trailing-comma code. The temporary UI product and barcode were checked directly in the local database and purged by captured ID; zero review products remained. No stock or issued document was created.

Stock Levels keeps exact SKU matching by default, case-insensitive names and an explicit Contains operator. The new hint explains this choice. A repository scan of StockLevels links in XML/FTL/JS found navigation links without partial-SKU query parameters, so no existing deep-link required conversion. The existing optional PostgreSQL stock fixture suite was not rerun against the H2 service runtime.
