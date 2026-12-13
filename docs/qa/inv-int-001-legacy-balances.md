# INV-INT-001: legacy POS stock balances

## Reproduced condition

Latest master 13540c6e correctly deducted ordinary Enterprise manager and cashier
UI bills, including invoice-sync retries. This did not identify the unspecified
live user's failing bill.

A completed pre-atomic-checkout bill with stockPosted unset reproduced a separate
stock corruption condition. With a stored imported balance of 101 physical and
81 free, but no opening AssetDetail, syncing a two-unit sale produced 0/0 rather
than 99/79. The same bill with opening detail history produced 99/79 correctly.
The generic AssetDetail EECA rebuilt balances from incomplete history and added
found stock. See the existing checkout service's balance-preservation boundary.

## Change

Only the legacy unposted invoice-sync fallback suppresses that nested entity
callback while calling the existing stock-adjustment service. Its service hooks
and movement audit remain. Product locks follow checkout's stable product order.
Failures propagate/roll back instead of being caught and linked as successful;
the callback flag is restored in finally. Successful sync records stockPosted Y.
Already-posted checkout skips this fallback; replay still returns the linked invoice.

No old bill is renumbered, automatically backfilled or repaired. Previously linked
bad balances need record-specific reconciliation with captured bill/asset ids.

## Local verification, 2026-12-11

- Unchanged master: completed legacy bill with opening history 101/81 -> 99/79;
  imported balance without opening history 101/81 -> 0/0 (failure).
- Candidate: both history variants 101/81 -> 99/79. Invoice replay preserves
  balances and audit-row counts, and the entity callback flag is restored.
- Real HTTP regression fixture and sync/replay pass on both Stock Levels renderers.
- Normal Enterprise manager and assigned cashier checkout still each deduct two
  units after the change; invoice replay does not deduct again.
- The regression fixture denies foreign tenants with HTTP 403.
- XML/Groovy parsing, Node syntax and four repository guards pass.
- CI adds verify-legacy-stock.cjs to the existing full POS driver. Full hosted
  acceptance is pending; no all-green claim is made before it runs.

Verification uses a separate local H2 copy and synthetic fixtures. Its preview is
retained for user review. No live customer data or pending browser bills changed.
