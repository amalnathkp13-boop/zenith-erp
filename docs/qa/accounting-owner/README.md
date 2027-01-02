# Owner Accounting workspace

Accounting has seven visible sections: Overview; Receipts & Payments; Cash, Bank & UPI; Customer Dues; Supplier Dues; Expenses; Reports. The other Accounting screen declarations use `menu-include="false"`. Their files, routes, services and existing data remain available. Restoring a section later means enabling its screen menu entry and adding it back to the two shell navigation lists. Hiding is not an authorization rule.

## Money entry

- Customer receipts and supplier payments record money already received or paid. They never invoke a payment gateway or move money externally.
- Choose a business-owned customer/supplier, amount, date and cash/bank account. A bank account also asks UPI or bank transfer; a cash account always means cash. The form assigns amounts in the displayed bill order, with the earliest due dates first; users can edit that split. When the amount is more than the open bills, a checkbox naming the extra money appears and must be ticked to keep it as an advance. Forms show account names only; account balances are sent only to the Cash, Bank & UPI page. A received bill that the user has no permission to approve is shown but cannot be paid.
- Payments use native delivered `Payment` records and native invoice applications. Partial payments update native unpaid totals. Advances retain a native unapplied balance and are visible with their references in the payment list. Applying an existing advance later remains an accountant workflow.
- Native `FinancialAccount` balances hold the cashbook amounts. Immutable `OwnerMoneyRecord` rows hold operation metadata and an organization-scoped retry key. Saving the same request again cannot create another entry.
- Opening balances, transfers and paid expenses create native financial-account transaction entities and recalculate native balances under account locks. They are cashbook-only and deliberately avoid the generic financial-transaction GL-posting SECA; they do not create unposted/error-journal noise. Cashbook categories do not establish GST or tax treatment.
- A payment's native lifecycle owns its GL posting and invoice application cleanup. The native create service already performs the delivered-status update internally. For organizations with accounting preferences, the owner save verifies that the resulting payment/application journals are posted, use the correct currency, have mapped accounts and balance; an incomplete mapping rolls back the entire save instead of leaving a successful cashbook entry with unposted GL. The owner cashbook movement deliberately does not also post GL. An entity lifecycle hook mirrors later void/undeliver changes into this subledger without a second GL entry, and protects the recorded amount, parties, instrument, currency, date and account linkage from edits. Only Merge Contacts may move a payment to the contact that is kept; the list then shows that contact. Corrections use the existing native void/payment workflow, followed by a corrected entry.
- A Sales bill keeps its own total, with GST and round-off. `component/zenith-erp-sales/service/SalesBill.secas.xml` gives that total, the payments recorded on the Sales page and the credit notes to the native invoice service, as `PurchaseBill.secas.xml` already does for supplier bills. Before this, any bill with GST, round-off or an earlier part payment was refused. Drafts, POS bills and bills with a full discount are left alone, so a full-discount bill is issued as before and can still be cancelled.
- Customer Dues lists debit notes, and takes off credit notes made by hand, so it asks for the same amount as the Sales page. A save is checked against the same amount. It uses up such a credit note first, as the Sales page does, so the bill and the note both close. A till bill takes no part of a credit note here, because POS settles its own bills.
- **Undo** on a list row takes back a wrong entry. The entry stays, marked as reversed, and an opposite entry with the same date is added. A receipt or supplier payment is voided natively, so its bills open again and a ledger posting is reversed. A bill that was changed after it was paid then asks for its new amount. When no other money is left on the bill, a credit note made by hand is free again, so the note and the bill can still be cancelled. A supplier bill that was Received before the payment stays Approved after Undo, so Purchase no longer lets anyone edit or cancel it. An account can be undone only while its opening balance is its one entry. A closed month, another business and a second click change nothing. A till bill stays as it is when a receipt for its debit note is undone. Undo can take an account below zero without a warning, because a wrong entry must always be possible to take back.
- A form sends the business that it shows. A save from an older tab is refused when the user has switched to another business since.
- **Rollback:** once a shop has collected a Sales bill in Accounting, keep `SalesBill.secas.xml` in place even if the rest of this change is taken back. Without it, a later cancel of that bill or a void of its payment stores the amount before GST as the issued total.
- An invoice whose stored paid total still disagrees with its payments is blocked, with a reconciliation message. So is a debit note of such a bill while a credit note made by hand is open on it. Undo never changes such a total. This change does not rewrite historical receipts or renumber invoices.

