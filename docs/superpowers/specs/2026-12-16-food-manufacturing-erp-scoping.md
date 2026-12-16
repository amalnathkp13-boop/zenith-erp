# Food Manufacturing ERP — Module Extraction & Scoping Spec

**Date:** 2026-12-16
**Status:** Scoping (approved module set; pending review → per-module implementation plans)
**Source requirement:** *Food Manufacturing ERP — Developer Specification v2.0, 15 Dec 2026* (`Food_Manufacturing_ERP_Developer_Specification.docx`), FM-01…FM-41 / AT-01…AT-09.
**Nature:** A **new, separate repo/product** assembled by extracting a focused subset of the existing `zenith-erp` (Moqui 4.0) suite, trimming two dependency lists, lifting one module's slice, and building ~5 net-new modules. This document is the extraction blueprint; it lives in `zenith-erp` because the extraction operates on `zenith-erp`'s modules and moves to the new repo once that repo exists.

## 1. Goal & operating model

A standalone ERP for a **food manufacturer supplying franchisee/retail shops + occasional third-party customers**: master catalog + shop change-requests, scheduled next-day ordering (19:00–20:30 IST), demand consolidation, deadline-aware production batches, label/QR stickers, partial dispatch + delivery-challan + carry-forward, switchable GST/non-GST billing + collections/receivables, daily reports. **Two role apps** (customer/franchisee + manufacturer admin) on **one shared backend**; never duplicate master products or ledgers per shop. Shop count, product count, capacities and dispatch counts are dynamic/configurable; no technology stack or tax rate is assumed by the source spec (it is Moqui here because we extract from Moqui).

This is multi-**shop** under one manufacturer (`base` org + `OrganizationUserShopAccess` per-shop scoping), **not** multi-**tenant** — so `saas`/`subscriptions` are excluded.

## 2. Extractable module manifest

Upstream platform (not ours): Moqui framework + `mantle-udm`, `mantle-usl`, `SimpleScreens`.

### Tier 1 — copy as-is (clean dependency closure; 13 modules)
`base`, `app`, `settings`, `contacts`, `tax`, `inventory`, `pricing`, `approvals`, `sales`, `accounting`, `manufacturing`, `barcode`, `distribution`.

Each depends only on modules within this set (verified §3). What they provide:
- **base** — org/branch model, org-isolation + access control, `OrganizationUserShopAccess` (franchisee-shop scoping), sequences, notifications, org-scoped `PartyPicker`.
- **app** — `/apps`+`/qapps` shell, dashboard, theme/`zenithstatic`; hosts the two role apps.
- **settings** — roles/users/2FA/company setup/data import.
- **contacts** — shops/franchisees/customers as Party + customer groups + GSTIN validation.
- **tax** — generic tax engine (authorities/rates/categories/rules/exemptions/line-detail).
- **inventory** — master catalog on mantle Product/Asset **with batch/lot, MFG date, shelf-life (`defaultShelfLifeDays`,`isPerishable`), expiry + daily expiry-alert job**; stock transfers/adjustments; demand forecast.
- **pricing** — price lists (per-customer), volume tiers, pricing rules, price-change audit (supply vs shop-retail price).
- **approvals** — **generic request→approve/reject engine** (`ApprovalRequest` points at any record via `entityName`+`primaryKeyValue`); wrap shop catalog change-requests on it.
- **sales** — orders/order-lines/invoices/credit-notes on mantle Order/Invoice; GST tax-invoice + `BillOfSupplyTemplate` PDF; DeliveryChallan (DC) document; collections via mantle Payment.
- **accounting** — ledger substrate (pulled by `india`); deps base/contacts/sales (in-set).
- **manufacturing** — WorkOrder (completed/wastage qty, actual start/end, Released status), BOM/routing/MRP; the status machinery to extend into food batches.
- **barcode** — product QR/Code128 + mm label templates + print jobs; extend with batch fields.
- **distribution** — route/van delivery (`DeliveryRun`, `DeliveryRunOrder` with `DoPartial` + `totalCollected`); fit for next-day route dispatch + on-delivery collection.

### Tier 1b — copy with a `depends-on` trim (1 module)
`india` — the India GST engine (GST config/slabs/GSTIN/HSN, tax-invoice vs **bill-of-supply**, CGST/SGST/IGST, GSTR-1/2B, e-invoice/e-way; switchable GST/non-GST already driven by `gstRegistrationType`).
- **Trim its `depends-on`:** DROP `purchase, pos, crm, hr, payroll` (TDS/payroll-GST features out of scope); KEEP `base, tax, sales, contacts, inventory, accounting` (all in the Tier-1 set). Verify no retained service references a dropped module; stub/remove any that do.

**→ Core extractable set = 14 zenith modules.**

### Tier 2 — optional / phase-2 (each pulls one extra dep)
- `franchise` (**+`stores`**) — FranchiseAgreement/RoyaltyCalculation/Compliance for the shop relationship + periodic royalty billing. (`stores`→base/inventory, clean.)
- `returns` (**+`giftcard`**) — RMA for expired/returned finished goods.
- `quality` (clean: base/inventory) — inspection/non-conformance/batch-release QC.

### Do NOT copy whole — lift the slice
- `pos` — copying it drags in `promotions, loyalty, giftcard, integrations`. Instead **lift only** the receipt-template + printer-config, the **credit-bill/receivables + credit-reminder**, and the **daily-summary** code into a new lean module. Leave KOT/tables/waiters/offline/full-retail-POS (out of scope).

## 3. Dependency closure (verified from each `component.xml`)

