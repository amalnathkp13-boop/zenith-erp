# Expiry dates and concurrent stock counts

Regression checks for INV-EXP-005, INV-EXP-006, INV-EXP-008 and INV-EXP-009 (issue #355).

## Behavior

- A new expiry receipt rejects yesterday, malformed dates, missing batch, nonpositive quantity and negative value before writing stock or its retry marker. Today is valid; a valid retry does not duplicate stock.
- Date-only edits preserve the selected calendar date, QOH, ATP, value and movement count. A stale version cannot overwrite another edit.
- With QOH 10, ATP 3 and seven reserved units, reducing QOH to six or using a negative value rejects the entire edit. This existing protection already passed; INV-EXP-008 was a blocked report, not a reproduced defect.
- A page loaded at 54 cannot silently rebaseline its count to 104 after another count applies. Refreshing and recounting permits a new reviewed count. A previously approved line also rejects changed stock at application time.
- Missing/malformed page versions request a refresh. Viewers cannot change expiry stock or add count lines.
- Both `/apps` and `/qapps` submit the loaded count version and use distinct edit-form IDs per expiry lot.

No historical expiry dates are rewritten. Pending/approved count lines created before this change must be removed and recounted against fresh stock. Custom count clients must submit `countStockSnapshot`, obtained from the same scoped assets as the count screen through `get#CountStockSnapshot`; manufacturing a new snapshot at submit time defeats the stale-page check.

## Local check

Use an existing, disposable **local H2** runtime with the application changes installed, QA organization `POS_QA_A`, a warehouse and a writer whose active organization is `POS_QA_A`. The final read-only permission check also uses the existing `saasadmin.view` QA account. Supply credentials through environment variables; never commit them.

Stop the web server before each Java invocation. The runner refuses to initialize a new database. Fixture IDs are written outside the checkout immediately after creation. Stock quantities and unit value come from the supplied reports; only `EXPSAFE_QA_` records are created.

```powershell
$qa = (Resolve-Path docs/qa/expiry-stock-safety).Path
$env:REVIEW_QA_RUNTIME = 'C:/path/to/moqui' # contains runtime/, WEB-INF/ and execlib/
$env:REVIEW_QA_USER = '<local QA writer>'
$env:REVIEW_QA_PASSWORD = '<local QA password>'
$env:EXPIRY_SAFETY_FIXTURE = 'C:/local-qa/expiry-stock-fixture.json'
$java = 'C:/path/to/jdk-21/bin/java.exe'
$rt = $env:REVIEW_QA_RUNTIME

function Invoke-ExpiryCheck($mode) {
    $env:EXPIRY_SAFETY_MODE = $mode
    Push-Location "$rt/runtime"
    try {
        & $java '-Dh2.bindAddress=127.0.0.1' -cp "$rt/WEB-INF/classes;$rt/WEB-INF/lib/*;$rt/execlib/*" "$qa/RunReviewChecks.java" "$qa/verify.groovy"
        if ($LASTEXITCODE -ne 0) { throw "Expiry check failed: $mode" }
    } finally { Pop-Location }
}

Invoke-ExpiryCheck setup
Invoke-ExpiryCheck verify
# Start the local web server on 127.0.0.1:18085, then:
python "$qa/http_check.py" # requires requests and beautifulsoup4 in the QA environment
# Stop the web server, then:
Invoke-ExpiryCheck final
```

`http_check.py` logs in normally and exercises actual screen transitions on both renderers: save/reload the date, reject a past receipt, apply one count and reject the other page's stale input. It records every created adjustment for cleanup. Expected validation responses may use Moqui's error response status; the check asserts their messages and subsequent persisted state.

`final` checks missing versions and viewer permissions, then cleans up. After an interrupted run, use `cleanup` with the same fixture file. Cleanup asserts organization, record prefix and captured IDs. Because ledger rows are immutable through application APIs, it deletes **only captured fixture ledger IDs** using a prepared statement after confirming the connection points to `/runtime/db/h2/saas-local`; it then deletes those fixture assets, drafts, products and request markers in one transaction. Never use this cleanup against staging or production. Existing stock, invoices and configuration are not changed.
