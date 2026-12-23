# Stock valuation at purchase price with receipt-cost fallback

Issue #591. This is a read-only display policy, shared by inventory dashboards,
stock rows and exports, product/warehouse details, aging, expiry risk/alerts,
POS stock and Copilot's stock-value context.

For each positive on-hand inventory asset, use the owning product's
`purchasePrice` when present, including zero. Otherwise retain the asset's
`valuationRate`, then `acquireCost`, before using the product's `mrpAmount`.
Missing all prices contributes zero. Invalid legacy negative prices are treated
as unavailable. Sum full-precision amounts before formatting. Product selling
MRP, receipt acquisition costs, stock quantities and issued documents are not
rewritten. Receipt cost editors retain their acquisition-cost default.

## Native regression

Use an isolated Moqui 4 runtime with this checkout's Zenith components and its
normal framework/Mantle dependencies. Do not use an existing tenant database.
`boot.groovy` requires `-Dstock.value.qa.disposable=true` and accepts only the
named memory database or the runtime's exact `db/stock-value-qa` database.

Create a test-only Moqui config with the normal component declarations and:

```xml
<default-property name="entity_ds_url" value="jdbc:h2:mem:stock-value-qa;DB_CLOSE_DELAY=-1"/>
```

Run `groovy.ui.GroovyMain docs/qa/stock-value-cost/boot.groovy` on the runtime
classpath, setting `moqui.runtime` and `moqui.conf`. Default mode `verify`
loads public seed data and the existing disposable purchase fixture,
creates exact `STV_QA_` mechanical arithmetic fixtures, verifies and purges them,
drains workers, then destroys the memory database/runtime. It does not contact
a model, send an alert or write any real tenant data.

Native assertions exercise the production helper, actual screen calculation blocks
and native aging/expiry services: purchase/MRP precedence, zero/missing prices,
ownership, warehouse and facility-less stock, fractional precision, immediate
product-price changes, unchanged lot costs/issued controls, and 501-record paging
and batched lookups. The independent expected fixture total is **701.01**.
The review regression also activates owned assets with null/mismatched product
ownership: the dashboard retains their units and own receipt costs, and never
reads the foreign product's price. Existing product-detail access guards remain.
With no active organization, dashboard stock reads fail closed, including legacy
assets that have no owner.

`verify-po-delta.groovy` creates two disposable approved PO lines and receives them
through the native `ReceiptServices.receive#Stock`. Each receives 2 units at cost
80, with MRP 100; one product has purchase price 50 and the other has no purchase
price. The stored receipt-cost basis is 160 per row. Revised values are 100 and
160, so the total changes **320 → 260 (−60)**; missing product cost never jumps
to the 200 MRP value. This writes ignored `tmp/stock-value-review-delta.json`, then
rolls back its own disposable transaction (receipt ledger details are immutable).
It asserts the exact captured PO/asset IDs are absent afterward; no ledger guards
or foreign keys are bypassed.

## Disposable browser verification

For HTTP verification only, use a new file database under the owned runtime and
set `stock.value.qa.mode=seed`. Never reuse another task's database. This also
loads the existing POS fixture types/data. Compile `StockValuePreviewLauncher.java`
against the runtime libraries and launch from that runtime's parent directory
with the disposable property and runtime/config settings. It binds HTTP to
`127.0.0.1:18215` and the read-only probe connection to `127.0.0.1:19315`.

`verify-browser.cjs` expects the isolated runtime in `tmp/stock-value-check` (or
`STOCK_VALUE_QA_ROOT`) and
an available Playwright installation. Run it from this checkout. It verifies
both `/apps` and `/qapps`, CSV/XLSX parity, dashboard/product/warehouse/aging/expiry
values and JavaScript errors. It then executes the exact CI regression below.
Evidence goes to ignored `tmp/stock-value-browser-evidence`.

After verification, stop only this launcher, run the guarded boot script with
`stock.value.qa.mode=cleanup`, confirm exact-ID cleanup, and remove only the owned
database files after all handles close. The seed/demo containers are disposable.

## CI regression

`docs/qa/pos-runtime/verify-stock-value-cost.cjs` runs in the existing full POS
acceptance suite. It uses the established disposable B-shop product, saves
purchase cost 50, zero and blank through the native product editor, checks stored
state and both Stock Levels/POS stock surfaces against independent SQL, verifies
unchanged quantities/lot costs, and restores the original field in `finally`.
The existing B-shop lot carries receipt cost 80, so blank purchase price must retain
80 rather than jump to MRP 100. Native/browser fixtures independently cover the
MRP fallback for lots with no receipt cost. No production QA transition or relaxed
assertion is added.
