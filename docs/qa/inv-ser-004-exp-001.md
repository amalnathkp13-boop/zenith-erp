# Unblocking INV-SER-004 / INV-EXP-001

These reports were blocked tests, not demonstrated additional stock failures.
Current master `8f15df2a` already trims outer serial spaces and rejects blanks and
duplicates. The expiry report lacked lots at the exact risk boundaries.

## Changes

- Serial regression: submit empty, spaces-only and tab/space native values; then
  submit a padded valid serial and verify the stored trimmed identity, one Register
  audit, and rejection of its padded duplicate.
- Expiry regression: create disposable D−1, D, D+7, D+8, D+30 and D+31 lots, with D
  calculated in the audit user's time zone. Check CSV calendar days and the rendered
  status on both `/apps` and `/qapps`. Existing exact-ID cleanup also captures these lots.

| Expiry relative to D | Expected status |
| --- | --- |
| D−1 | Expired |
| D | Critical |
| D+7 | Critical |
| D+8 | Warning |
| D+30 | Warning |
| D+31 | OK |

## Manual retest

1. On a disposable tenant, register ` QA-S011 ` for a serial-only product and verify
   the identity is stored as `QA-S011`. Blank/whitespace-only and duplicate retries
   must not add identities, history or physical stock.
2. Create six disposable lots using the dates above relative to the tester's current
   day. Use the All expiry dates view, including expired lots.
3. Verify each row's expiry date, days remaining and status against the table, on
   both surfaces. Repeat with an expiry-today lot near a time-zone day boundary.
4. Remove only the captured disposable fixture IDs when finished.

## Local evidence (2026-12-08)

On an isolated H2 runtime, serial trimming, padded duplicate rejection and a
whitespace-only rejection passed. Six dynamic expiry fixtures returned exact days
`[-1,0,7,8,30,31]`; all six labels rendered on both surfaces. These tests do not
change live lots, customer stock, or pending browser bills.

Both modified Node files pass `node --check`. The complete PostgreSQL/Docker suites
were not run here. For that environment import each suite's existing disposable
seed, set its documented local URL/database variables and private `SMOKE_PASS`,
then run `serial-tracking-regression.mjs` and `expiry-risk-regression.mjs` separately.
