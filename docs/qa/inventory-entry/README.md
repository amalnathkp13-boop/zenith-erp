# Inventory tracking fields and direct receiving

This focused check covers the serial-field UI report, INV-TRX-001 and the
Receive Stock Directly modal report. Use a fresh Windows native Moqui test
runtime with an in-memory `pos-qa` database and the existing disposable POS QA
fixtures. Never install either QA screen or test data on production.

Before startup, copy `qa-screen.xml` to the disposable runtime as
`zenith-erp-pos/screen/zenith/pos/Pos/InventoryEntryQa.xml`. It requires
`-Dpos.qa.disposable=true`, the synthetic `pos.qa` user and active `POS_QA_A`
organization. Initialization refuses existing fixture IDs. The existing
`PosQaAcceptance.xml`, fixture types and data must also be installed as described
in the POS runtime documentation.

Use loopback HTTP port 18090 and the existing SELECT-only probe's loopback H2
endpoint on port 19096. Set these environment variables and run the check:

```text
POS_QA_BASE=http://127.0.0.1:18090
POS_QA_NATIVE_ROOT=<expanded disposable runtime directory>
POS_QA_JAVA=<local JDK java.exe>
POS_QA_CHROME=<local Chrome executable, optional>
POS_QA_OUT=<local evidence directory>
node docs/qa/inventory-entry/verify.cjs
```

The script uses the existing Playwright dependency. It checks:

- A real recorded lot remains selectable when its product's current batch flag
  is off: sending 10 from L-A changes 60 to 50, leaves L-B at 40, and preserves
  the source asset, lot and expiry on receipt. Shipping replay is inert.
- Unknown, insufficient and wrong-product lots, wrong-product serials and
  foreign-organization writes remain rejected before saving a line.
- Both form renderers clear serials and batch selection when the product changes,
  filter choices to that product, keep labels outside controls and save the
  intended product/lot/quantity once. Serial labels contain unit identities,
  without interpreting product-name markup.
- The direct-receipt dialog has one title, separated labels/date inputs, a padded
  footer with icon spacing, no inner warehouse-input underline, and controls
  contained at a narrow viewport. Each real receipt posts exactly two units to
  the chosen warehouse; invalid quantities, foreign facilities and missing CSRF
  cannot post stock.

Screenshots and `report.json` are synthetic local evidence. The fixed
`INV_ENTRY_*` records may remain in this disposable memory database for an
explicitly requested localhost review. Discard that test runtime after review;
do not reuse a customer database or delete unrelated records. These checks do
not claim a production deployment or verification of every inventory workflow.
