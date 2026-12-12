# POS credit review verification

New interactive POS credit bills require a saved Contacts customer. Generic
walk-in IDs are rejected by the interactive client and server. The terminal now
attaches a captured phone only when an authorized saved contact has no phone;
the in-terminal Add customer shortcut is hidden. These are intentional live
behaviors; contacts can still be created through Contacts.

Existing offline outboxes keep name/phone-only credit imports through the
canonical `POSCUST_<org>_<phone>` receivable. An authorized organization's old
shared `WALKIN_` reference is normalized to that same legacy resolution; foreign
party references are rejected before normalization. No new customer ID scheme,
ledger split, historical migration or issued-number rewrite is introduced.

Combined collection accepts 2–1,000 explicitly selected completed bills. Existing
organization/shop/terminal/operator and stale-balance checks remain. The shared
scoped-bill resolver receives the selected IDs. Terminal and bill rows are locked
in sorted batches, then the customer is locked. This matches invoice sync's bill
before customer order, while retaining serialization of the same collection
reference even across disjoint bill selections. Allocations are atomic and oldest
first; reference replay applies no second payment. Cash still requires a valid
collection drawer; no bank transfer is initiated.

`verify-credit-locking.groovy` runs real services in separate execution contexts
and transactions: concurrent replay, invoice sync versus collection, rejection of
the same reference on different bills, a cashier spanning an unauthorized
terminal, old no-ID and shared-walk-in queue imports, and repeated queue replay.
It uses only explicitly synthetic fixture IDs, names and amounts. Negative
terminal fixtures are removed by exact IDs; remaining regression records are
confined to the disposable database and destroyed with its JVM/container.

The local H2 memory run passed, as did JavaScript/XML/whitespace and the four
repository guards. H2 is not a substitute for PostgreSQL lock behavior. CI copies
this regression into the disposable POS runtime and invokes it through a guarded
CSRF-protected helper after the ordinary POS/offline/catalog tests, so its extra
fixtures cannot affect those suites. The helper has no encompassing transaction:
worker threads must see committed fixture rows. No checks are skipped or softened.
Updated-head PostgreSQL staging acceptance must pass before review readiness.
