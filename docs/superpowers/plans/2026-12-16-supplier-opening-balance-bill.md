# Supplier Opening Balance as a Brought-Forward Bill — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make a supplier opening balance a real, settleable payable by minting a non-GST "balance brought forward" purchase bill, instead of a static `Party.openingBalance` field that nothing decrements.

**Architecture:** Recording a supplier opening balance creates one `mantle.account.invoice.Invoice` (`InvoicePurchase`, finalized to a payable status, flagged `isOpeningBalance='Y'`, zero GST, dated at contact creation). It then rides the existing AP machinery: it appears in `homePurchases` → Total Payables and the Purchase Invoices list, is settled by normal supplier payments via `PaymentApplication`, and is excluded from GSTR-2/ITC. A one-time idempotent backfill mints bills for existing opening balances.

**Tech Stack:** Moqui 4.0 (XML screens/services/entities, Groovy in `<script><![CDATA[]]>`), PostgreSQL, Mantle accounting (`mantle.account.invoice.Invoice`, `mantle.account.payment.Payment`/`PaymentApplication`). No unit-test harness — **verification is QA scripts run against a disposable tenant** via `/apps/tools/Service/ServiceRun` or a disposable QA transition, asserting DB ground truth, then purge (pattern: `docs/qa/tax-runtime/*`).

## Global Constraints

- LIVE multi-tenant system; every change on the billing path must be **no-op-safe for existing tenants** (a tenant with no supplier opening balances sees zero behaviour change).
- **Never alter or renumber an issued bill.** Once an opening bill exists its `Party.openingBalance` field is locked; corrections go via void-while-unpaid or a debit/credit note.
- **Org isolation mandatory:** every new query/transition scopes by `organizationPartyId`/`toPartyId` explicitly; detail/edit asserts access on the requested id.
- **PR-only to `master`; never push to master, never `git add -A`.** Stage explicit paths. Run the 4 lint guards before each commit.
- The opening bill carries **zero GST** (no tax lines, no ITC) and is **excluded from GSTR-2/ITC**; GSTR-1 (outward) is unaffected.
- Cutover date = the supplier contact's creation stamp.
- Verify every task on a **throwaway tenant, then purge by exact ids**; never test on a live tenant, never on org `100000`-class data.

---

## File Structure

- `component/zenith-erp-india/entity/IndiaExtendEntities.xml` — add the `isOpeningBalance` marker field to the existing `<extend-entity entity-name="mantle.account.invoice.Invoice">` block (same file/pattern as the InvoiceItem `gstSupplyType` field and the Invoice `isReverseCharge`/`isWithPayment` india fields). **If the Invoice extend-entity lives elsewhere, add it there — grep `isReverseCharge` in `component/*/entity/*.xml` to find it.**
- `component/zenith-erp-purchase/service/zenith/purchase/OpeningBalanceServices.xml` — **new file**: `create#OpeningBalanceBill`, `void#OpeningBalanceBill`, `backfill#OpeningBalanceBills`. One clear responsibility: minting/retiring opening bills.
- `component/zenith-erp-contacts/service/zenith/contacts/ContactServices.xml` — hook opening-bill creation into `create#Contact`/`update#Contact`; lock `openingBalance` once a bill exists.
- `component/zenith-erp-settings/screen/zenith/settings/Settings/ImportData.xml` — mint opening bills for imported suppliers.
- `component/zenith-erp-india/service/zenith/india/Gstr2Services.xml` — exclude `isOpeningBalance='Y'` from GSTR-2/ITC queries.
- `component/zenith-erp-contacts/screen/zenith/contacts/Contacts/ContactProfile.xml` + `EditContact.xml` — show "opening balance (as entered) · outstanding (live)"; lock the field once a bill exists.
- `docs/qa/opening-balance-bill/` — **new**: `fixture.xml`, `qa-screen.xml`, `verify-opening-balance.groovy`, `README.md` (disposable-tenant QA, mirrors `docs/qa/tax-runtime/`).

---

## Task 1: `isOpeningBalance` marker + opening-bill minting service

**Files:**
- Modify: `component/zenith-erp-india/entity/IndiaExtendEntities.xml` (Invoice extend-entity block)
- Create: `component/zenith-erp-purchase/service/zenith/purchase/OpeningBalanceServices.xml`
- Test: `docs/qa/opening-balance-bill/verify-opening-balance.groovy` (service-level checks)

**Interfaces:**
- Produces: `zenith.purchase.OpeningBalanceServices.create#OpeningBalanceBill` — in: `organizationPartyId` (req), `supplierPartyId` (req), `amount` (BigDecimal, req), `openingDate` (Timestamp, req); out: `invoiceId`, `created` (Boolean). Idempotent: if a non-cancelled `isOpeningBalance='Y'` bill already exists for (org, supplier), returns it with `created=false`.

