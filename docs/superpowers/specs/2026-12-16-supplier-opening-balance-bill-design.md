# Supplier Opening Balance as a Brought-Forward Bill — Design

**Date:** 2026-12-16
**Status:** Design (approved in brainstorming; pending spec review → implementation plan)
**Supersedes:** PR #545 (summed the static `Party.openingBalance` field into Total Payables — closed as superseded)

## Goal

Let a supplier's opening balance (the amount already owed when the supplier is onboarded mid-books) behave as a real payable that can be **settled by normal supplier payments** and that shows correctly in Total Payables and AP aging — instead of a static `Party.openingBalance` field that nothing ever decrements.

## Current state (verified in code)

- `Party.openingBalance` is a plain `BigDecimal` field, set by `ContactServices.create#Contact` / `update#Contact` and by `Settings/ImportData`, editable on `EditContact`, shown on `ContactProfile`. It is **display-only**: no receivable/payable total reads it today, and nothing decrements it.
- Purchase bills are `mantle.account.invoice.Invoice` (`invoiceTypeEnumId='InvoicePurchase'`), with the supplier as `fromPartyId` and the org as `toPartyId`. Outstanding = `invoiceTotal + roundOffAmount − appliedPaymentsTotal`.
- Payments settle bills through standard Mantle `mantle.account.payment.Payment` + `PaymentApplication` (`paymentId`, `invoiceId`, `amountApplied`). There is **no** existing "opening/brought-forward" document type or adjustment ledger.
- Total Payables / "pending bills" on the Home dashboard is built from unpaid purchase bills (`homePendingInvoices`), so any unpaid `InvoicePurchase` flows in automatically.

## Design

### 1. Representation — an opening purchase bill
Recording a supplier opening balance creates one real `mantle.account.invoice.Invoice`:
- `invoiceTypeEnumId='InvoicePurchase'`, `statusId='InvoiceFinalized'` (issued — it is a real payable).
- `fromPartyId` = supplier, `toPartyId` = active org (same scoping as every purchase bill).
- `invoiceDate` = **the contact's creation date** (`Party`/`PartyDetail` created stamp) — so it ages from onboarding.
- `invoiceTotal` = the opening balance; `roundOffAmount=0`; `appliedPaymentsTotal=0`.
- **New nullable marker field `isOpeningBalance` (`text-indicator`, `'Y'`) on the Invoice**, added via an extend-entity (additive/nullable column — no migration risk, same pattern as other india extensions). This is the identifier for payables inclusion, GST exclusion, and dedup on backfill.
- **Zero GST.** One invoice line, "Opening balance brought forward", non-GST (`gstSupplyType` non-taxable, no CGST/SGST/IGST, no HSN). It is a carried-over balance, not an inward supply, so **no Input Tax Credit**.
- A synthetic reference number (e.g. `OB/<invoiceId>`), not a vendor GST invoice number.

### 2. Creation trigger
- `create#Contact`: if the contact has the Supplier role and `openingBalance > 0`, create the opening bill after the party is created.
- `update#Contact`: if no opening bill exists yet for the party and `openingBalance` is newly set/changed, create it. **If an opening bill already exists, the field is locked** (see §5).
- `ImportData`: same rule as create, per imported supplier row.
All creation runs org-scoped and `ignore-error`-guarded so a failure to mint the opening bill never blocks contact creation/import (fail-soft, consistent with the India services).

### 3. Role of the `Party.openingBalance` field
Keep it as the **onboarding-entered figure** (what the balance was at cutover), shown on the profile for reference. The opening bill (with its applied payments) is the **live outstanding**. Profile shows both: "Opening balance ₹X (as entered) · Outstanding ₹Y".

### 4. Payables + aging integration (this is what replaces #545)
No new summing logic. Because the opening bill is an unpaid `InvoicePurchase`, it already appears in:
- Home **Total Payables** / pending bills,
- the **Purchase Invoices** list and AP aging,
- and is settled by applying a normal supplier `Payment` (→ `appliedPaymentsTotal` grows → outstanding drops → status moves to paid when cleared).
Implementation must **verify** the opening bill shows in those surfaces with the right outstanding, and does **not** get double-counted anywhere.

### 5. Editing / correcting after creation
The opening bill is an issued bill, so the house rule "never alter or renumber an issued bill" applies:
- Once the opening bill exists, `openingBalance` on the contact is **read-only / its edits are rejected** with a message pointing to the correction paths below.
- **Fully unpaid** (`appliedPaymentsTotal == 0`): the opening bill may be **voided and recreated** (an explicit action), e.g. to fix a wrong amount entered at onboarding.
- **Any payment applied**: correct via a normal **debit/credit note** against the opening bill — never by editing the bill.

### 6. GST exclusion
GSTR-2 / purchase-GST reports and any ITC computation must filter out `isOpeningBalance='Y'`. The opening bill carries no tax lines, so it is naturally outside the tax engine, but the exclusion is made **explicit** in those queries as a guard. (GSTR-1 is outward/sales and is unaffected by supplier opening bills.)

### 7. Backfill (one-time migration)
A gated, idempotent migration creates an opening bill for every **existing** supplier `Party` with `openingBalance > 0` that does **not** already have one (`isOpeningBalance='Y'` bill), dated at that party's creation date, scoped per org. Dry-run-first, verified on a throwaway tenant, run on prod by exact scope, with counts before/after. Must skip disabled/merged parties and handle legacy NULL-`ownerPartyId` suppliers deliberately (decide per owner whether to include them).

## Out of scope (future, note only)
- **Customer** opening balances (receivables) by the symmetric mechanism (opening *sales* bill → Total Receivables). Same shape; separate spec.

## Testing (throwaway tenant, then purge)
1. Create a supplier with an opening balance → one `isOpeningBalance='Y'` InvoicePurchase, non-GST, dated at contact creation, appears in AP + Total Payables with the right outstanding.
2. Apply a partial payment → outstanding drops by exactly that amount; full payment → status paid, drops out of payables.
3. Confirm the opening bill is excluded from GSTR-2 / ITC and carries no GST.
4. Edit the field after the bill exists → rejected; void-while-unpaid works; debit/credit note after payment works.
5. Backfill on a seeded set of legacy opening balances → one bill each, idempotent on re-run, no double-count.
6. No-op for tenants with zero supplier opening balances. Purge all test data by exact ids.

## Risks / watch
- Additive nullable `isOpeningBalance` column add still happens on restart — verify on a throwaway first (same caution as any entity change).
- Backfill on live data: exact-scope, dry-run, throwaway-test; never a class-predicate delete/update.
- Confirm Total Payables / PurchaseInvoices include finalized unpaid opening bills before relying on auto-inclusion.
