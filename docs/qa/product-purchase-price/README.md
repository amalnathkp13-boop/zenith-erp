# Product purchase-price verification

Inventory's New Product dialog and Edit Product form now persist a nullable `Product.purchasePrice` independently of `mrpAmount`, accepting up to two decimal places on both forms. Existing products remain unset until entered; no backfill is required. The normal Moqui schema update must add the nullable `PURCHASE_PRICE` currency column before deployment. Purchase-price editing follows the existing Inventory access checks, form transaction and CSRF protection.

The creation dialog places Purchase Price beside MRP and retains the current form styling. The edit form shows its own editable Purchase price field in Pricing & tax. Its content background is white; shared navigation is unchanged. This change does not recalculate supplier invoices, buying price lists, stock valuations or selling prices.

## Disposable runtime checks

The rebased loopback acceptance run passed 57 checks using actual form submissions and a separate SELECT-only H2 connection. Coverage includes both `/apps` and `/qapps`, creation/persistence/reload, updating purchase price while preserving MRP, omitted/blank/zero values, invalid amounts, CSRF and foreign-product rejection, white backgrounds, and layouts at 390, 768 and 1440 pixels. The test waits for dialog initialization/transition completion before entering data and verifies each field before submission. No browser JavaScript errors occurred. All four repository guards, changed XML parsing and existing editor structure/save-response checks pass.

`fixture.xml` contains only synthetic organizations, a disabled QA account and mechanical sample amounts. Load it after tracked seed/demo data in an isolated Moqui runtime. Enable the QA account using only the public Moqui demo account hash; never use customer credentials. Bind HTTP to loopback and H2's diagnostic TCP server to `127.0.0.1:19103`. Use a disposable database file named `product-preview`, with scheduled jobs, email and search indexing disabled.

With Node/Playwright and Java available, set `PRODUCT_QA_DISPOSABLE=true`, `PRODUCT_QA_BASE`, `PRODUCT_QA_JAVA`, `PRODUCT_QA_H2`, `PRODUCT_QA_DB_URL`, `PRODUCT_QA_PASSWORD` and optionally `PRODUCT_QA_CHROME`, then run:

```text
node docs/qa/product-purchase-price/verify.cjs
```

The database URL must use the loopback H2 diagnostic port and end in `product-preview;IFEXISTS=TRUE`. The verifier checks the exact synthetic fixture before writes and compiles the SELECT-only probe. Output/session files go to ignored `tmp/` and must not be committed. The suite creates synthetic sample products; destroy the whole disposable database after the requested preview is finished. Never install diagnostic helpers on a deployed customer runtime.

## Catalogue reference layout

The product list now explicitly uses a white content background in light mode on both shells. Bootstrap content padding and New Product button dimensions match the Quasar reference. These rules apply only while `productCatalog` exists; navigation and the edit form keep their existing independent styling.

Run `node docs/qa/product-purchase-price/check-catalog-layout.cjs` with the same loopback credentials and Chrome settings to verify the background, original blue header, spacing/button sizing, creation field, saved edit value and responsive list. The check passed on both shells and at 390/768 pixels without JavaScript errors.

## PR cleanup evidence

After the requested preview was accepted, its isolated JVM was stopped and the exact disposable database files were removed. Verification found zero remaining `product-preview` database files and no HTTP/H2 listeners on the preview ports. No shared or production database was accessed. The preview can be rebuilt from the synthetic fixture if needed.

## Purchase-price precision regression

The precision regression passed 14 checks by executing the actual editor XML validation script in an isolated Groovy binding, without a database or HTTP server. It verifies exact two-decimal values, bounds, omitted/blank/zero input and rejection of three/four/six decimal values before storage. This complements the native-form/SQL assertions; it prevents database-scale rounding while leaving existing MRP/reorder validation unchanged. Run `check-purchase-price-validation.groovy` from the repository root using the existing Moqui/Groovy classpath.

## PR #537 review follow-up

Rebased onto master `3704b009`, preserving the higher theme/catalogue stylesheet versions. The title describes catalogue layout; category behavior is unchanged. The edit form retains the existing MRP currency styling.

Product create/update pre-service SECAs now call one shared `validate#ProductPurchasePrice` validator. Non-null purchase prices must be non-negative, fit 12 whole digits and have cent precision. Redundant trailing zeros from stored currency values are accepted, so a value such as `95.5000` can round-trip through entity CRUD without changing its amount. Null/omitted prices remain optional, and unrelated writes remain unchanged. This closes the service-write gap noted in review without adding queries, changing access checks or affecting selling prices.

`check-purchase-price-services.groovy` passed 25 checks against native Moqui services and the isolated product-preview database: valid create/update, zero, null clearing, omitted values, stored currency/full-record round trips, rejected negative/excess-precision/oversized/malformed inputs on both write paths, unchanged MRP and a foreign control record. Each attempt runs in a separate caller transaction; exact synthetic guard-test IDs are removed and verified absent afterward. This is a disposable runtime test, not a production diagnostic.
