# Purchase audit regression checks

One check, or a small group, for each bug fixed by the Purchase audit. The number at the start of a check name is the bug
number used in the issue and pull request. Every check failed on the code before its fix.

Use a disposable database with made-up data only, never production or an existing customer database.

- `verify.groovy`: service checks. Each case runs in its own transaction and is rolled back, except the last one
  (number 10), which commits two real requests at the same time and retires its product afterwards. It needs the
  `docs/qa/purchase-vendor-bills/fixture.xml` records and the user `purchase.pricing.qa`. Set
  `-Dpurchase.workspace.qa.disposable=true`. `-Dpurchase.audit.case=<text>` runs only the cases whose name contains the text.
- `verify-ui.cjs`: browser checks against a running disposable localhost shop with the same records. Set
  `PURCHASE_QA_URL`, `PURCHASE_QA_SHELL` to `apps` (default) or `qapps`, and `PURCHASE_QA_CHROME` if Playwright has no
  browser of its own.

Seed records are loaded in a new shop. An existing database needs
`docs/infra/db-migrations/2026-12-31-purchase-audit-access.sql` (bugs 2 and 19).
