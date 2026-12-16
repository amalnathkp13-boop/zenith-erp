# Food Manufacturing ERP — Build Spec (Same-Backend / Tenant Model)

**Date:** 2026-12-16 (updated same day)
**Status:** Design approved — **same-backend tenant model**. The separate-repo extraction route was analysed and **set aside** (kept as the alternative in the Appendix).
**Source requirement:** *Food Manufacturing ERP — Developer Specification v2.0, 15 Dec 2026* (`Food_Manufacturing_ERP_Developer_Specification.docx`), FM-01…FM-41 / AT-01…AT-09.

## Decision

Build the Food Manufacturing ERP **as a tenant feature-set on the existing `zenith-erp` Moqui backend**, not a separate repo. Rationale: the ~14 reusable modules are **already deployed**, so there is nothing to copy or dep-trim; we only build the net-new modules + two app surfaces, plan-gated so other tenants never see them. One codebase, one deployment; shared GST/tax/inventory fixes benefit both. (Separate-repo was viable but meant an extraction effort + dual maintenance for a product we run, not sell — see Appendix.)

## 1. Operating model

- **The food manufacturer = one org** on the existing multi-tenant backend.
- **Shops/franchisees = facilities/sub-units under that org**, scoped with the existing multi-shop model + `base` `OrganizationUserShopAccess`. **One shared master catalog + one ledger, never duplicated per shop** (the spec's hard rule). Franchisee logins are **shop-scoped users** under the manufacturer org.
- **Third-party customers** are `contacts` customers under the same org (no shop scope).
- A new **`FOOD_MFG` plan/tier** gates the net-new modules via the central module gate in `ZenithApp.xml`, so MARUTHI and other live tenants never see them.
- Multi-**shop**, not multi-**tenant** → `saas`/`subscriptions` not involved for the shop dimension.

## 2. Reuse — already deployed, no copy, no change (except the additive extensions in §3)

`base` (org/shop isolation, `OrganizationUserShopAccess`, sequences, notifications, PartyPicker), `app` (/apps+/qapps shell, dashboard), `settings` (roles/users), `contacts` (shops/customers as Party + GSTIN), `inventory` (master catalog + **batch/lot + MFG date + shelf-life/expiry + expiry alerts**), `pricing` (per-shop price lists + volume tiers), `tax`+`india` (**switchable GST/non-GST via `gstRegistrationType`, HSN, CGST/SGST/IGST, bill-of-supply, GSTR, e-invoice**), `approvals` (generic request→approve engine for shop catalog change-requests), `sales` (orders/invoices/credit-notes/DeliveryChallan/collections), `manufacturing` (WorkOrder status machinery), `barcode` (QR/label engine), `distribution` (route delivery + collection). (Full per-module detail: survey in the git history of this branch.)

## 3. Net-new components to build (gated behind `FOOD_MFG`)

| Component | Builds (FM-IDs) | Leans on / extends |
|---|---|---|
| `zenith-erp-foodordering` | scheduled 19:00–20:30 next-day window, preserved cart-line sequence, idempotent submit, availability/confirm, **demand-consolidation matrix**, third-party orders (FM-04–09, 15–19) | reuses `sales` OrderHeader/OrderItem; `base` scheduling/sequence |
| `zenith-erp-foodproduction` | **ProductionBatch** (batch code, actual MFG date, shelf-life→expiry, produced vs usable/released, rejected quarantine), deadline/slot-aware scheduling (FM-13–19) | **extends** `manufacturing` WorkOrder completion → batch-stamped `inventory` Asset lots |
| `zenith-erp-fooddispatch` | partial-dispatch + ordered/dispatched/remaining per order-line, numbered partial DCs, delivery confirmation (dispatch vs receipt), next-day **carry-forward** reconciliation (FM-10–12, 20–22) | **extends** `sales` DeliveryChallan; optionally `distribution` routes |
| `zenith-erp-foodbilling` | franchisee **AR/receivables ledger** (opening + billed − receipts − credit notes + debit adj), invoice/order-level outstanding, **one-button daily report** PDF (FM-23–41) | `india` GST (switchable GST/non-GST), `sales` invoices, lifted POS-credit code |
| *(labels — in `foodproduction` or extend `barcode`)* | batch/MFG/expiry + QR stickers, print-job tracking (FM-13–14) | **extends** `barcode` label templates |

## 4. App surfaces
- **Manufacturer admin** — new food-mfg menus on the existing `/apps` shell (Overview, Master catalog & approvals, Customer orders / Consolidation matrix, Production / Stickers / Dispatch, Billing & GST / Collections / Reports).
- **Franchisee ordering app** — a new **lightweight screen tree** (big touch targets, few inputs, plain labels per the spec's usability rules), scoped to the logged-in shop via `OrganizationUserShopAccess`: Home (alerts/pending), Catalog & product requests, Place order / My orders, My selling prices, Deliveries & DCs, Bills/payments/daily report.

## 5. Plan-gating + no-op-safety
- A `FOOD_MFG` plan enables the net-new modules through the central `ZenithApp.xml` module gate; default-off for every existing tenant.
- The **extensions** to `sales` (DeliveryChallan partial-dispatch fields), `manufacturing` (batch bridge), and `barcode` (batch label fields) are **additive and guarded**, verified no-op-safe for live tenants (MARUTHI etc.) on a throwaway before any deploy. Issued bills/invoices are never altered.

## 6. Build order
Config (reuse `inventory` catalog + `pricing` + `approvals` for shop requests) → **`foodordering`** (window + sequence + consolidation + third-party) → **`foodproduction`** (batch + scheduling + labels) → **`fooddispatch`** (partial DC + carry-forward) → **`foodbilling`** (AR + daily reports) → **franchisee app** surface → `FOOD_MFG` plan-gating + a disposable-tenant E2E covering AT-01…AT-09. Each component is org/shop-isolated, passes the 4 lint guards, and is verified on a disposable tenant before merge; PR-only to `master`.

## 7. Scope boundary — not built
Raw-material purchasing, BOM/recipe costing, payroll/HR, machine maintenance, full retail POS; and the unrelated modules (`crm`, `ecommerce`, `loyalty`, etc.). Retail shop-POS collections stay a **separate ledger** if ever integrated (never combined with the manufacturer receivable).

## 8. Acceptance (source spec AT-01…AT-09)
AT-01 catalog/pricing (inventory+pricing+approvals) · AT-02 window+sequence (`foodordering`) · AT-03 consolidate+allocate (`foodordering`→`foodproduction`) · AT-04 deadline priority (`foodproduction`) · AT-05 labels (`foodproduction`+`barcode`) · AT-06 partial & overdue (`fooddispatch`) · AT-07 tax & bill / AT-08 collections+EOD (`india`+`foodbilling`) · AT-09 security & idempotency (`base` + idempotent submit). Each module's plan carries its AT as the disposable-tenant acceptance test.

## 9. Open decisions (confirm as built)
- Lift POS credit code into `foodbilling` vs a shared module.
- Delivery-slot granularity + the "Proposed, not final" items from the source spec (proportional allocation/rounding, late-order edit policy, committed-time + alert lead times, printer/label dimensions, shelf-life convention, HSN/rates, credit limits) — owner decisions per that spec.

---

## Appendix — separate-repo extraction (route NOT taken)
Analysed as the alternative: clean-copy a 14-module core (`base, app, settings, contacts, tax, inventory, pricing, approvals, sales, accounting, manufacturing, barcode, distribution` + `india` with its `depends-on` trimmed to drop `purchase/pos/crm/hr/payroll`), lift the POS receipt/credit slice, and build the same net-new modules in a new repo. Set aside because the reuse is already running on the shared backend; the full module manifest + verified dependency-closure table are preserved in this file's git history (commit `033917ce`).
