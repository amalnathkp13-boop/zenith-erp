# Company stock-valuation policy (PR #592 / issue #591)

Existing companies keep their existing valuation rules. The company setting
`STOCK_VALUE_PURCHASE_PRICE` is **off unless its value is exactly `Y`**. No seed,
migration, receipt or product edit turns it on.

## Administrator workflow

1. Open **Settings → Company Setup → Stock valuation (active company)**.
2. Choose **Review stock valuation impact**. This is read-only and covers all
   warehouses in the active company. It shows legacy and proposed inventory values,
   their delta, products with a non-null purchase price and positive stock, lots
   with a zero-filled cost, and lots without accessible owned product metadata.
3. After reviewing those numbers, select **Prefer product purchase price** and save.
   The server checks administrator rights and actual company membership. A posted
   organization ID cannot redirect this setting to another company.
4. Opted-in stock values use positive product purchase price → positive lot
   valuation rate → positive acquisition cost → positive lot MRP → positive product
   MRP → unvalued zero. Zero-filled costs never erase a fallback value.
5. **Keep existing valuation** restores the legacy rules immediately. Neither
   action rewrites stock quantities, receipt costs, purchase prices or issued bills.

The stock-value policy affects dashboard/warehouse/product totals, Stock Levels and
CSV/XLSX, Aging/ABC, Expiry Risk/alerts, POS stock totals and Copilot. A later purchase
invoice that updates the product purchase price affects existing-lot display values
only when that company has opted in. Receipt cost editors remain independent.

## Default-off compatibility

Master has different historical rules: inventory uses receipt cost then product MRP;
Aging also accepts lot MRP and rounds per lot; POS uses its existing MRP summary;
Expiry Risk historically accepts an explicit zero receipt cost. Those existing rules
remain in the default-off path. The opted-in policy uses strictly positive costs
and lot-MRP precedence consistently. The compatibility-only Expiry zero rule is
never used by the opted-in policy or for an inaccessible catalog product.

Owned physical lots are retained when their product owner is null/mismatched.
Their own receipt cost or lot MRP can be used; foreign product names, prices and
other metadata are never loaded. Warehouse fallback rows do not link to a foreign
product editor. Missing active-company selection fails closed.

## Native verification

Use an isolated Moqui 4 runtime with this checkout's Zenith components and normal
framework/Mantle dependencies. Never use an existing tenant database.

Capture actual master source (not a second implementation of the formula):

```powershell
python docs/qa/stock-value-cost/capture-baseline.py origin/master
```

`capture-baseline.py` writes only nine source files and the exact revision into
ignored `tmp/stock-value-baseline`. `calculators.groovy` compiles the actual screen
and service calculation blocks from both trees. `verify-equivalence.groovy` compares
**48 scenarios × nine surfaces** with the opt-in off: null/zero/positive purchase
prices, zero/null/positive receipt costs and differing lot/product MRPs. It also
checks master Aging's per-lot fractional rounding. No golden calculator is copied
into production code.

Run `groovy.ui.GroovyMain docs/qa/stock-value-cost/boot.groovy` on the isolated runtime
classpath with `-Dstock.value.qa.disposable=true`, `moqui.runtime`, and `moqui.conf`.
The config must name `jdbc:h2:mem:stock-value-qa;DB_CLOSE_DELAY=-1` or the owned
runtime's exact `db/stock-value-qa` file. Default mode verifies then destroys the
memory database. It loads only public seed data and disposable QA fixtures.

The mechanical fixture has legacy inventory value **1,340** and opted-in value
**1,321.01** (its independent lot MRP and zero purchase-price cases are intentional).
Tests cover both policy states, invalid settings/missing company, private impact
counts, existing service totals, all missing-product consumers, 501-row keyset
paging/batches, and unchanged quantities/costs/issued controls.

`verify-po-delta.groovy` receives two actual approved PO lines through native
`ReceiptServices.receive#Stock`: each is 2 units at cost 80, MRP 100; product purchase
prices are 50 and blank. **Default off: 320 → 320 (zero delta). Opt-in: 320 → 260
(−60)**. Its own transaction is rolled back, and captured PO/asset IDs are verified
absent. Immutable receipt ledger records and FK guards are preserved.

`verify-direct-invoice.groovy` also executes the real direct-purchase-invoice receipt
service: receiving 2 units at 75 updates the product purchase price to 75. With
opt-in off, the legacy total increases only by the new receipt value 150; old lots
are not repriced. Opt-in then applies the new price explicitly. A retry creates
no duplicate stock. The entire invoice/receipt/price-audit transaction is rolled
back and captured IDs are verified absent.

Evidence is written only to ignored `tmp/stock-value-equivalence.json`,
`tmp/stock-value-review-delta.json` and `tmp/stock-value-direct-invoice.json`. QA performs no production access. An owner can
use the private impact preview for the real company's counts before enabling it;
no production count or policy approval is claimed by these synthetic tests.

## Browser and CI verification

Use boot mode `seed` only with a new owned file database; compile and start
`StockValuePreviewLauncher.java` from that runtime's parent directory. It binds
HTTP only to `127.0.0.1:18215` and the read-only DB probe to `127.0.0.1:19315`.
`verify-browser.cjs` uses `tmp/stock-value-check` or `STOCK_VALUE_QA_ROOT`, with an
available Playwright installation. It verifies both shells, settings/impact preview,
policy enable/disable, CSV/XLSX parity, dashboard/product/warehouse/Aging/Expiry,
and JavaScript errors. It then runs the exact POS CI regression.

`docs/qa/pos-runtime/verify-stock-value-cost.cjs` uses the existing disposable B-shop
fixture and native administrator policy/product-edit workflows. With purchase cost
50, zero and blank, it verifies default-off legacy totals and opted-in totals on
both Stock Levels and POS stock. Zero purchase price falls back to receipt cost 80.
It checks cross-company isolation, invalid input, unchanged quantities/receipt costs
and restoration of the original purchase price and effective policy in `finally`.
The full CI stack is destroyed afterward and records container/volume teardown.

After local browser verification, stop only the owned launcher; run boot mode
`cleanup`, confirm exact-ID fixture removal, and dispose only the exact owned
`stock-value-qa.mv.db` / trace files after handles close.
