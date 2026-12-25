# Shared-shell and customer-export performance

Issue #618. Adapted the supplied IdeaERP caching guide to this application's
Moqui/Quasar architecture. This change targets shared page assets, reference
lookups, and the POS customer export. It does not add a second client data layer
or a Redis dependency to an application that already has native entity caches
and an IndexedDB POS workspace.

## Changes

- Preserve the existing CSS order and head/footer script groups in three
  content-addressed bundles. Keep the original source files editable. Remove the
  redundant external Material Icons stylesheet; the theme already declares the
  self-hosted icon fonts. External text-font imports are retained and hoisted to
  the beginning of the CSS bundle.
- Only generated, whitelisted public bundle filenames receive a one-year
  `public, immutable` policy. Support ETag/Last-Modified conditional requests and
  HEAD; unknown names return 404/no-store. Remove session-token and Set-Cookie
  headers from these public responses. Authenticated HTML/JSON is not made public.
- Opt read-only CompanySettings and CountryConfiguration lookups into bounded
  native caches (300 seconds; maximum 1,000 settings lists, 2,000 individual
  settings and 256 country configurations). Company settings queries retain the
  organization condition. Entity defaults remain unchanged so write callers do
  not unexpectedly receive immutable cached EntityValues.
- Native invalidation runs during entity writes. Entity ECA rules clear these
  reference caches again after transaction completion, including rollback, to
  remove data refilled while a transaction was pending. They enlist once per
  entity type per transaction. This additional completion hook clears local JVM
  caches; a deployment with several application JVMs needs cross-node completion
  invalidation before enabling these reference read caches there. Direct SQL
  updates bypass entity invalidation and require an explicit cache clear.
- Scope customer selection in SQL before loading names. Batch person/contact/
  telephone reads in groups of 500. Preserve the existing authoritative customer
  tax-registration service and output fields. Prices, tax calculations, stock,
  payments, and issued documents gain no new cache.

## Observed comparison

Same disposable PostgreSQL/Moqui runtime and synthetic data; Chromium, 1440x1000,
service workers blocked, browser cache disabled, 40ms simulated latency, 10Mbps
download. Three samples per route. SQL counts exclude the measurement query and
connection probes. Raw samples are in `measurements.json`.

| Measurement | Before | After |
| --- | ---: | ---: |
| Shared CSS/head/footer registrations | 114 | 3 |
| Shared files, summed gzip bytes | 376,295 | 243,690 |
| `/apps` dashboard application-asset responses | 160 | 52 |
| `/qapps` dashboard application-asset responses | 118 | 12 |
| `/apps` dashboard median load + readiness | 3,657ms | 3,045ms |
| `/qapps` dashboard median load + readiness | 8,111ms | 2,752ms |
| Warm 100-customer workspace SELECTs | 773 | 470 |
| Warm legacy customer export SELECTs | 239 | 30 |

These local timings include network-idle/font readiness and are noisy, especially
the baseline qapps samples. They are not production service-level guarantees.
Bundling trades independent file reuse for fewer round trips: total decoded
application-asset bytes in these pages increased from 2,268,131 to 2,408,767 on
apps and 1,485,835 to 1,635,815 on qapps, despite the smaller summed gzip size of
the shared set. Module-specific duplicate registrations remain outside this
change. Both shells reuse the three bundles with zero body transfer on a warm
document navigation.

The candidate's sorted customer JSON matched the baseline byte-for-byte for
both exports: 100 synthetic customers plus the normal CI customer, with all five
foreign-company synthetic customers excluded. No billing or item codes changed.
`verification.json` records the independent HTTP, cache and browser checks.
WebKit is engine compatibility evidence, not a test on a physical iPhone.

## Build and deployment

```sh
npm ci --prefix docs/infra/assets --ignore-scripts --no-audit --no-fund
node docs/infra/assets/build.cjs
node docs/infra/assets/build.cjs --check
```

Edit the originals or `docs/infra/assets/sources.json`, then regenerate and commit
the new hashes plus SharedAssets.groovy. The repo guard rejects stale generated
files. The builder checks imports/relative CSS URLs and script-level strict
directives before concatenation. Whitespace minification preserves names and
statement syntax. Previously emitted hashes are deliberately retained for open
tabs and cached pages; do not overwrite or delete a published hashed file while
clients may still reference it. This PR includes assets in the normal component
overlay and needs no nginx/CDN rule. Configure a CDN only for these public paths.

## Reproduce safely

Use a **fresh, disposable** staging stack following the overlay/seed steps in
`.github/workflows/staging-acceptance.yml`, with project name
`ideaerp-performance-qa`, localhost port 18084, and `-Dpos.qa.disposable=true`.
Enable `pg_stat_statements` in that PostgreSQL instance and create its extension.
Retain the CI tenant A/B and terminal fixtures. Do not reuse a shop database.

Copy `PerformanceQa.xml` to the disposable component's
`zenith-erp-pos/screen/zenith/pos/Pos/PerformanceQa.xml` before starting HTTP. It is
not shipped into production; it requires the disposable JVM flag, ADMIN and
active company CITEST_ORG_A. Insert `fixtures.sql` only into that new database.
The helper changes only its exact PERF_QA_REFERENCE setting in synthetic A/B.

With Playwright available to Node and Chrome/WebKit installed:

```sh
PERF_QA_DISPOSABLE=1 PERF_QA_LABEL=baseline node docs/qa/performance/measure.cjs
# Repeat on the candidate overlay with PERF_QA_LABEL=candidate.
PERF_QA_DISPOSABLE=1 PERF_QA_WEBKIT=1 node docs/qa/performance/verify.cjs
```

The measurement runner targets the exact disposable DB container name above.
Reports/screenshots go to `/tmp/ideaerp-performance`, without storing credentials
or browser state. The lifecycle test deliberately rolls back one request and
expects its HTTP 500. After verification, remove only this stack using
`docker compose -p ideaerp-performance-qa ... down -v`. Production has not been
deployed or profiled; multi-node behavior, a large live-shop load test, printer
hardware and payment providers are outside this verification.