| Module | zenith depends-on | In-set? |
|---|---|---|
| base | (mantle only) | ✓ |
| app | base (+SimpleScreens) | ✓ |
| settings | base | ✓ |
| contacts | base, tax | ✓ |
| tax | base | ✓ |
| inventory | base, tax | ✓ |
| pricing | base, contacts | ✓ |
| approvals | (none) | ✓ |
| sales | base, tax, contacts | ✓ |
| accounting | base, contacts, sales | ✓ |
| manufacturing | base, inventory | ✓ |
| barcode | base, inventory | ✓ |
| distribution | base, contacts, sales | ✓ |
| **india** | base, tax, sales, ~~purchase~~, contacts, inventory, accounting, ~~pos~~, ~~crm~~, ~~hr~~, ~~payroll~~ | after trim ✓ |
| franchise (opt) | base, **stores**, accounting | +stores |
| returns (opt) | base, sales, inventory, **giftcard** | +giftcard |
| pos (lift only) | base, tax, inventory, sales, pricing, **promotions, loyalty, giftcard, integrations** | not copied |

The 14-module core is self-closed once `india` is trimmed.

## 4. Net-new modules (the food-mfg-specific build)

1. **ordering** — scheduled 19:00–20:30 IST next-day window (server-enforced, UTC store / Asia-Kolkata business date), idempotent submission, preserved cart-line **sequence** field, availability + confirmation (FM-04/05, AT-02).
2. **consolidation** — post-cutoff demand matrix (shops × canonical product/variant × delivery date), carry-forward + third-party inclusion, pinning/priority independent of cart sequence (FM-06–09, AT-03).
3. **production** — food **ProductionBatch** (batch code, actual MFG date/time, shelf-life snapshot → expiry, produced vs usable/released qty, rejected quarantine) bridging `manufacturing` WorkOrder completion → batch-stamped inventory `Asset` lots; deadline/slot-aware scheduling (overdue-first, earliest committed deadline) (FM-13–19, AT-04/05).
4. **dispatch carry-forward** — extend `sales` DeliveryChallan with **ordered/dispatched/remaining per order-line** + numbered partial DCs + delivery confirmation (dispatch vs receipt) + next-day pending reconciliation (FM-10–12, 20–22, AT-06).
5. **franchisee AR ledger + daily reports** — unified receivable-per-customer / payable-mirror-per-shop ledger (opening + billed − receipts − credit notes + debit adj), invoice/order-level outstanding, and the one-button daily report PDF (FM-23–37, AT-08). Collections reuse mantle Payment + the lifted POS credit code.
6. **two role apps** — customer/franchisee ordering app + manufacturer admin, both on the `app` shell with role-scoped menus and `OrganizationUserShopAccess` enforcement.

## 5. Extraction approach & order

**Clean-copy (not fork-and-strip):** fresh repo on Moqui + mantle + SimpleScreens, copy the modules, don't carry the 40+ out-of-scope modules.

Order (dependency-first so each boots):
1. `base` → `tax` → `contacts` → `inventory` → `pricing` → `accounting` → `sales` (core graph boots).
2. `app`, `settings`, `approvals`, `barcode`, `manufacturing`, `distribution`.
3. `india` with the trimmed `depends-on`; boot-verify GST invoice + bill-of-supply render.
4. Lift the POS receipt/credit/daily-summary slice into a new `billing-pos-lite` (or fold into the AR module).
5. Build net-new modules (§4) in order: ordering → consolidation → production → dispatch → AR/reports → role apps.
6. Optional Tier 2 (`franchise`+stores, `returns`+giftcard, `quality`) as later phases.

Each copied module keeps its org-isolation (`organizationPartyId` scoping) and lint guards; each net-new module is verified on a disposable tenant (the `zenith-erp` QA pattern) before merge; PR-only to the new repo's master.

## 6. Scope boundary — do NOT extract

`purchase` (raw-material buying excluded), `payroll`/`hr`/`timeoff`/`attendance`/`timesheets`/`recruitment`, `maintenance`/`fleet`/`assets`, `crm`/`marketing`/`events`/`helpdesk`/`fieldservice`/`project`, `ecommerce`/`website`/`omnichannel`/`loyalty`/`giftcard`/`promotions`, `plm`/`workshop`/`sign`/`studio`/`documents`/`discuss`/`analytics`, `uae`/`uk`/`us` (non-India tax), `saas`/`subscriptions` (single manufacturer, multi-shop not multi-tenant).

## 7. Acceptance (maps the source spec's AT-01…AT-09)

Reuse-driven: AT-01 catalog/pricing (inventory+pricing+approvals), AT-07 tax & bill / AT-08 collections+EOD (india+sales+AR). Net-new-driven: AT-02 ordering window+sequence (ordering), AT-03 consolidate+allocate (consolidation), AT-04 deadline priority (production), AT-05 labels (barcode+production), AT-06 partial & overdue (dispatch carry-forward), AT-09 security & idempotency (base + idempotent submission). Each net-new module's plan carries its AT as the acceptance test on a disposable tenant.

## 8. Open decisions (confirm before building)

- `india` trim: confirm no in-scope service references the dropped `purchase/pos/crm/hr/payroll` (grep before deleting the deps; stub the few if any).
- Whether `franchise` royalty billing is in the MVP or phase-2.
- Whether the POS credit code is lifted into its own module or folded into the new AR ledger.
- Shop = `base` org vs a sub-facility under one org (affects isolation model) — pick before building ordering/consolidation.
- All the source spec's "Proposed, not final" items (proportional allocation/rounding, late-order edit policy, committed-time + alert lead times, printer/label dimensions, shelf-life convention, HSN/rates, credit limits) remain owner decisions per that spec.
