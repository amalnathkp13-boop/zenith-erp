# INV-INT-005 — Sales Order supply state

The reported Add Item failure occurs before stock reservation: the India tax engine
receives neither state code and returns its low-level required-field errors.

Sales now resolves an absent seller state from existing India registration data or
a single current primary India address, after the existing explicit/configured-state
precedence. Address Geo IDs are converted to GST state codes using the installed
state masters, including diacritics in names such as Tamil Nādu. No master data is
written. An invalid explicit state or conflicting primary states require setup
correction rather than guessing a jurisdiction.

The Sales order, direct invoice and draft invoice paths resolve the customer
registration/address before applying the existing seller-state fallback. If a
customer has neither a GST registration nor a current primary India address,
this preserves the existing walk-in default. Whether to warn or require the
operator to select a place of supply in that case remains an owner decision.

Sales documents opt into address lookup and its validation. POS, KOT, offline
sync and purchase calls keep their existing tax inputs and behavior. The
zero-rated export/SEZ calculation does not depend on primary buyer addresses.
An open, unbilled Sales Order can be reclassified on a later reconciliation when
its address is corrected. Issued invoices are outside that reconciliation.

## Local integration regression

`check-supply-states.groovy` runs against an **offline disposable copy** named
`sales-state-qa`, with the existing synthetic POS QA fixtures from
`docs/qa/pos-runtime/fixture.xml`. It refuses an administrator account and checks
the database name before any scenario writes. Each scenario rolls back; business
record counts must match the initial counts. It does not run against a live tenant.

Prerequisites:

1. Overlay the candidate component code into a disposable Moqui runtime, including
   current Sales entity extensions and invoice conversion services.
2. Configure `runtime/conf/SalesStateQaConf.xml` to use the existing local H2 copy
   `runtime/db/h2/sales-state-qa`, with scheduled jobs, SMTP and external integrations
   disabled. Stop its web server before running the offline check.
3. Set `REVIEW_QA_RUNTIME` to the Moqui installation directory and
   `REVIEW_QA_PASSWORD` to the synthetic fixture account password through the
   environment. Do not put credentials in a command, document or commit.
4. Run with the runtime's JDK and libraries:

```text
java -Dh2.bindAddress=127.0.0.1 -Dsales.qa.disposable=true \
  -cp "WEB-INF/classes;WEB-INF/lib/*;execlib/*" groovy.ui.GroovyMain \
  <candidate>/docs/qa/sales-runtime/check-supply-states.groovy
```

Use `:` instead of `;` for the classpath on Linux. Expected exit code: **0**.

Coverage includes seller and customer address fallback, intra/interstate GST,
expired and conflicting addresses, explicit-state precedence, invalid/missing
setup, existing registration/configuration, foreign-organization rejection,
composition, inclusive pricing, and unchanged Purchase GST calculation. The
interstate case asserts the order, direct invoice, added draft item and refreshed
draft agree on IGST. It also exercises conflicting buyer addresses for SEZ and
checks that shared non-document calculations ignore unrelated address data.

The application flow exercises the actual tax service, native order item creation,
compiled Convert to Invoice action, invoice finalization, native shipment and
conversion retries. With the report's quantities:

| Stage | Physical quantity | Available quantity |
|---|---:|---:|
| Initial | 55 | 55 |
| Order reserves 4 | 55 | 51 |
| Application invoice finalized, conversion retried | 55 | 51 |
| Shipment issued, conversion retried | 51 | 51 |

Physical stock is issued by shipment in this Sales Order flow. POS billing is a
separate immediate issue path; its regression checks must still show 1,000 → 980
after selling 20 and no second deduction on synchronization/retry.

Native shipment packing can create its own invoice when the order has not yet
been billed. The application conversion test above deliberately verifies the
application invoice before dispatch; it does not certify that separate native
automatic-invoice tax path.
