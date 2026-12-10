# Payroll workspace verification

The middle-content workspace follows `ZcERP_Payroll_Updated.html`. Its CSS is scoped to `#zenithPayrollWorkspace`; it does not replace the application sidebar, header or module navigation. Neutral surfaces and icons use the shared app theme for primary actions and selection. Both HTML and Quasar render the same workspace.

Each existing top-level submodule owns its workflow: salary structures, CTC, declarations, advances, statutory compliance, EPF and ESI have dedicated content without repeated inner navigation. Payroll Runs contains the overview, run preparation/results/history, employee profiles/monthly inputs, and department cost/audit views. The overview contains summaries rather than another run-history table or workflow. CSVs live beside their source data; the reports view does not repeat the register and advance tables. Cross-submodule links open the corresponding top-level screen and preserve the selected period.

## Data and workflow

- Existing HR employees, salary structures, payroll runs, payslips, advances, declarations and organization contribution configurations remain the canonical records.
- HR `agreedSalary` / `agreedSalaryType` and `workShopId` are the canonical pay agreement and shop assignment. Monthly pay uses that agreement, with existing `ctcAnnual / 12` only as a legacy fallback when no monthly agreement exists. Daily agreements retain their daily rate and use run working days minus LOP. Payroll edits write these same HR fields, validate the selected shop against its organization, and preserve annual CTC. No payroll-only gross/location columns are added. Payment verification, monthly adjustments and preparation checks remain separate Payroll records.
- Draft → Calculated → Review → Approved → Paid is enforced on the server. All four preparation checks and validation must pass before calculation or review. A change after review recalculates the run and requires another review. A different payroll user approves a new advance or run. Approved results preserve names, components, configuration and advance allocations in an immutable snapshot.
- Payout recording changes the internal payroll ledger; it does **not** initiate a bank transfer. Held payslips remain approved/unpaid and do not recover advances. Recovery uses the captured, capped allocation and is idempotent. A changed advance balance blocks payout. Publishing records internal release and does not send email.
- Reports, CSVs, payslips and the balanced accrual-journal preview use the selected regular run snapshot, or clearly labelled estimates when no calculated snapshot exists. CSVs are reference exports; journal preview does not post to Accounting. Advance balances are current. The audit view exports the latest 1,000 recorded events.
- TDS and PT are manual monthly inputs. Separate off-cycle bonus/withholding inputs avoid repeating regular salary and loan recovery. PF uses basic plus DA, contribution ceilings and configured percentages. ESI coverage above its configured fixed-gross ceiling is a blocking review issue. The CTC calculator is an estimate using the selected salary structure’s HRA percentage and organization contribution rates.
- Legacy runs keep their original detail workflow. Legacy process/finalize/payout/calculation services reject workspace runs, so they cannot bypass review or salary holds. A finalized HR salary blocks another regular payroll for the same employee/month.
- Organization membership is resolved from the authenticated user. Each record ID is checked against its stored organization, including primary-key lookups. Writes also require an unchanged active organization and appropriate Payroll write/page permissions. Narrow roles receive only their assigned sections and register fields, not the entire payroll dataset.

## Disposable localhost setup

Use a fresh Moqui/PostgreSQL stack based on `docs/infra/ci/docker-compose.staging.yml` with `zetaerp-moqui:clean-staging`, all current components, repository runtime classes and normal CI framework patches. Keep the HTTP process stopped until seed loading completes. Bind HTTP to loopback only, configure the matching webapp HTTP port, and set `-Dpayroll.qa.disposable=true`. Run the usual `seed,seed-initial,demo` loader so the new `PrReview` and `SaPending` seed statuses exist before starting HTTP.

Copy `fixture.xml` to `runtime/component/zenith-erp-payroll/PayrollWorkspaceQaFixture.xml` and `qa-screen.xml` to `runtime/component/zenith-erp-payroll/screen/zenith/payroll/Payroll/PayrollWorkspaceQa.xml`. These QA files are **not** installed in the application component by this change. The helper refuses access unless the disposable JVM property is enabled and the caller is a platform administrator.

Sign into the disposable stack as the standard Moqui demo administrator and POST with its session token to `/apps/zenith/payroll/PayrollWorkspaceQa/initialize`. This installs synthetic company/employee records and enables the isolated demo accounts by copying the public Moqui demo password hash. Use organization `PAY_QA_A`, username `payroll.workspace.qa`, public demo password `moqui`. No real bank, PAN, Aadhaar or UAN identifiers are included. The two contribution configurations are sample data, not a legal rate update.

`initializeRoles` creates two additional synthetic roles using the application's normal role service: CTC-only and EPF-register-only. `cleanupRegression` removes only the synthetic 2088 regression records in `PAY_QA_A`, preserving the preview history. Never install this helper in a production runtime.

## Checks

Run the dependency-free content/navigation regression check with `node docs/qa/payroll-workspace/verify-navigation.cjs`. It covers dedicated screens, effective period filters, one run history/create action, retained monthly inputs/audit access, cross-submodule period links, and CTC-only/EPF-only views.

```powershell
python docs/qa/payroll-workspace/verify-runtime.py http://127.0.0.1:18130
```

The driver checks persisted forms; CTC; declarations; advances; numeric validation; read-only access; CTC-only and EPF-only data boundaries; cross-organization record rejection; stale organization rejection; duplicate runs; all run stages; stale-review recalculation; locked snapshots; held recovery; repeated payout/publishing; off-cycle withholding; draft reset; and balanced totals. It cleans up its synthetic regression records on successful completion.

Run `verify-calculations.groovy` with the Moqui runtime's Groovy classpath, passing the path to `PayrollWorkspaceServices.xml`. It compiles the actual inline service scripts and exercises component sums, LOP, contribution splits, wage ceilings, pending/future/capped advances, holds, off-cycle withholding, future joiners and working-day validation.

Also run the four repository guards (`lint-css-comments.sh`, `lint-party-picker.sh`, `lint-cross-module-transitions.sh`, `lint-form-dom-collisions.sh`), JavaScript syntax checking, XML parsing and `git diff --check`. Browser verification should cover saves, section navigation, contextual CSV downloads, payslip printing and responsive table scrolling on both `/apps` and `/qapps`. Screenshots must contain synthetic records only.
