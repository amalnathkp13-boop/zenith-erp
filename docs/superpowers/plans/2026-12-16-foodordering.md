# foodordering (Food Mfg ERP) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Scheduled next-day ordering for franchisee shops — a server-enforced 19:00–20:30 IST window, idempotent submission, preserved cart-line sequence, third-party orders, and a demand-consolidation matrix — built as a new `FOOD_MFG`-gated component on the existing backend, reusing the `sales` order model.

**Architecture:** A franchisee (shop-scoped user under the one manufacturer org) places next-day orders in the window; submission creates a `sales` `OrderHeader`/`OrderItem` (which already carry `facilityId`=shop and `deliveryDate`) tagged `orderChannel='Regular'`, with the client cart order preserved as `displaySequence`. Admin creates `ThirdParty` orders anytime. After cutoff, `get#ConsolidationMatrix` groups demand (shops × product × delivery date) including carry-forward. Everything org/shop-isolated and gated behind the `FOOD_MFG` plan.

**Tech Stack:** Moqui 4.0 (XML entities/services/screens, Groovy in `<script><![CDATA[]]>`), mantle Order model, PostgreSQL. Verification = disposable-tenant QA scripts via ServiceRun/QA transition asserting DB ground truth, then purge (pattern: `docs/qa/tax-runtime/*`).

## Global Constraints
- Build on the **shared backend**; this component is **gated behind the `FOOD_MFG` plan** (`ZE-GATE` module→plan set in `ZenithApp.xml`) → **no-op / invisible for MARUTHI and all other tenants**.
- **Org + shop isolation mandatory:** every query/transition scopes by `organizationPartyId` AND the shop `facilityId` via `base` `OrganizationUserShopAccess`; a franchisee user sees only their own shop's orders; the window/submit transitions run outside the active-org filter → scope org+shop EXPLICITLY.
- **Window is server-enforced** against **Asia/Kolkata business date** with UTC storage; never trust a client timestamp. Store server timestamps.
- **Idempotent submission** (client idempotency key) — a retry must not create a duplicate order (AT-09).
- **Preserve the submitted cart-line sequence** unchanged in admin individual-order detail + prints; consolidation priority must NOT mutate it (FM-05, AT-02).
- PR-only to `master`; stage explicit paths; run the 4 lint guards; verify on a disposable tenant then purge.
- Mark proposed defaults (window 1140–1230, grace) as **configurable** (`FoodOrderingWindow`), not hard-coded (source-spec rule).

## File Structure
- Create: `component/zenith-erp-foodordering/component.xml` (depends-on: base, sales, inventory, contacts)
- Create: `component/zenith-erp-foodordering/entity/FoodOrderingEntities.xml` — `FoodOrderingWindow` config + OrderHeader/OrderItem food extensions.
- Create: `component/zenith-erp-foodordering/service/zenith/foodordering/OrderingServices.xml` — window check, idempotent submit, third-party create, consolidation matrix.
- Create: `component/zenith-erp-foodordering/screen/zenith/foodordering/{PlaceOrder,MyOrders,Consolidation}.xml`
- Modify: `component/zenith-erp-app/screen/zenith/ZenithApp.xml` — register the module in the `FOOD_MFG` plan's module set (one gate entry).
- Create: `docs/qa/food-ordering/{fixture.xml,qa-screen.xml,verify-ordering.groovy,README.md}`

---

## Task 1: Component scaffold + entities

**Files:** Create `component.xml`, `entity/FoodOrderingEntities.xml`. Test: `docs/qa/food-ordering/verify-ordering.groovy` (entity load check).

**Interfaces — Produces:**
- `FoodOrderingWindow` (PK `organizationPartyId`): `openMinuteOfDay` (Integer, default 1140), `closeMinuteOfDay` (Integer, default 1230), `timeZone` (default `Asia/Kolkata`), `graceMinutes` (default 0), `allowEditInWindow` (`text-indicator`).
- Extend `mantle.order.OrderHeader`: `orderChannel` (`text-short`: `Regular`|`ThirdParty`), `orderBusinessDate` (date — the IST date the order was placed), `idempotencyKey` (`text-medium`), `carryForwardFromOrderId` (id).
- Extend `mantle.order.OrderItem`: `displaySequence` (Integer — the submitted cart position; distinct from `orderItemSeqId`), `requestedDeliverySlot` (`text-short`).

