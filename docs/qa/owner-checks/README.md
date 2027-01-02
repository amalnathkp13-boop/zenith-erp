# Ownership checks

`EntityFind.one()` keeps only the primary key when the full key is given. An
`ownerPartyId` or `organizationPartyId` condition beside that key is ignored, so
the caller must compare the owner on the returned record:

```groovy
def product = ec.entity.find('mantle.product.Product').condition('productId', productId).one()
if (product?.ownerPartyId != orgId) { ec.message.addError('...'); return }
```

`.list()` and `.count()` keep every condition. Compare the owner even where an
entity filter is configured.

`verify.groovy` runs 27 cases with two made-up organizations. Each case first
uses a record of the other organization, which must be refused, then one of its
own, which must still work.

## Run

Use a new disposable database every time, never a copy of a real one. The cases
commit their work, and `receipt template shop` needs the fixture's first state.

1. Load the `seed`, `seed-initial` and `demo` data, then
   `docs/qa/purchase-vendor-bills/fixture.xml`, and enable `purchase.pricing.qa`
   as `docs/qa/purchase-invoice-workspace/boot.groovy` does.
2. Start with `-Dpurchase.workspace.qa.disposable=true`, log in as that user and
   evaluate `docs/qa/owner-checks/verify.groovy` from the repository root. It
   loads its own `fixture.xml`.

The last line is `OWNER_CHECKS PASS 27 passed, 0 failed`. Options:
`-Downer.checks.case=<text>` runs the cases whose name contains the text, and
`-Downer.checks.show=true` prints each response and the full reason of a failure.