- [ ] **Step 1 — add the marker field.** In the `mantle.account.invoice.Invoice` extend-entity, add:
```xml
<field name="isOpeningBalance" type="text-indicator"/>
```
Nullable/additive → Moqui adds the column on restart, existing rows read NULL. No migration.

- [ ] **Step 2 — write the minting service** `create#OpeningBalanceBill` in the new `OpeningBalanceServices.xml`. Logic (Groovy in CDATA; literal `&&`/`<`):
  1. Org-scope + assert `supplierPartyId` has the Supplier role under this org; `amount > 0` else `return` no-op.
  2. Idempotency: find an existing `Invoice` with `toPartyId=organizationPartyId`, `fromPartyId=supplierPartyId`, `isOpeningBalance='Y'`, `statusId != 'InvoiceCancelled'`. If found → `invoiceId=it.invoiceId; created=false; return`.
  3. Create the bill: `create#mantle.account.invoice.Invoice` with `invoiceTypeEnumId='InvoicePurchase'`, `statusId='InvoiceInProcess'`, `fromPartyId=supplierPartyId`, `toPartyId=organizationPartyId`, `invoiceDate=openingDate`, `isOpeningBalance='Y'`, `currencyUomId` from the org's default.
  4. Add one non-GST line via `create#mantle.account.invoice.InvoiceItem`: `description='Opening balance brought forward'`, `amount=amount`, `quantity=1`, `gstSupplyType='NonGst'` (or the repo's non-taxable value — grep `gstSupplyType` values), zero cgst/sgst/igst, no `hsnSacCode`.
  5. Set header totals: `invoiceTotal=amount`, `totalTaxAmount=0`, `roundOffAmount=0` (reuse the existing `update#OrderHeaderTotal`/invoice-total recompute if one exists for purchase; grep `update#.*Total` in zenith-erp-purchase).
  6. Finalize to a **payable** status via the existing status-flow (not `InvoiceInProcess`, which Total Payables excludes): transition to `InvoiceReceived`. Use `update#PurchaseInvoice` with `updates:[statusId:'InvoiceReceived']` (it validates the StatusFlowTransition) **or** a direct status set if that service rejects programmatic callers — confirm against `PurchaseInvoiceServices.update#PurchaseInvoice`.
  7. `invoiceId=<new>; created=true`.

- [ ] **Step 3 — QA fixture + script.** In `docs/qa/opening-balance-bill/`, seed a disposable org + supplier (mirror `docs/qa/tax-runtime/fixture.xml`). `verify-opening-balance.groovy` asserts, inside a rolled-back transaction where possible:
  - calling `create#OpeningBalanceBill(org, supplier, 5000, <date>)` returns `created=true`, and the bill is `InvoicePurchase` / `InvoiceReceived` / `isOpeningBalance='Y'` / `invoiceTotal==5000` / `totalTaxAmount==0` / one line with zero GST;
  - calling it again returns `created=false` and the **same** `invoiceId` (idempotent), and there is exactly one such bill;
  - `amount<=0` → no bill created.

- [ ] **Step 4 — run it** on a disposable tenant: `create#OpeningBalanceBill` via `/apps/tools/Service/ServiceRun` (scalar params) or the QA transition; assert via DB (`SELECT … FROM invoice WHERE is_opening_balance='Y'`). Expected: all checks pass; purge the fixture.

- [ ] **Step 5 — guards + commit.** `sh docs/infra/lint-css-comments.sh && sh docs/infra/lint-party-picker.sh && sh docs/infra/lint-cross-module-transitions.sh && sh docs/infra/lint-form-dom-collisions.sh`; then:
```sh
git add component/zenith-erp-india/entity/IndiaExtendEntities.xml component/zenith-erp-purchase/service/zenith/purchase/OpeningBalanceServices.xml docs/qa/opening-balance-bill/
git commit -m "feat(purchase): opening-balance bill minting service + isOpeningBalance marker"
```

---

## Task 2: Create opening bills from Contacts (create / update / import) + lock the field

**Files:**
- Modify: `component/zenith-erp-contacts/service/zenith/contacts/ContactServices.xml` (`create#Contact` ~L339, `update#Contact` ~L467)
- Modify: `component/zenith-erp-settings/screen/zenith/settings/Settings/ImportData.xml` (~L147, the openingBalance import)
- Test: `docs/qa/opening-balance-bill/verify-opening-balance.groovy` (extend)

**Interfaces:**
- Consumes: `create#OpeningBalanceBill` (Task 1).

- [ ] **Step 1 — hook `create#Contact`.** After the party + its Supplier role are created, if the contact has the Supplier role and `openingBalance != null && openingBalance > 0`, call `create#OpeningBalanceBill(organizationPartyId: activeOrg, supplierPartyId: partyId, amount: openingBalance, openingDate: <party createdDate, fallback ec.user.nowTimestamp>)` with `ignore-error="true"` (fail-soft — never block contact creation). "Both" (customer+supplier) contacts get the Supplier role, so they mint a supplier opening bill; this is correct per the design (supplier side).

- [ ] **Step 2 — hook `update#Contact` + lock.** In `update#Contact`: resolve whether an opening bill already exists for (activeOrg, partyId) (`isOpeningBalance='Y'`, not cancelled).
  - If **no** bill exists and the supplier now has `openingBalance > 0` → mint it (same call as Step 1, `openingDate` = party createdDate).
  - If a bill **exists** and the incoming `openingBalance` differs from the stored value → **reject** the field change: `ec.message.addError('Opening balance is recorded as bill <num>. To change it, void the bill while unpaid or raise a debit/credit note.')` and drop `openingBalance` from the update map (do not write it). Other fields in the update still save.

- [ ] **Step 3 — hook ImportData.** Where the importer sets `openingBalance` on a supplier row, after the contact upsert, apply the same create-or-lock rule (reuse a shared check, DRY). An import that would change an existing locked opening balance is reported as a row warning, not a silent overwrite.

- [ ] **Step 4 — QA.** Extend `verify-opening-balance.groovy`: create a supplier via `create#Contact` with `openingBalance=5000` → exactly one opening bill minted; `update#Contact` changing `openingBalance` after the bill exists → error raised + stored field + bill unchanged; import path mints for a new supplier. Assert DB ground truth; purge.

- [ ] **Step 5 — run, guards, commit** (explicit paths): `feat(contacts): mint/lock supplier opening-balance bill on create, update, import`.

---

## Task 3: Payables/AP integration check + contact profile display

**Files:**
- Modify: `component/zenith-erp-contacts/screen/zenith/contacts/Contacts/ContactProfile.xml` (~L125-126, L179) and `EditContact.xml` (~L409-410, field `openingBalance` ~L509)
- Test: `docs/qa/opening-balance-bill/verify-opening-balance.groovy` (extend)

- [ ] **Step 1 — verify auto-inclusion (no code, QA assertion).** Confirm the opening bill (status `InvoiceReceived`, unpaid) appears in `homePurchases` → `homePendingInvoices` → **Total Payables** (Dashboard.xml L101-137) and in the Purchase Invoices list (`PurchaseInvoices.xml`), with outstanding == `invoiceTotal − appliedPaymentsTotal`. Add a QA assertion computing the dashboard's `_finPay` basis for the disposable org and checking it includes the opening bill's amount exactly once (no double-count).
- [ ] **Step 2 — settlement QA.** Apply a `create#PurchasePayment` of part of the amount → opening bill `appliedPaymentsTotal` grows, Total Payables drops by exactly that; apply the remainder → bill status moves to a paid status excluded from `homePurchases` → it drops out of payables entirely.
- [ ] **Step 3 — profile display.** On `ContactProfile`/`EditContact`, where `openingBalance` shows, add the **live outstanding** from the opening bill alongside: "Opening balance ₹X (as entered) · Outstanding ₹Y". Make the `openingBalance` edit field read-only (or help-noted) when an opening bill exists (mirror the lock from Task 2). Both surfaces (/apps + /qapps) — keep it a server-computed value, no inline `<script>`.
- [ ] **Step 4 — run, guards, commit:** `feat(purchase): opening-balance bills flow into Total Payables; show live outstanding on contact`.

---

## Task 4: Exclude opening bills from GSTR-2 / ITC

**Files:**
- Modify: `component/zenith-erp-india/service/zenith/india/Gstr2Services.xml`
- Test: `docs/qa/opening-balance-bill/verify-opening-balance.groovy` (extend)

- [ ] **Step 1 — add the guard.** In every purchase-bill query that feeds GSTR-2 / ITC (grep `InvoicePurchase` in `Gstr2Services.xml`), add `.condition('isOpeningBalance', EC.NOT_EQUAL, 'Y')` (or `ignore-if-null`-safe equivalent). The opening bill already carries no tax lines, so this is a defensive explicit exclusion.
- [ ] **Step 2 — QA.** With an opening bill present for the disposable org, generate GSTR-2 / ITC and assert the opening bill does **not** appear and contributes **zero** ITC. Assert a normal taxable purchase bill still appears (no regression).
- [ ] **Step 3 — run, guards, commit:** `fix(gstr2): exclude opening-balance bills from ITC/GSTR-2`.

---

## Task 5: Correction paths — void-while-unpaid

**Files:**
- Modify: `component/zenith-erp-purchase/service/zenith/purchase/OpeningBalanceServices.xml` (add `void#OpeningBalanceBill`)
- Wire: a Void action on the opening bill in the Purchase Invoice detail/`EditContact`, visible only while the bill is `isOpeningBalance='Y'` and fully unpaid.
- Test: `docs/qa/opening-balance-bill/verify-opening-balance.groovy` (extend)

- [ ] **Step 1 — `void#OpeningBalanceBill(invoiceId)`:** org-guarded; assert the bill is `isOpeningBalance='Y'` and `appliedPaymentsTotal == 0` (reject otherwise: "This opening balance has payments — correct it with a debit/credit note."); set status `InvoiceCancelled`; then the `openingBalance` field unlocks (Task 2's "no bill exists" branch sees no non-cancelled bill, so a corrected value can re-mint).
- [ ] **Step 2 — QA.** Void while unpaid → bill cancelled, drops out of payables, field editable again and re-mints on next set. Void after a payment applied → rejected; a debit/credit note against the opening bill reduces its outstanding (uses existing note machinery — assert the payables figure reflects it).
- [ ] **Step 3 — run, guards, commit:** `feat(purchase): void an unpaid opening-balance bill; block void after payment`.

---

## Task 6: One-time backfill of existing opening balances

**Files:**
- Modify: `component/zenith-erp-purchase/service/zenith/purchase/OpeningBalanceServices.xml` (add `backfill#OpeningBalanceBills`)
- Test: `docs/qa/opening-balance-bill/verify-opening-balance.groovy` (backfill checks)

**Interfaces:**
- `backfill#OpeningBalanceBills` — in: `organizationPartyId` (req), `dryRun` (Boolean, default true); out: `candidateCount`, `createdCount`, `skippedExistingCount`.

- [ ] **Step 1 — write the backfill.** For the given org: find every supplier `Party` (Supplier role under this org) with `openingBalance > 0`, **not disabled**, that has **no** non-cancelled `isOpeningBalance='Y'` bill. For each, in non-dry-run, call `create#OpeningBalanceBill(org, supplierPartyId, openingBalance, openingDate=<party createdDate>)`. Idempotent (re-run creates nothing new). **Legacy suppliers with NULL `ownerPartyId`:** surface them in the output as a separate count and **do not** auto-create for them (owner decides per [[spec]] open edge) — OWNER DECISION PENDING: confirm inclusion before the prod run.
- [ ] **Step 2 — QA.** Seed N disposable suppliers with opening balances (one disabled, one NULL-owner) → `dryRun=true` reports the right `candidateCount` and excludes disabled; `dryRun=false` mints one bill each for eligible suppliers; re-run mints zero (`createdCount==0`); no double-count in Total Payables.
- [ ] **Step 3 — run, guards, commit:** `feat(purchase): idempotent backfill of existing supplier opening balances`.

- [ ] **Step 4 — prod run is a SEPARATE gated step (NOT in this PR).** After merge + deploy: `dryRun=true` per live org first, review counts, resolve the NULL-owner decision, then `dryRun=false` per org via ServiceRun, verifying counts before/after. Documented in the PR body as a maintainer post-deploy step.

---

## Self-Review

**Spec coverage:** representation + marker (T1) ✓; creation on create/update/import + field lock (T2) ✓; field role + payables/aging auto-inclusion + outstanding display (T3) ✓; GST/ITC exclusion (T4) ✓; edit-lock + void/credit-note correction (T5) ✓; backfill, cutover=contact-creation, dedup, disabled/NULL-owner edges (T6) ✓; customer symmetry explicitly out of scope ✓.

**Placeholder scan:** code steps name concrete services/fields/conditions. Two deliberate confirm-points remain (exact `<extend-entity>` location for the marker; whether `update#PurchaseInvoice` accepts the programmatic finalize vs a direct status set) — both are "grep/confirm then do", not vague work, and are flagged inline. The NULL-owner backfill inclusion is an explicit OWNER DECISION, carried as a gate, not a silent guess.

**Type consistency:** `create#OpeningBalanceBill` signature (org, supplier, amount, openingDate → invoiceId, created) is used identically in T2, T5, T6; `isOpeningBalance='Y'` marker and the `InvoiceReceived` payable status are consistent across T1/T3/T4/T6.
