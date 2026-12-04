# Dharani inventory reports — batch 1

Selected from the end of the folder's ascending name list, in this order:

| Report | Finding and resolution |
| --- | --- |
| INV-TRS-012 (Blocked) | The report explicitly identifies missing facility master configuration, not a software defect. Two local synthetic warehouses with different state codes, checksum-valid format-only GSTIN fixtures and the existing GST 18 slab unblock the test. Shipping links one unissued internal invoice; shipping/receipt retries do not duplicate stock or invoice lines. |
| INV-TRX-006 | Blocked by missing serial tracking in product creation. Once enabled, existing transfer services reject duplicate picks, already-picked identities, another product's serial, another warehouse's serial and nonexistent serials. |
| INV-TRX-005 | Add Enable Serial Tracking to Additional Info in New Product, validate the option and persist it. Default remains No. Selecting two source serials derives quantity two even if a caller supplies another quantity. |

Only the shared creation template and its create transition change application behavior. Existing edit, serial registration, transfer, tenant/write guards, stock ledger and GST services are reused. No schema, tax calculation, deployment or production configuration changes.

## Review follow-up — 3 December 2026

New serial-tracked products reject positive Opening Stock before any product, barcode or asset write; receive those units with serial identities instead. Serial tracking also rejects Service products, matching serial registration's existing physical/digital restriction. Zero/blank opening stock and ordinary non-serial product creation remain available.

Run `check-create-guards.groovy` from the repository root with the runtime's Groovy and groovy-xml jars. It exercises the actual transition's validation script and pre-write guards without database writes, including fractional opening stock, service products, invalid options and unchanged defaults.

The compiled create transition also passed eight rollback-only checks on the isolated local QA database: positive/fractional serial opening stock and serial Service products reject before writes; physical/digital serial products with zero/blank stock and ordinary product creation still succeed. Product, barcode and asset counts are unchanged after each rollback. Both localhost shells show the serial-opening-stock error; Quasar also shows the Service-type rejection. No new preview records were retained.

The first follow-up CI run reached an unrelated CRM filter click during Quasar hydration. Its regression driver now re-resolves a visible, stable control with Puppeteer's locator instead of clicking a saved element handle. The filter, export and isolation assertions are unchanged.

Fixture audit: `Fixture.java` and `verify.cjs` contain only explicit synthetic POS_QA_A/POS_QA_B and DH1 identifiers. Passwords and usernames are required environment inputs; no credentials are embedded. Database work is offline, checks the existing QA organizations, and scopes updates/cleanup to captured synthetic records. These opt-in scripts are not application startup or production fixtures.

## Local verification — 2 December 2026

- Browser-created products on native and Quasar shells: serial Yes, default No, and batch Yes; settings survive reload. Invalid serial setting is rejected without creating a product.
- Three serial identities registered through the application; a local offline fixture links exactly three source units to these identities. Registration alone does not post stock.
- Two selected identities persist once with quantity two. All five invalid serial cases are rejected on both shells with the saved line unchanged; fractional serial quantities are rejected.
- One interstate ship and receipt succeed. Replays through both shells are rejected. Database checks confirm one source unit remains, two arrive, one ship/receipt history event per identity, and asset balances agree with their movement ledger.
- The linked unissued invoice retains its ID and single item. Taxable amount is 200 and IGST is 36 at the configured 18% test slab.
- A separate same-state draft holds the remaining source identity for review without shipping or generating an invoice.
- Final read-only previews checked both shells at 1440px and 390px; an additional Quasar check covers 960px. Screenshots and generated IDs remain in the local output directory.
- Four repository guards, POS clock check, 13 clean-workspace tests, JavaScript syntax and whitespace checks pass.
- The exact-ID cleanup was rehearsed against an offline copy of the local database: captured products and transfers were removed with zero residue. The live review fixtures remain available.

These are local synthetic checks, not a government GSTIN lookup or external e-way bill issuance. INV-TRS-012 remains an environment setup requirement for the reporter's tenant; no real facility was edited.

## Reproduce

Use an isolated local H2 Moqui runtime with the existing POS_QA_A/POS_QA_B synthetic organizations and a writer in POS_QA_A. Set:

- DHARANI_QA_RUNTIME: absolute Moqui runtime root (contains runtime/db/h2/saas-local.mv.db).
- DHARANI_QA_OUT: absolute directory for the manifest and screenshots.
- DHARANI_QA_DB_USER / DHARANI_QA_DB_PASSWORD: local database credentials.
- DHARANI_QA_BASE: loopback application URL (defaults to http://127.0.0.1:18085).
- DHARANI_QA_USER / DHARANI_QA_PASSWORD / DHARANI_QA_ORG: local test account; organization must be POS_QA_A.
- NODE_PATH: directory containing Playwright; BROWSER_CHANNEL optionally selects the installed browser.

With the server stopped, run Fixture.java with the existing H2 driver on the classpath and argument seed. Start the application, then run:

```text
node docs/qa/dharani-batch-1/verify.cjs create
```

Stop the server; run Fixture.java stock. Restart, then run:

```text
node docs/qa/dharani-batch-1/verify.cjs transfer
```

Stop the server; run Fixture.java audit. Restart, then run verify.cjs review for final read-only desktop/mobile screenshots. Start from an empty output directory and unused DH1 fixture IDs; creation is intentionally not replayed over an existing run.

The H2 helper runs offline only, uses the captured product/transfer/invoice IDs, and never changes the shared QA accounts or organizations. Preview data is intentionally retained locally while the user reviews it. After review, stop the server and run Fixture.java purge, which validates ownership and the unissued invoice before removing this batch's exact fixtures; restart to clear entity caches. Do not import fixtures into a customer tenant.

## Publication

One draft PR to upstream master from the fork's fix/dharani-inventory-batch-1 branch. Keep draft until the user explicitly approves opening. No merge or deployment.
