# Reversible submodule visibility

The deployment-owned list in component/zenith-erp-app/config/submodule-visibility.json hides 14 sections from classic and Quasar navigation, global module search, navigation customization and matching dashboard links. It applies to tenants and administrators. Existing role and subscription permissions remain in effect.

| Module | Hidden sections |
| --- | --- |
| POS | Audit Report, Stock, Import, Printer, Offline, Barcodes, Barcode Labels |
| Inventory | Stock Aging & ABC, Gate Passes |
| Sales | Commissions, Delivery Challans |
| Purchase | Job Work Challan, GSTR-2B Recon, Vendor Evaluation |

The deprecated FindPurchaseInvoice/CreatePurchaseInvoice paths are excluded. They also serve the current unified purchase workspace, its New Bill / New Purchase Invoice links and dashboard quick actions. Keeping them visible preserves normal bill creation, list access and ITC capture. The upstream removal of the two old navigation tabs remains intact.

Inventory Stock Levels and the dedicated Barcode module remain available. Their existing shared records are retained. Printing, scanning, billing and offline synchronization services are unchanged. Direct routes remain subject to their existing authorization.

## Recovery and review decision

Remove paths or set hiddenPaths to [] and redeploy to restore visibility. Existing data and saved preferences are retained. A missing/unreadable/malformed/invalid configuration logs a warning and returns an empty policy. Client JSON parsing and path-shape validation also return [] on invalid input. A missing helper leaves Quasar navigation usable.

Role sections that were originally empty remain unchanged. Sections whose existing screens are all hidden by this policy are omitted.

Repository-owner approval is still required for applying the remaining 14-path policy globally, including GSTR-2B Recon, Job Work Challan, Delivery Challans and Bill Audit Report. Technical verification does not supply that business approval. Keep the PR draft pending that decision and current-head CI.

## Reused implementation

The existing SidebarServices supplies the shared read-only policy. Classic shell, role navigation, HomeDashboard quick actions, Quasar navigation and saas-menu-filter consume it. No business query, data migration or new access rule is introduced.

## Current localhost evidence

Use a disposable H2 runtime named hidden-submodules-runtime with pos.qa.disposable=true and existing POS_QA_A fixtures. Install VisibilityQa.xml only into that runtime at runtime/component/zenith-erp-pos/screen/zenith/pos/Pos/VisibilityQa.xml. Never install this helper in a deployed tenant.

Provide VISIBILITY_QA_PASSWORD, VISIBILITY_QA_RUNTIME, VISIBILITY_QA_OUT and optionally VISIBILITY_QA_BASE to verify.cjs. The script restores the original configuration in finally and reads bounded snapshots only.

- 24 assertions cover the 14-path policy, bill-route exclusions, originally empty and newly emptied role sections, module visibility, restore and eight configuration fault cases.
- 18 real-browser checks on /apps and /qapps prove the New Purchase Invoice link opens the unsaved editor, both purchase routes remain visible, five malformed-client cases fail open, and valid policy restoration works.
- Client fault injection occurs only in the test browser. No bill is submitted and no business data is written.
- Before/after synthetic counts remain 39 products, 31 stock assets, five barcodes, 13 sales invoices and one purchase invoice. Labels and preferences are empty in this fixture, so populated-case testing is not claimed.
- Prior missing-helper browser results remain historical evidence. Current verification.json and review-rereview-browser.json describe this 14-path revision.
- Merge resolution retains upstream's sidebar, Integrations, HR and unified purchase workspaces. Cache versions exceed current upstream for combined assets and match every reference.
- Four repository guards, changed XML/JavaScript parsing, whitespace and line-ending checks are required before push.

The global hide-list approval and GitHub acceptance remain separate gates.
