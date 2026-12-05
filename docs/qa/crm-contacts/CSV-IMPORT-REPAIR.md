# Contact CSV validation and row durability repair

PR #394, revalidated on 2026-12-06.

## Observed failure

[Acceptance run 47512394194](https://github.com/amalnathkp13-boop/zenith-erp/actions/runs/47512394194) stopped when a positive fixture used `qa-company@example.invalid`. The contact editor and CSV preview accepted a simple email shape, while Mantle's `create#EmailAddress` uses Apache Commons `EmailValidator.getInstance()` and rejects that domain.

The import also saved all ready rows in one transaction and returned on the first save failure. A save-time rejection could therefore roll back earlier rows and prevent later valid rows from being attempted.

## Resulting behavior

- Editor and preview use Mantle's email validator. Positive fixtures use `example.com`; `.invalid` remains an explicit negative case.
- Every ready row saves in its own transaction. A failed row rolls back its identity and contact methods, appears as Failed with its error, and leaves earlier/later successes committed.
- Each row's existing organization lock still serializes duplicate checks and writes. The read-only preview/import planner holds no organization lock across child transactions.
- Retry planning skips previously committed email/phone identities; a corrected failed row imports once.
- Contact access/company/duplicate checks verify the returned record's organization explicitly.
- The master merge retains both CRM acceptance suites, enhanced toolbar hydration handling, and the existing normalized phone action in the contact profile.

## Runtime evidence

`docs/qa/crm-contacts/check-workspace.groovy` runs only with `crm.qa.disposable=true`, before HTTP starts, on the disposable PostgreSQL database. It uses a separate JDBC connection for durability assertions.

A temporary database constraint rejects a Partner profile after the service has created its Party, Person and email method. The regression asserts successes before and after that row, no failed-row Party/method residue, result counts, repeated retry, corrected retry, and an independent organization's unchanged state. The constraint and captured fixture identities are removed in `finally`.

With the shared email validator but the original batch transaction, the same regression failed: the committed party count remained **3**, exactly the count before the mixed batch, and the import returned a rollback error. With isolated row saves it passes, including exact cleanup with zero fixture parties remaining.

Local verification also runs Activities and Campaigns service checks, template parsing, report date checks and repository guards. GitHub acceptance is the authoritative check for the merged head and both browser surfaces.

No production data or existing preview container was changed. No merge or deployment is included in this repair.

## Later Activities browser failure

[Run 47554976424](https://github.com/amalnathkp13-boop/zenith-erp/actions/runs/47554976424) passed the contact durability regression, other CRM service suites, insights browser and Follow-ups browser checks. Its dashboard report suite then exposed an Activities rendering error: iterating a Map's keys under the runtime FreeMarker wrapper also enumerated Bean methods, which could not be rendered as hidden filter strings. The failure screenshot showed the template error and an open drawer without keyboard focus.

Activities now passes a materialized list of actual hidden filter entries to its template. A resource-facade render regression verifies hidden dashboard filters, HTML escaping, and the empty state using the real Moqui wrapper. Drawer setup observes later DOM insertion and focuses its close link once present, preserving keyboard behavior in both shells; its asset URL is cache-busted. Browser focus and Escape assertions remain unchanged.

[Run 47555829140](https://github.com/amalnathkp13-boop/zenith-erp/actions/runs/47555829140) then passed the Activities focus and Escape assertions. It exposed a browser-test navigation race: drawer absence occurs before the replacement document has rendered its filter form. The test now waits for the destination activity-type control before selecting it; the keyboard and filter assertions remain unchanged.

[Run 47556374285](https://github.com/amalnathkp13-boop/zenith-erp/actions/runs/47556374285) passed Activities drill-downs, filtered exports, drawer keyboard interaction, empty state and agenda checks on `/apps`. Its next quick-action assertion expected the old `Schedule Activity` capitalization; the screenshot and source both show the correctly opened `Schedule activity` dialog. The assertion now uses that source-defined title and retains visible controls/submit requirements.

## Shared smoke compatibility and saved errors

[Run 47557043560](https://github.com/amalnathkp13-boop/zenith-erp/actions/runs/47557043560) passed all CRM service, insights, Follow-ups and dashboard browser suites on both surfaces. Its general smoke then found stale Activities metric and campaign-builder selectors, an obsolete test that scheduled past-due work, and two real screen errors.

Campaign source visibility used an unsupported two-argument condition-factory overload; it now supplies the verified equality operator. All three workspace scripts now handle saved ordinary String messages alongside mapped and validation messages, preserving escaped text instead of throwing on `.message` for a String. Actual script/template regressions cover these paths.

General smoke now verifies the current four Activities summary cards and All-time indication, native campaign selection, client tracking preview and saved URL/copy controls. Activity interaction explicitly verifies a rejected past schedule renders its message, then creates exactly one future activity, finds it in Upcoming, and persists completion/outcome/notes through the workspace form. Overdue filtering remains covered by the dashboard fixture/browser suite.

[Run 47558965434](https://github.com/amalnathkp13-boop/zenith-erp/actions/runs/47558965434) passed the new runtime regressions, then reproduced the independently diagnosed Follow-ups picker race (`Meeting held` selected while expecting `Reached`, before Notes interaction). This branch includes the existing test-only picker readiness fix: scope through `aria-controls`, wait for opening/positioning and the intended option's pointer hit target, then click it. Immediate outcome and rapid Notes assertions remain intact; failure diagnostics retain pointer targets.