## Read behavior

- Financial reads are fetched without browser caching. Account ownership, counterparty ownership, invoice direction, organization and currency are checked on the server. A scoped query with a primary key is followed by explicit ownership assertions because Moqui `one()` can trim non-PK conditions.
- Cashbook totals cover tracked accounts and the selected dates. They are not a replacement for every historical payment record in other modules. Dues show current outstanding bills; the date filter is hidden on those two pages.
- Overview compares real received/paid totals for the chosen dates: by day up to a month, by week up to three months, by month beyond that. There is no generated trend or sample financial amount.
- Overview and Reports calculate operating profit automatically from transactions for the selected dates. Overview opens on today, the other pages on the current month; the choice stays in the address (`dateMode`, `dashDate`, `dashDateTo`), like the other dashboards. No financial period, chart of accounts or GL mapping is required for this owner view. Both screens refresh every 60 seconds while visible and idle; money saves also refresh the current view. Reports show the calculation and a CSV export.
- Lists currently use client filtering and 20-row pagination after an organization-scoped read. A very large historical cashbook may need server pagination in a later performance pass.

## Who can record money

Money entry is on for every shop, new and existing. Nobody has to ask support. `GetCashbookPolicy.groovy` decides, for Accounting and for Direct Purchase:

| `CompanySettings` key `OWNER_CASHBOOK_ENABLED` | The shop keeps a general ledger | Money entry |
| --- | --- | --- |
| nothing saved | no | on |
| nothing saved | yes | off, and the page says why |
| `Y` | either | on |
| `N`, or anything else | either | off, and the page says why |

- A platform administrator changes it for one shop in SaaS Admin, Tenant Detail, **Money entry**. Each change made there is written to the tenant's audit log. This needs exactly one `SaasTenant` row for the shop. A shop without one, or with two, has no switch in the app. Module role and plan access still apply.
- A custom role that holds only Accounting pages can open them, but can neither load nor record money. The pages read and save through `Accounting/ownerData` and `Accounting/ownerSave`, and a custom role can hold pages only, so both requests are refused. Nothing is shown or saved. Master behaves the same. A user who also has a built-in role with Accounting is not affected.
- A shop that keeps a general ledger (it has a `PartyAcctgPreference`) stays off because openings, expenses and transfers are cashbook-only, so its ledger and its cashbook would show different money. Check its payment and instrument mappings first, then enable it. A mapping gap fails the whole save. This change does not overwrite a chart or provision ledger mappings.
- `docs/infra/sql/20261225-owner-cashbook-types.sql` is no longer a must: the two account types are added with the first account when they are missing. Running it is still safe.
- Paying a received supplier bill also approves it, which needs the `INVOICE_APPROVE` permission. `docs/infra/db-migrations/2026-12-31-purchase-audit-access.sql` gives it to shop owners on an existing database. Without it the form says that the bill is not approved yet.

Every money write checks the organization's native fiscal periods (including native parent-period scope) and rejects a closed posting date before writing. Completed POS credit balances appear in customer dues once; their linked invoices are excluded and collection stays in the existing POS credit workflow. Reports link to read-only native-payment and POS-tender histories with separate CSV/XLSX exports; the lists are not additive.

## Automatic operating profit

