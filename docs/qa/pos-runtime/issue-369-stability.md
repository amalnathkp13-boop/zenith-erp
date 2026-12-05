# Issue #369: POS acceptance stability

This change is test-harness-only. Financial, organization-isolation, queue-ownership and exactly-once assertions remain enabled. No global timeouts are increased and no checks are skipped.

| Reported failure | Finding / correction |
| --- | --- |
| `verify-dashboard-today.cjs:35` | Run 46927293366 waited for the obsolete `.zcrm-period-active` selector. Current master already selects the dashboard's `aria-current` link (commit ed0eef51); retain that correction rather than add retries around a nonexistent element. |
| Shop dashboard expected absolute `1` sale / `57` digital | Existing Store registration is retained. Capture a separate baseline for each scoped shop and verify exact `+1` sale / `+57` net digital deltas, including combined-view reconciliation. Explicit active-shop assertions remain. |
| Payment-complete offline batch returned a transient `40P01` with partial acknowledgements | Accumulate explicit acknowledgements across at most two retries. Retry only reported deadlocks or explicit backlog continuation; authorization, validation, foreign IDs and unexplained missing IDs still fail immediately. The real DB still must contain all five completed sales exactly once. |
| CRM quick actions were not clickable during scrolling/hydration | Scroll the actual link into view, require its hit target to be unobscured, and use Puppeteer's stable locator click before asserting each real dialog form. |
| Follow-up Result picker selected a neighbouring option in one repeated run | Scope readiness to the combobox's controlled listbox, wait for opening animation/positioning and verify the intended option receives pointer hits before clicking its role=option node. Preserve the immediate exact-result and rapid Notes-click assertions; record pointerdown/click targets on failure. No post-selection delay or forced value is added. |
| Product save timed out waiting for full page load after correcting an Item Code | Wait for DOMContentLoaded, then retain the existing exact editor-field, barcode, MRP and decimal-price persistence assertions. A controlled held-image test proves a usable saved editor can remain before full load. The old CI failure lacked final-page evidence, so its exact cause is not claimed; future failures record sanitized POST/result, final URL, validity, busy/status and a screenshot. |
| Checkout reload timed out waiting for network idle | Wait for DOMContentLoaded, the real cart engine binding and the visible quantity control. A controlled held-background-request proof exercises the actual reload helper. Existing invalid-quantity, persisted quantity/total and layout assertions remain unchanged. |
| Offline workspace `.aj-mode` was absent after reconnect/disconnect | Wait for the real offline engine to be active and unpaused after each disconnect, before adding products or selecting a mode. |

Local proof: the bounded acknowledgement unit cases pass; the actual updated CRM quick-action block opens all four forms in both `/apps` and `/qapps` on the disposable local preview. Runtime POS proof is recorded in staging acceptance on this branch. Do not consider repeated-run stability complete until three full POS-profile runs of the same candidate pass consecutively.

Run the focused deterministic checks:

```sh
node docs/qa/pos-runtime/check-sync-acknowledgements.cjs
POS_QA_CHROME=/path/to/chrome node docs/qa/pos-runtime/check-product-form-readiness.cjs
```

The normal staging suite continues to assert queue draining, complete-bill count, one persisted import for each offline ID, payment/GST amounts, shop scope and combined totals. Existing fixture teardown and isolation guards remain unchanged.
