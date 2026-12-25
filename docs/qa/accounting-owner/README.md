# Owner Accounting workspace

Accounting has seven visible sections: Overview; Receipts & Payments; Cash, Bank & UPI; Customer Dues; Supplier Dues; Expenses; Reports. The other Accounting screen declarations use `menu-include="false"`. Their files, routes, services and existing data remain available. Restoring a section later means enabling its screen menu entry and adding it back to the two shell navigation lists. Hiding is not an authorization rule.

## Money entry

- Customer receipts and supplier payments record money already received or paid. They never invoke a payment gateway or move money externally.
- Choose a business-owned customer/supplier, amount, date, method and cash/bank account. The form assigns amounts in the displayed bill order, with the earliest due dates first; users can edit that split. An explicit checkbox is required to retain any remainder as an advance.
- Payments use native delivered `Payment` records and native invoice applications. Partial payments update native unpaid totals. Advances retain a native unapplied balance and are visible with their references in the payment list. Applying an existing advance later remains an accountant workflow.
- Native `FinancialAccount` balances hold the cashbook amounts. Immutable `OwnerMoneyRecord` rows hold operation metadata and an organization-scoped retry key. Saving the same request again cannot create another entry.
- Opening balances, transfers and paid expenses use native financial-account services. These new account types require an accountant's GL mappings for full financial posting. Cashbook categories do not establish GST or tax treatment.
- A payment's native lifecycle owns its GL posting and invoice application cleanup. The owner cashbook movement deliberately does not also post GL. An entity lifecycle hook mirrors later void/undeliver changes into this subledger without a second GL entry, and protects the recorded amount, parties, instrument, currency, date and account linkage from edits. Corrections use the existing native void/payment workflow, followed by a corrected entry.
- Legacy invoices whose stored paid totals disagree with native applications are blocked for additional application, with a reconciliation message. This change does not rewrite historical receipts or renumber invoices.

## Read behavior

- Financial reads are fetched without browser caching. Account ownership, counterparty ownership, invoice direction, organization and currency are checked on the server. A scoped query with a primary key is followed by explicit ownership assertions because Moqui `one()` can trim non-PK conditions.
- Cashbook totals cover tracked accounts and the selected dates. They are not a replacement for every historical payment record in other modules. Dues show current outstanding bills; the date filter is hidden on those two pages.
- Overview compares real received/paid totals for the last seven active days in the chosen range. There is no generated trend or sample financial amount.
- Reports show cash movement, CSV exports and native posted profit for an owned financial period. Missing periods, an incomplete native statement class hierarchy, or a missing/mismatched ledger currency show a setup/unavailable state. No demonstration profit is substituted.
- Lists currently use client filtering and 20-row pagination after an organization-scoped read. A very large historical cashbook may need server pagination in a later performance pass.

## UI craft

The Unslop direction is **calm, precise, approachable**, rooted in bills and the cashbook. The existing ideaERP blue and shared shell are preserved.

1. Spacing uses a four-pixel rhythm, aligned controls, consistent table cells and a fluid content area.
2. Neutral surfaces, three text roles and one accent replace decorative emphasis.
3. Existing Material icons are used sparingly, with money-in/out direction cues.
4. Page descriptions and action labels explain daily bookkeeping; optional references/notes are collapsed.
5. Headings use lighter weights, and currency figures use one two-decimal format and tabular digits.
6. The overview uses a cash-flow comparison and compact follow-ups. Phone tables become labeled record cards.
7. Forms keep their save/cancel area visible while the fields scroll, with focus outlines, labels, retry errors and disabled saves in flight.
8. The only chart uses actual cashbook amounts. No generated illustrations or fabricated business figures were added.
9. Motion is limited to short control color feedback, with reduced-motion support.

Craft guidance attribution: **Unslop by Damir Sokolovsky (@heydamir), CC BY 4.0**, [skill source](https://heydamir.design/unslop). Better Design guidance could not be loaded because the connected tool's query quota was exhausted; no Better Design approval is claimed.

## Verification

Use the existing CI staging image and isolation seed in a **separate disposable** Docker Compose project, bound only to `127.0.0.1:18088`. Overlay this branch's components, load the component seed data, and enable the existing `-Dpos.qa.disposable=true` test guard. No live tenant or customer data is used.

`Qa.xml` is a test helper, not an installed component. Copy it only into that disposable container as `runtime/component/zenith-erp-accounting/screen/zenith/accounting/Accounting/OwnerQa.xml`. It requires the disposable JVM flag, platform ADMIN, and `CITEST_ORG_A`. It creates uniquely prefixed synthetic parties, invoices and owned/foreign accounts for the checks. Never install this helper in production.

The whole-repository seed loader emits existing country-configuration/entity-file warnings. The required CI organizations, owner account types and empty owner metadata table were checked separately; those unrelated seed issues were not changed here. Wait for the Login page to respond before running the browser suites.

After the isolated runtime is ready:

```sh
# Run from the repository with Playwright available through NODE_PATH or the local runtime.
node docs/qa/accounting-owner/verify-runtime.cjs
# Against ideaerp-accounting-qa-db-1 only:
docker exec -i ideaerp-accounting-qa-db-1 psql -U moqui -d moqui -v ON_ERROR_STOP=1 < docs/qa/accounting-owner/seed-access.sql
node docs/qa/accounting-owner/verify-access.cjs
```

The runtime script refuses a URL other than `http://localhost:18088` and makes ground-truth database assertions against the named disposable database container. It checks native applications, unpaid balances, cash/bank balances, retries, advances, invalid inputs, CSRF, reversal, both app surfaces, form saving, CSV download, filtering and phone overflow. The access script exercises an accountant, an auditor, and login with an initially missing organization preference.

Evidence is under `evidence/`. The default raw test output directory is `/tmp/ideaerp-accounting-qa`; storage state and failure logs are never copied into the repository. After verification, destroy **only** the `ideaerp-accounting-qa` compose project and its disposable storage. The existing user preview stack must remain running.

Local coverage uses installed Chrome and Playwright WebKit, including a 390px viewport. It does not establish real iPhone/Android device certification, native Safari WebDriver, Firefox or Edge coverage. A fully configured accountant GL should still be reviewed by a maintainer before merging. No deployment is performed.