- [ ] **Step 1** — write `component.xml` (copy the `zenith-erp-barcode/component.xml` shape; `depends-on` base, sales, inventory, contacts).
- [ ] **Step 2** — write `FoodOrderingEntities.xml`: the `FoodOrderingWindow` entity + two `<extend-entity entity-name="mantle.order.OrderHeader">` / `OrderItem` blocks with the fields above (all nullable/additive → safe column adds; follow `SalesEntities.xml`'s extend-entity style).
- [ ] **Step 3** — register the component so Moqui loads it (add to the runtime component list the same way the other `zenith-erp-*` are loaded).
- [ ] **Step 4 — QA:** boot a disposable stack; assert the new columns exist (`\d order_header` shows `order_channel`, `idempotency_key`; `\d food_ordering_window` exists) and existing orders read NULL for the new fields (no-op-safe).
- [ ] **Step 5 — guards + commit:** `feat(foodordering): component scaffold + ordering-window config + order food extensions`.

## Task 2: Server-enforced ordering window

**Files:** Create `OrderingServices.xml` (`check#OrderingWindowOpen`). Test: `verify-ordering.groovy`.

**Interfaces — Produces:** `zenith.foodordering.OrderingServices.check#OrderingWindowOpen` — in: `organizationPartyId` (req); out: `isOpen` (Boolean), `businessDate` (the IST calendar date orders are OPEN for = next day), `nextDeliveryDate`, `reason`.

- [ ] **Step 1** — write the service. Load `FoodOrderingWindow` (defaults if none). Compute now in `Asia/Kolkata` (`java.time.ZonedDateTime.now(ZoneId.of(win.timeZone))`); `minuteOfDay = hour*60+minute`. `isOpen = minuteOfDay >= openMinuteOfDay && minuteOfDay <= closeMinuteOfDay + graceMinutes`. `businessDate`/`nextDeliveryDate` = today+1 (IST). Return `reason='Orders open 19:00–20:30 IST'` when closed. Never read a client clock.
- [ ] **Step 2 — QA:** monkeypatch via an injectable "now" param for the test (add optional `nowOverride` Timestamp, used only when `System.getProperty('food.qa.disposable')=='true'`): assert open at 19:30 IST, closed at 18:59 and 20:31, and `nextDeliveryDate == IST today + 1`.
- [ ] **Step 3 — commit:** `feat(foodordering): server-enforced Asia/Kolkata ordering window`.

## Task 3: Idempotent order submission + third-party orders

**Files:** `OrderingServices.xml` (`submit#FoodOrder`, `create#ThirdPartyOrder`). Test: `verify-ordering.groovy`.

**Interfaces — Produces:**
- `submit#FoodOrder` — in: `organizationPartyId`, `facilityId` (shop, req), `customerPartyId`, `idempotencyKey` (req), `lines` (List of `{productId, quantity, requestedDeliverySlot}` in cart order); out: `orderId`, `created` (Boolean).
- `create#ThirdPartyOrder` — admin only; in: customer name/contact/address, `lines`, `committedDeliveryDate`, `slots`; out: `orderId`.

- [ ] **Step 1** — `submit#FoodOrder`: (a) assert the caller's shop access to `facilityId` (`OrganizationUserShopAccess`); (b) **idempotency** — if an `OrderHeader` with this `organizationPartyId`+`idempotencyKey` exists, return it with `created=false`; (c) assert `check#OrderingWindowOpen().isOpen` (else error with its `reason`) for `orderChannel='Regular'`; (d) create the order via the existing `zenith.sales.SalesInvoiceServices.create#SalesOrder` (confirm its in/out params) with `facilityId`, `deliveryDate=nextDeliveryDate`, `orderChannel='Regular'`, `orderBusinessDate`, `idempotencyKey`; (e) add each line **preserving cart order** — set `displaySequence = index+1` on each `OrderItem` (and let `orderItemSeqId` follow). Return `orderId, created=true`.
- [ ] **Step 2** — `create#ThirdPartyOrder`: admin-gated (`check#ModuleWriteAccess`/ADMIN); creates an `OrderChannel='ThirdParty'` order with the committed delivery date/slots, **no window restriction**, flagged third-party; same consolidation/ledger as regular (FM-15–19).
- [ ] **Step 3 — QA:** submit 3 lines in order A,C,B → order has `displaySequence` A=1,C=2,B=3 (unchanged); re-submit the **same `idempotencyKey`** → `created=false`, still one order (AT-09); submit at a closed time → error; third-party create outside the window → succeeds.
- [ ] **Step 4 — commit:** `feat(foodordering): idempotent next-day submission + third-party orders`.

## Task 4: Demand-consolidation matrix

**Files:** `OrderingServices.xml` (`get#ConsolidationMatrix`). Test: `verify-ordering.groovy`.

**Interfaces — Produces:** `get#ConsolidationMatrix` — in: `organizationPartyId`, `deliveryDate` (req); out: `rows` (one per shop facility: `facilityId`, `facilityName`, `cells:[{productId, productName, quantity}]`), `columnTotals` ([{productId, quantity}]), `products` (ordered column list).

- [ ] **Step 1** — write it: find all `OrderHeader` for the org with `deliveryDate` = param, status submitted/confirmed, `orderChannel in ['Regular','ThirdParty']`, **plus carry-forward** (orders with unfulfilled remaining qty for an earlier date — join on `carryForwardFromOrderId`/open status). Group OrderItem `quantity` by (`facilityId`, `productId`); build shop rows + product columns + column totals. **Column order is independent of each order's `displaySequence`** (consolidation priority must not mutate the submitted sequence — FM-06/08). Org-scoped; admin sees all shops, a shop user only their own row.
- [ ] **Step 2 — QA:** 3 shops ordering the same SKUs → matrix cells + column totals reconcile (the spec's 450/225/125 example); a carry-forward order from a prior date is included; a shop user's call returns only their row (isolation).
- [ ] **Step 3 — commit:** `feat(foodordering): demand-consolidation matrix with carry-forward`.

## Task 5: Screens (franchisee order app + admin consolidation)

**Files:** `screen/zenith/foodordering/{PlaceOrder,MyOrders,Consolidation}.xml`. Test: render on /apps (+/qapps if used).

- [ ] **Step 1 — PlaceOrder** (franchisee, lightweight): shows the window state from `check#OrderingWindowOpen` (open/closed + next delivery date), a product picker (org catalog from `inventory`, availability), quantity + slot, a cart that **preserves add order**, and a Submit that calls `submit#FoodOrder` with a generated `idempotencyKey` (one per cart) via a `moquiSessionToken` POST. Big touch targets, plain labels (spec usability).
- [ ] **Step 2 — MyOrders** (franchisee): the shop's orders (today + pending), each showing its lines **in `displaySequence` order**; read-only after cutoff.
- [ ] **Step 3 — Consolidation** (admin): the matrix from `get#ConsolidationMatrix` for a chosen delivery date; shops as rows, products as columns, totals; product pinning/reorder affects only the column view, never any order's `displaySequence`.
- [ ] **Step 4 — QA:** render each as a shop user and as admin on a disposable tenant; confirm shop-scoping (a shop user cannot see another shop's orders or the full matrix) and that the window state renders correctly.
- [ ] **Step 5 — commit:** `feat(foodordering): franchisee order app + admin consolidation screens`.

## Task 6: Plan-gating + end-to-end

**Files:** Modify `component/zenith-erp-app/screen/zenith/ZenithApp.xml` (add `foodordering` to the `FOOD_MFG` plan's module set via the `ZE-GATE` mechanism). Test: `docs/qa/food-ordering/verify-ordering.groovy` (full AT-02/AT-03 E2E).

- [ ] **Step 1** — add the `FOOD_MFG` plan and map `foodordering` into its module set (confirm against `ZE-GATE-001..004` in `ZenithApp.xml`; `check#ModulePlanAccess` takes the module set as a param). A tenant WITHOUT `FOOD_MFG` must get AccessDenied on the foodordering routes; MARUTHI unaffected.
- [ ] **Step 2 — QA (E2E on a disposable `FOOD_MFG` tenant with 2 shops):** AT-02 — window enforced (19:00–20:30), A,C,B stays A,C,B in MyOrders + admin detail, pinning a column in Consolidation doesn't reorder it; AT-03 — 3 shops × SKUs consolidate + totals reconcile, arbitrary shop count; AT-09 — duplicate submit (same key) makes no duplicate; a NON-`FOOD_MFG` tenant is denied. Purge all test data by exact ids.
- [ ] **Step 3 — commit + PR:** `feat(foodordering): FOOD_MFG plan gating + AT-02/03/09 E2E`; open a PR; note the maintainer runtime checks + that it is no-op for existing tenants.

## Self-Review
**Spec coverage:** window+sequence (T2/T3, FM-04/05, AT-02) ✓; idempotent submit (T3, AT-09) ✓; third-party orders (T3, FM-15–19) ✓; consolidation + carry-forward (T4, FM-06–09, AT-03) ✓; shop isolation (all tasks, `OrganizationUserShopAccess`) ✓; plan-gating + no-op-safety (T6) ✓; configurable window (T1) ✓.
**Placeholder scan:** confirm-points are concrete "confirm the in/out params of `create#SalesOrder`" and "confirm `ZE-GATE-001..004` wiring" — grep-then-do, not vague work. No "handle edge cases" hand-waves.
**Type consistency:** `check#OrderingWindowOpen` (→ isOpen/businessDate/nextDeliveryDate) used by `submit#FoodOrder` (T3); `displaySequence`/`orderChannel`/`idempotencyKey` fields (T1) are consistent across T3/T4/T5; `get#ConsolidationMatrix` output shape (rows/cells/columnTotals) matches the Consolidation screen (T5).
