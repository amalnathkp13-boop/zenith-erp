# Purchase UI report verification

The 19 reports in the supplied Drive folder are covered by this change. The reports are design references; the code uses existing bound values and native handlers, rather than screenshot values.

| Reports | Change |
| --- | --- |
| purchase_dashboard_detail_dialogs_ui_report.pdf<br>purchase_report_links_dialogs_ui_report.pdf<br>purchase_dashboard_dialogs_ui_report.pdf<br>bills-due-seven-days-ui-implementation-brief.pdf<br>outstanding-supplier-bills-ui-implementation-brief.pdf<br>purchases-selected-period-ui-implementation-brief.pdf<br>purchase-reports-ui-implementation-brief.pdf | White report dialogs; aligned summaries, headers, tables and footer actions; three-by-two report choices; current supplier aging buckets with a matching CSV. |
| goods-receipt-filtered-register-desktop-report.pdf<br>goods-receipt-find-options-dialog-report.pdf<br>goods-receipt-control-alignment-report.pdf<br>goods-receipt-desktop-layout-report.pdf | Compact thirteen-column desktop register, wrapped headings and values, aligned page/register actions, balanced native filter inputs. |
| purchase-orders-row-actions-ui-report.pdf<br>purchase-orders-find-options-ui-report.pdf | Native find fields arranged in rows, compact View controls beside the existing next action. |
| purchase-returns-find-options-ui-report.pdf<br>purchase-returns-view-actions-ui-report.pdf | Native return filters arranged in rows, compact View controls with their original destinations. |
| edit_rfq_items_vendor_responses_ui_report.pdf<br>edit_rfq_details_ui_report.pdf<br>rfq_find_options_ui_report.pdf | RFQ filter alignment, two-column details, stacked item/response sections with aligned actions and readable row controls. Existing Delete actions are retained, including the extra table column absent from the mockup. |
| direct-purchase-spacing-ui-implementation-brief.pdf | Use compact top padding. Preserve the newer full-screen Direct Purchase workflow merged in #695, which supersedes the report screenshot. |

The follow-up shop-selector request is also included: a compact desktop trigger and 236px menu, wrapped long names, a bounded scroll area and 44px rows on touch devices.

## Verification

- All four repository lint guards, changed screen XML parsing, JavaScript syntax checks, and `node docs/infra/assets/build.cjs --check` pass.
- `node docs/infra/ci/purchase-ui-reports.mjs` uses the authored template, stylesheet and client code with synthetic snapshots. It checks empty/populated tables, viewport/footer fit at 1920/1366/1093/768/390px, report choices, due-date and aging boundaries, CSV values, currency/shop scope, read-only actions, Escape and focus return.
- A separate local Docker/Moqui instance was used to render Goods Receipt, Purchase Orders, Purchase Returns, RFQs, Direct Purchase and Dashboard on both `/apps` and `/qapps`. The native filter forms retain their controls; date inputs remain usable. Browser page-error collection was empty.
- A synthetic RFQ with an item and supplier response was edited on both renderers. Its description was saved, reloaded and checked again. Test records are removed by their exact synthetic IDs after verification.

## Scope and limits

No Purchase service, entity, query, stock mutation, valuation, tax, invoice-number or permission implementation changes are included. The supplier aging view derives its buckets from the dashboard's existing currency/shop-scoped unpaid bills and uses the same due-date boundaries. Bills without a due date remain explicit.

The standalone browser test is a client regression, not a database/accounting test. The local demo runtime is for UI review; full staging acceptance and production deployment are separate. Freight/FIFO/profit write paths were not changed or re-certified by this UI patch.

The final branch incorporates master PR #695. Its full-screen Direct Purchase entry, GST handling and keyboard workflow are preserved; only its top padding is reduced here.
