# Reversible submodule visibility

The deployment-owned list is `component/zenith-erp-app/config/submodule-visibility.json`.
It hides 16 requested sections from classic and Quasar navigation, global module search,
navigation customization and matching dashboard links. It applies to administrators too.
Existing role and subscription restrictions still apply.
The deployment-wide scope, including all tenants and platform administrators, is intentional
under the user's request. This is not a per-tenant setting.

| Module | Hidden sections |
| --- | --- |
| POS | Audit Report, Stock, Import, Printer, Offline, Barcodes, Barcode Labels |
| Inventory | Stock Aging & ABC, Gate Passes |
| Sales | Commissions, Delivery Challans |
| Purchase | Vendor Bills (ITC), Log Vendor Bill, Job Work Challan, GSTR-2B Recon, Vendor Evaluation |

Inventory Stock Levels and the dedicated Barcode module remain available. POS Stock reads
the shared inventory views. POS barcode tools and the dedicated Barcode module use the
same ProductBarcode and BarcodeLabel records. There is no data copy, migration or deletion.
Receipt printing, product scanning, POS payments and offline synchronization services are
unchanged. This is website visibility, not a new authorization rule. Existing authorized
direct URLs remain accessible.

## Restore

Remove the relevant paths from `hiddenPaths`, or set it to `[]` to restore every section.
Deploy the configuration and refresh the page. No database changes or preference resets
are required. Existing user preferences and role/plan permissions continue to apply after
restoration. There is no browser setting or public write endpoint for this policy.
If the deployment file is missing, unreadable, malformed or fails validation, the service logs
a warning and returns an empty hidden list. Navigation remains available under the existing
role and plan permissions. A missing frontend visibility helper also leaves Quasar navigation
and search working, without duplicating the policy in the navigation script.

## Reused code

Fresh upstream master was searched before implementation. Existing per-user navigation
preferences do not supply a deployment-wide policy. The new read-only configuration service
extends SidebarServices. It is shared by the shell, role-navigation metadata and the existing
HomeDashboardServices quick-action catalogue. The existing qapps-nav search/subnavigation
and saas-menu-filter bootstrap consume the same policy. Business entities and services,
including the inventory views and BarcodeServices, are unchanged.

## Localhost verification

The run in `verification.json` used a separate H2 runtime containing existing synthetic
POS_QA_A fixtures, with email, scheduling and external search disabled. No production database
was connected and no billing writes were performed. The optional snapshot transition reads
only this named synthetic organization and its named QA user's navigation preferences.
Every snapshot query has a limit and stable ordering.

1. Start an isolated runtime whose parent directory is `hidden-submodules-runtime`, with
   `-Dpos.qa.disposable=true`. Overlay the changed app component.
2. Install `VisibilityQa.xml` only in that runtime under
   `runtime/component/zenith-erp-pos/screen/zenith/pos/Pos/VisibilityQa.xml`.
3. Use the existing `pos.qa` fixture user, POS_QA_MANAGER, with ZENITH_ADMIN membership and
   active organization POS_QA_A. Supply its password through `VISIBILITY_QA_PASSWORD`.
4. Set `VISIBILITY_QA_RUNTIME` to the isolated runtime, `VISIBILITY_QA_OUT` to an evidence
   directory and optionally `VISIBILITY_QA_BASE` to its loopback origin (default port 18172).
   Run `node docs/qa/submodule-visibility/verify.cjs` with Playwright installed.
5. The script temporarily changes only the isolated runtime's configuration, verifies
   restoration, compares the bounded snapshots and restores the original file in `finally`.
   It exports counts and assertions, never raw records or credentials.
   It also checks malformed JSON, missing/null hiddenPaths, non-string paths, duplicates,
   invalid routes, oversized lists and a missing file. Every failure case must return the
   empty policy, keep both shells available and preserve the recorded data.

To exercise a failed frontend helper load, point only the disposable runtime's
`ZenithApp.xml` visibility-helper URL at a nonexistent JavaScript file and restart that runtime.
Check real Quasar navigation and global search, then restore the original runtime file and
restart. The expected failed resource request must not produce a navigation TypeError.
Never apply this fault injection to the source configuration or a deployed tenant.
The recorded `review-fallback.json` run intentionally received HTTP 404 for the substituted
helper URL. Quasar rendered all 23 original POS tabs, returned seven barcode search results,
and opened the dedicated Product Barcodes page through a result. No browser console errors
were recorded. The valid helper URL and the 16-section policy were then restored.

The recorded comparisons cover 39 products, 31 stock assets, 5 barcodes, 13 sales invoices
and 1 purchase invoice. This fixture contains zero label and navigation-preference records,
so those comparisons verify no records were introduced but do not exercise populated cases.
The script seeds no records and leaves the existing fixture intact.

Manual browser checks on both `/apps` and `/qapps` confirmed the requested sections are
absent, the POS customizer omits them, barcode search finds the dedicated module, Inventory
Stock Levels opens, and the Barcode dashboard still displays the existing five barcodes.
Sales and Purchase navigation were also checked, including a hidden Purchase dashboard
link. The shared helper handles anchors inserted later by SPA navigation.

Four repository lint guards, changed-XML parsing and JavaScript syntax checks are required
before commit. GitHub acceptance is separate from the recorded localhost results.

## Synchronization with the unified purchase workspace

The latest upstream replaces the old Vendor Bills and Log Vendor Bill tabs with Purchase Invoices. Conflict resolution preserves that upstream change and the new Integrations tabs, while retaining the deployment visibility policy. Removing the hide list restores the 14 current matching tabs and keeps Purchase Invoices available. It does not recreate the two retired tabs. Their paths remain in the reversible policy for legacy entry points. The Quasar navigation asset version advances to 72 so the merged script is loaded.

The repeated localhost suite passed all 22 checks against this merged source. Additional real-browser controls passed with the visibility helper returning HTTP 404 and with the helper restored. Quasar sidebar and Billing Terminal remained available with no page JavaScript errors. Existing synthetic fixture counts matched before and after configuration faults and restoration. Populated label/preference cases remain unclaimed.
