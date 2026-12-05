# POS search and payment-entry latency

Issue #385. The change is in the existing POS client; no Rust/native dependency,
new service, schema change or financial calculation is introduced.

## Findings and change

- Cash/Split entry waited for `catalogRevision` before showing controls. Advanced
  Cash and Card/UPI also checked prices before the existing commit path repeated
  that check. Entry now waits for pending cart edits and hydrates a server-rendered
  cart if needed, then opens. `approvedPaymentFetch → confirmCatalogTender` still
  revalidates before charging; changed totals require review. Free-item approval,
  CSRF, tax checks, checkout snapshots and idempotent recovery remain in place.
- Refining an off-screen search lost the previous response and waited for another
  lookup. Matching recent rows now provide an immediate partial preview within the
  existing till/mode/catalogue scope and 30-second expiry. Current visible product
  data wins; results are deduplicated and ranked. The authoritative request keeps
  its original 35/100 ms scheduling and replaces the preview. Stock/grid lookup
  remains authoritative. Add-item still resolves its price on the server.
- `pos-terminal.js` already uses file-mtime cache busting and the till's asset
  version poll; there is no fixed `ZenithApp.xml` registration to bump for it.

## Fast Anything profiling

Fast Anything 1.5.1 scanned the exact `installCatalog`, `search`, and `gridPage`
function bodies against 10,000 synthetic Latin/Tamil products. This measures Node
CPU work, not browser/network/Groovy/SQL or overall till throughput.

```sh
node docs/qa/pos-runtime/prepare-search-profile.cjs /absolute/scratch/pos-profile
fast-anything -C /absolute/scratch/pos-profile scan --calibrate -- node workload.cjs
```

The completed calibrated run took 5.36 s under profiling and 5.20 s without it
(median of three). Search was 66.5% cumulative / 47.0% self, gridPage 28.2% / 4.9%,
installation 0.1%. Per-call medians/p95 were 0.0149/1.0899 ms for online preview,
0.0070/0.7544 ms for offline suggestions, and 0.4832/1.0954 ms for grid pages.
Fast Anything marked the nested functions unportable. Browser closures also cannot
load its Node native addon. No port was enabled: the measured CPU work did not
justify changing runtime architecture. The fixes remove demonstrated response
waits rather than claiming a Rust or end-to-end multiplier.

## Regression evidence

Before the payment change, `check-payment-entry.cjs` fails with
`saved-cart payment entry must open without a catalogue response`; after it,
nine cases pass, including queued edits, hydration, tax errors, duplicate clicks
and navigation. Before the search change, the refined off-screen Latin/Tamil
cases show no match while the response is held; after it all ten cases pass.
The preview renders in the same input event (3–19 ms observed on the author's
loaded host), while the new authoritative lookup remains pending.

`verify-pos-latency.cjs` runs real disposable bills in Normal and Advanced layouts
from both app entry points. The Quasar navigation is checked to retain its existing
registered /apps native-terminal link; direct /qapps terminal execution is not claimed. It holds catalogue responses to verify Cash/Split entry
opens without that request, then checks real Cash/Card/UPI checkout still performs
one price check normally and writes one correct tender. An injected 503 must
retry once and still save exactly once. Recovery faults are injected at Confirm,
where validation now runs: denied, unavailable and invalid prices must preserve
the held fractional/manual lines and take no payment; a rotated token must recover
through 401/200 before the correct held-bill payment. Its timing JSON is diagnostic;
there is no flaky machine-speed threshold. Both new checks are included in the
full POS acceptance suite alongside existing offline, pricing, tax, decimal,
stock, printing, tenant and payment-recovery regressions.

Physical printers, scales, payment providers and real shop latency require owner
workstation verification. No production tenant is used or changed. Rollback is a
revert of this PR; there are no native ports to disable or migrations to reverse.
