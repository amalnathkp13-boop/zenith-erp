# Purchase audit regression checks

One check, or a small group, for each bug fixed by the Purchase audit. The number at the start of a check name is the bug
number used in the issue and pull request. Names that start with `bill choice` check the GST answer on a supplier bill:
included, added on top, no GST, mixed rates, discount, rounding, paying in full, stock cost and old bills. The checks for the bugs failed on the code before the fix. A few checks guard
behaviour that already worked, such as refusing a payment above the balance.

Use a disposable database with made-up data only, never production or an existing customer database.

- `verify.groovy`: service checks. Each case runs in its own transaction and is rolled back, except four.
  Three of them (two for 09, one for 10) run two threads at the same time. Two of those save real records and retire their products
  afterwards. The fourth, at the end, saves a payment in Accounting and a supplier bill at the same moment. It leaves a cash account, a
  payment and a draft bill, and only PostgreSQL can show the lock conflict it guards against. The script needs the
  `docs/qa/purchase-vendor-bills/fixture.xml` records and the user `purchase.pricing.qa`. Set
  `-Dpurchase.workspace.qa.disposable=true`. `-Dpurchase.audit.case=<text>` runs only the cases whose name contains the text.
- `verify-ui.cjs`: browser checks against a running disposable localhost shop with the same records and a stock location for
  `PP_QA_A` (`docs/qa/purchase-invoice-workspace/verify.groovy` creates one). Set
  `PURCHASE_QA_URL`, `PURCHASE_QA_SHELL` to `apps` (default) or `qapps`, and `PURCHASE_QA_CHROME` if Playwright has no
  browser of its own.

Seed records are loaded in a new shop. An existing database needs
`docs/infra/db-migrations/2026-12-31-purchase-audit-access.sql` (bugs 2 and 19).
