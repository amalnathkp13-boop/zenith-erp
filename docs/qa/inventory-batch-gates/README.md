# Inventory batch selection and optional stock gates

Report pair: INV-INT-009 and INV-INT-012. Tested against master 574c173a on an
independent localhost copy of an existing synthetic QA database. No production
records, issued customer documents, browser storage or pending bills were touched.

## INV-INT-009: confirmed defect and correction

Before the change, both renderers exposed other products' batches after choosing a
batch-tracked product. The native form showed 27 options on /apps and 26 on /qapps,
including unrelated products and unbatched assets. The service correctly rejected
incompatible selections. This was a selection/visibility defect; server validation
must not be relaxed to make an arbitrary batch acceptable.

The existing shared product-entry template now supplies a count-specific native
batch selector. It shows only registered batches for the selected product at the
adjustment's warehouse, with actual lot/asset IDs and on-hand quantities. Changing
products clears the previous asset, serial text and count in both the DOM and the
Quasar form model. Ordinary products do not submit a batch selection. A warehouse
without a registered lot shows an actionable empty state.

Stock Levels now offers an expandable Lots summary below a batch-tracked product,
using the same owner/facility/lot key as its existing asset-based valuation. It
reuses the assets already read for valuation; no new list query is added. Lot and
product text are escaped. CSV/XLSX retain the original plain product-name column;
the existing quantity, filtering and valuation calculations are unchanged.

No stock service, authorization, reservation, snapshot, approval or application
logic changed. Existing unbatched balances do not become invented lots: if a
product was switched to batch tracking without registered batch assets, its real
lot information must be received/reconciled through the owning workflow first.

## Local verification

**44 checks passed** on both /apps and /qapps:

- Narrow-screen containment and separated labels; Enter on the batch selector
  does not submit the count; multiline serial entry remains available.
- Correct product/warehouse choices, quantities and product-change resets.
- Actual native form submissions save the intended asset/count once.
- A selected two-unit batch becomes one; a different five-unit batch becomes four.
  Other inspected batches and warehouses remain unchanged. Repeated application
  leaves one movement and does not deduct again.
- Wrong-product, unknown and wrong-warehouse assets are rejected; a foreign-org
  user cannot change the draft. Rejected submissions leave balances unchanged.
- POS wastage changes a different selected batch from 12 to 11. An older loaded
  count cannot approve stale stock. Repeating the waste request leaves 11.
- Online POS checkout reduces an independent ordinary product from 92 to 90 for
  two billed units. Invoice-sync retries leave 90. Offline import reduces it to
  89 for one saved unit; replay leaves 89.
- Stock Levels exposes lot identities after posting. CSV retains plain names.
- Existing Quality inspection pages render on both shells. Browser script errors: 0.

See `verification.json` and `quality-availability.json` for individual results.
These are synthetic localhost results, not proof of deployment, actual tenant
data repair, physical device behavior or every possible warehouse workflow.

## INV-INT-012: availability audit and unresolved requirement

| Capability | Audited result |
| --- | --- |
| Separate Quality inspection UI | Present: `/apps/zenith/quality/Inspections` and the corresponding `/qapps` screen render. Quality is a separate module, not an Inventory top-bar item. |
| Quality inspection completion | The audited `QualityServices.complete#Inspection` updates inspection results/accepted/rejected quantities. It does not implement a receiving-stock hold/release gate. |
| Inventory QC quarantine service | `QcServices.xml` contains explicitly marked mock routing/approval code; its existence is not an operational inventory gate. |
| Putaway/bin workflow | No corresponding inventory/quality screen or receiving integration was found in the audited source. |
| WMS pick optimization | `WmsServices.xml` returns mock example pick data. It is not evidence of deployed warehouse/bin movement. |
| Contract-required availability gates | **Unconfirmed / BLOCKED** pending owner confirmation of the contract and deployed integration. Not recorded as Pass or silently marked N/A. |

The original report is conditional on deployment and contract scope. No optional
hold/release policy, bin workflow or fake stock movement was invented in this PR.
If gates are required, define the receiving/hold/release states, lot ownership,
reservation behavior and owning module before implementing that separate workflow.
If optional and not deployed, record the owner's applicability decision explicitly.

## Repeat the checks safely

Use an isolated native Moqui runtime named `inventory-batch-gates-dec15-runtime`
with `-Dpos.qa.disposable=true` and existing POS_QA_A/POS_QA_B synthetic fixtures.
Never install QA helpers in production or point the suite at customer data.

Copy `qa-screen.xml` only into that disposable runtime as
`zenith-erp-pos/screen/zenith/pos/Pos/InventoryBatchQa.xml`. It is SELECT-only and
requires the disposable flag, exact runtime basename, synthetic user and active
synthetic organization. Install the existing disposable `PosQaAcceptance.xml`
helper as documented in `../pos-runtime/README.md` for POS calls.

Choose an existing batch-tracked synthetic product with registered 2-, 5- and
12-unit batches in POS_QA_A_FAC. The suite consumes these fixture quantities, so
start from a fresh isolated copy for each full run and wait for HTTP readiness.
The original database and all unrelated previews must remain untouched.

```text
INVENTORY_BATCH_QA_BASE=http://127.0.0.1:18167
INVENTORY_BATCH_QA_USER=<synthetic manager>
INVENTORY_BATCH_QA_PASSWORD=<disposable local credential>
INVENTORY_BATCH_QA_PRODUCT=<existing synthetic product ID>
INVENTORY_BATCH_QA_OUT=<evidence directory>
node docs/qa/inventory-batch-gates/verify.cjs
```

The script uses the existing Playwright dependency and real native transitions.
It captures created adjustment IDs and leaves them only in the independent QA
copy for the requested review. Discard that disposable runtime after review or
clean only the captured synthetic records; never purge unrelated records or any
browser's pending bills. Preserve the emitted test-bill IDs/quantities as evidence;
do not alter issued documents to make a check pass.

This PR must remain **draft** until the user inspects localhost and explicitly
authorizes opening it, even after CI passes. No merge or deployment is authorized.
