# POS exact-code resolution regression

## Reproduced fault

Using only disposable synthetic organizations, the baseline put product-name prefixes before an exact item code and applied the 60-row limit before reaching the exact item. Bare Enter could add the first partial local or remote suggestion. Offline scan also selected the first fuzzy match. A lowercase code did not resolve its uppercase stored identity.

The baseline failures are recorded in `baseline-failures.json`. The production browser handler additionally reproduced wrong-item addition before a lookup reply. No production database or customer screenshots were used.

## Fixed behavior

- Complete, case-insensitive codes resolve through the authoritative scanner boundary, preserving leading zeroes and punctuation.
- Bare Enter never adds an arbitrary partial suggestion. Product-name search remains available through clicking or Arrow Down plus Enter.
- Exact current item IDs and active barcode aliases rank before name prefixes and remaining matches, before pagination.
- Duplicate, inactive, future, expired and unknown scan codes leave the cart unchanged.
- Cached offline item codes and product IDs use exact resolution and reject ambiguity.
- Existing terminal JS URLs use the file modification time for cache invalidation.

## Local evidence

- `code-search.json`: 33 passing runtime/API/browser/independent database checks, including both `/apps` and `/qapps` server surfaces and persisted browser entry of four distinct literal codes.
- `keyboard.json`: 27 passing tests executing the production browser handler, including pending previews, deliberate selection, stale results and scope invalidation.
- `refinement.json`: 10 passing cache, refinement and Tamil matching tests.
- `catalog-cart.json`: 37 passing existing catalog, authorization, price, cart hydration and rapid editing checks.
- `normal-layout.json`: 54 passing normal-layout and responsive checks.
- `checkout.json`: 71 passing checkout, totals, keyboard, held-cart and responsive checks.
- Existing offline cart regression passes, including exact codes, case, ambiguity, partial-code rejection, draft durability and checkout recovery.
- JavaScript syntax, changed XML parsing, four repository guards and whitespace checks pass.
- Independent read-only review found no introduced defects.
- `exact-code-search.png`: synthetic live terminal shows four correctly resolved products and the exact-code suggestion before unrelated name-prefix suggestions.
- `synthetic-cpu.json`: production cache functions with 10,000 synthetic products. Online-preview p95 2.20ms, offline-suggestion p95 1.72ms and offline-grid p95 2.17ms. These are CPU-only measurements, not end-to-end latency claims.

Runtime tests used the candidate components over the clean staging image, a disposable PostgreSQL tmpfs database, and loopback port 8081. `teardown.json` confirms zero remaining test containers or volumes. The existing user review stack on port 8080 was preserved. GitHub staging runs the complete POS suite plus `verify-code-search.cjs`; final check and teardown status belong to the PR.

## Reproduction commands

Set `NODE_PATH` to the installed Playwright directory and `POS_QA_CHROME` to the installed browser. Start the guarded disposable POS staging fixture using the repository workflow, then run:

```sh
node docs/qa/pos-runtime/check-search-keyboard.cjs
node docs/qa/pos-runtime/check-search-refinement.cjs
node docs/qa/pos-runtime/verify-offline-cart.cjs
POS_QA_SKIP_INITIALIZE=true node docs/qa/pos-runtime/verify-code-search.cjs
```

The last command requires `POS_QA_BASE` on loopback, `COMPOSE` pointing to the disposable stack and the initialized synthetic POS fixture. Omit the skip flag only for a freshly seeded stack. Never install the QA screen on a production runtime.

## Limits

The existing offline exporter supplies only the primary cached item code and product ID, not rich alternate barcode activation metadata. This change does not add an alternate-barcode export feature. Name and alternate-barcode selections online use the current authorized catalog. No real bills were issued, modified or renumbered.