The calculation is net sales after discounts and returns, excluding GST, less the cost of sold goods, recorded operating expenses and stock wastage. It is an operational report, not a replacement for a statutory financial statement. This treatment follows the distinction between sold inventory costs and purchases in [IAS 2](https://www.ifrs.org/issued-standards/list-of-standards/ias-2-inventories/) and the exclusion of taxes collected for others from revenue described in [IFRS revenue guidance](https://www.ifrs.org/content/dam/ifrs/supporting-implementation/smes/2025-modules/module-23.pdf). No compliance certification is claimed.

- Completed POS sales and issued Sales invoices count once. Linked POS invoices are excluded, including links from voided POS transactions. Drafts, voids, other organizations and other invoice currencies do not enter the total.
- New POS stock issues retain their unit cost in native `AssetDetail.unitCost`. Existing native invoice issuance snapshots are used where available. This does not change item codes, sale quantities, prices, totals, numbering, posting policy or existing invoice records.
- A cost snapshot must cover the sold quantity. Older sales or amended quantities without a matching snapshot use the shop's recorded weighted stock costs, then its product purchase price, and show **Estimated operating profit**. No MRP or assumed margin is used as a cost. Current product-cost changes can affect these estimates; they do not rewrite a matching sale snapshot.
- A missing physical item cost blocks the final profit total and names the affected items. The owner can enter the actual purchase cost through normal Products/Receiving; the view then updates automatically. There is no ledger setup. Services have no direct inventory cost; their recorded operating expenses still count.
- Completed POS returns reverse net revenue. Good-condition returns reverse the original cost, even when the original sale is outside the selected dates. Damaged/defective returns retain goods cost. Price-only credit/debit notes adjust revenue without inventing a stock return; credit-note results are labeled estimates.
- Operating expenses include active Accounting cashbook expenses, POS expenses and approved/part-approved/paid employee claims, dated by the actual expense date. A partial claim uses its approved proportion where line approval is absent. Eligible recoverable claim GST is excluded; otherwise the recorded gross cost is used. A reimbursement is not a second expense. Record each expense once across these entry paths.
- Opening balances, customer collections/advances, supplier payments and transfers do not create profit. Buying unsold stock is not immediately counted as sold goods cost. Stock wastage is shown separately.
- The reader is read-only and explicitly scopes parent records and stock/return ownership joins. It does not backfill old ledgers, alter issued bills, provision accounts, or start posting jobs. Large date ranges still read transaction lines in batches; no unbounded browser financial cache is introduced. POS amounts follow the shop's configured currency; this report performs no FX conversion.

## UI craft

The pages follow the CRM screens. `accounting-owner.css` repeats the CRM sizes and colours because `crm-ui.css` loads only inside CRM; change both together.

1. White page, hairline cards, 16px gaps, one date bar (Today, This Week, This Month, This Year, Custom). The Custom dates sit in a small box that has to be opened first.
2. Four number cards at most per row: label, figure, one line, coloured icon. On the overview each card opens its page.
3. Lists have a title, a record count, one search box, one filter and Export CSV. Phone lists show the same facts in two columns.
4. Forms use the CRM dialog size and field spacing; the save buttons stay visible while the fields scroll.
5. `/qapps` dark mode uses the shared theme colours. Money in is green and money out is amber, always with their names beside them.

## Verification

Use the existing CI staging image and isolation seed in a **separate disposable** Docker Compose project, bound only to `127.0.0.1:18088`. Overlay this branch's components, load the component seed data, and enable the existing `-Dpos.qa.disposable=true` test guard. No live tenant or customer data is used.

`verify-entry.cjs` covers money entry for a shop with nothing saved, a shop switched off, a ledger shop, the first account, real Sales bills (GST, round-off, part payments, changed bills, credit notes), supplier bills, Undo (also for a supplier payment, an advance and a ledger shop), merged contacts, a second business and the CSV names. It makes its own bills, so it can run again on the same database.

`Qa.xml` is a test helper, not an installed component. Copy it only into that disposable container as `runtime/component/zenith-erp-accounting/screen/zenith/accounting/Accounting/OwnerQa.xml`. It requires the disposable JVM flag, platform ADMIN, and `CITEST_ORG_A`. It creates uniquely prefixed synthetic parties, invoices and owned/foreign accounts for the checks. Never install this helper in production.

The whole-repository seed loader emits existing country-configuration/entity-file warnings. The required CI organizations, owner account types and empty owner metadata table were checked separately; those unrelated seed issues were not changed here. Wait for the Login page to respond before running the browser suites.

After the isolated runtime is ready:

```sh
# Run from the repository with Playwright available through NODE_PATH or the local runtime.
node docs/qa/accounting-owner/verify-runtime.cjs
node docs/qa/accounting-owner/verify-profit.cjs
# Against ideaerp-accounting-qa-db-1 only:
docker exec -i ideaerp-accounting-qa-db-1 psql -U moqui -d moqui -v ON_ERROR_STOP=1 < docs/qa/accounting-owner/seed-access.sql
node docs/qa/accounting-owner/verify-access.cjs
# Copy ReviewQa.xml into the same disposable screen directory, then run:
node docs/qa/accounting-owner/verify-review.cjs
# verify-review.cjs also runs this one. Run it alone while you work on money entry:
node docs/qa/accounting-owner/verify-entry.cjs
```

The runtime script refuses a URL other than `http://localhost:18088` and makes ground-truth database assertions against the named disposable database container. It checks native applications, unpaid balances, cash/bank balances, retries, advances, invalid inputs, CSRF, reversal, both app surfaces, form saving, CSV download, filtering and phone overflow. The access script exercises an accountant, an auditor, and login with an initially missing organization preference.

The synthetic profit fixture produces net sales 940, sold goods cost 600, approved/paid operating expenses 70 and stock loss 30, giving operating profit 240. Product cost changes leave matching snapshots unchanged. The initial profit run also succeeded with no fiscal period owned by the CI organization. Legacy description-only goods without a product show missing costs instead of failing the page.

`ProfitQa.xml` is another disposable-only helper at the same screen directory as `OwnerQa.xml`. It uses the fixed `PROFQA` prefix and the same platform ADMIN, synthetic organization and JVM guard. The profit suite checks sale-time costs, returns in a later month, damaged returns, GST/discount handling, linked-invoice deduplication, approved claims, wastage, missing-cost blocking and Chrome/WebKit layouts. Both helpers must remain outside deployed component files.

Evidence is under `evidence/`. The default raw test output directory is `/tmp/ideaerp-accounting-qa`; storage state and failure logs are never copied into the repository. After verification, destroy **only** the `ideaerp-accounting-qa` compose project and its disposable storage. The existing user preview stack must remain running.

Local coverage uses installed Chrome and Playwright WebKit, including a 390px viewport. It does not establish real iPhone/Android device certification, native Safari WebDriver, Firefox or Edge coverage. A maintainer should review the operational profit policy and POS cost snapshot change before merging. No deployment is performed.

## Review resolution for PR 645

The owner explicitly requested hiding all other submodules while retaining them for later use. That decision is preserved: seven visible Accounting sections, existing advanced routes retained. No general restoration of the compliance menus was made. Payment history is reachable from Reports.

`ReviewQa.xml` is disposable-only, with the same ADMIN, synthetic-organization and JVM guard as the other helpers. The review suite proves a balanced cash/AR receipt, native reversal, cash/AP supplier payment, mapping-gap rollback across payment/application/GL/cashbook tables, cashbook-only operations with a configured ledger, disabled-tenant enforcement, closed dates, POS dues deduplication, the unrelated native/POS payment update path, and actual scoped CSV/XLSX downloads. The helper removes only its synthetic organization's accounting preference at the end so the ordinary no-ledger profit acceptance remains reproducible. Never install any QA helper in production.

Final local acceptance: 21 ordinary money checks, 14 profit checks, four role/access checks and 13 review-specific checks passed. All four repository guards, asset reproducibility and changed XML parsing passed. The owned stack and its database tmpfs were removed; the existing preview was preserved. The POS filter width prerequisite matches PR 637 so the shared acceptance layout stays consistent.
