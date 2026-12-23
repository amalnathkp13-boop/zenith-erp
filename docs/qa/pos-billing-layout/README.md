# POS billing layout customizer

Open **POS → Billing Layout**, or use **Customize** in an open POS terminal. Settings apply to the validated active business, shared by its POS cashiers. List and Grid views use the same configuration. KOT has no new screen or runtime hook.

## Behavior

- Move the 16 existing controls between predefined positions in their own group: toolbar left/right, payment row first/last, or the fixed Clear Cart position.
- Reorder with Move up / Move down or drag the preview buttons. Native forms remain whole and within their original toolbar/payment parent, preserving field ownership and delegated handlers.
- Hide/show controls; hidden controls do not respond to their assigned customization shortcut.
- Assign F1–F10, T, F or C, or None. Duplicate assignments are rejected. Search, quantity, arrows, Tab, Enter and dialog keys remain with the billing flow.
- Choose comfortable/compact controls and show/hide shortcut hints.
- Preview is inert. Save applies the draft; Reset only changes the draft until saved. At least one payment method remains visible.
- Only existing POS manager approval roles with module write access can save. Cashiers can review read-only. Presentation preferences do not grant business permissions.
- An expected-business check rejects stale-tab saves after the active business changes.
- Saved tabs in the same browser update through BroadcastChannel. Other registers read the preference on their next terminal page load. Existing pages retain their loaded configuration when offline.
- Clock/product-search changes do not rerun the decorator; it watches toolbar and payment/cart-heading replacements.

The canonical registry is pos-billing-layout.json. Both server and browser validation use it. The setting is CompanySettings / POS_BILLING_LAYOUT; no schema migration, package/subscription or billing-service changes.

## Verification

Use a fresh, loopback-only Moqui runtime with in-memory H2 named pos-layout-local and its TCP listener bound to 127.0.0.1:19124. Never use a real tenant or production runtime.

1. Copy current application components, runtime classes and normal local prerequisites into a temporary runtime beneath the checkout's tmp directory. Set the local MoquiDevConf identity to pos-layout-local.
2. Run: uv run python docs/qa/pos-billing-layout/prepare_fixture.py tmp/ui-runtime. This installs existing synthetic isolation/billing fixtures plus a cashier. Credentials are derived from Moqui's public demo account in that runtime and are not embedded in this change.
3. Start HTTP on loopback port 18097. Supply Playwright through normal Node resolution / NODE_PATH.
4. Set POS_LAYOUT_FIXTURE=1, SMOKE_PASS to the disposable demo password, and POS_LAYOUT_H2_JAR to the runtime's H2 JAR.
5. Run the model.test.cjs and verify.cjs scripts in this directory with Node.
6. Stop the owned temporary JVM after verification, discarding the entire in-memory database and all test writes.

Recorded: both scripts pass on headless Microsoft Edge. Checks cover Bootstrap/Quasar settings, 390/768/1366px containment, manager save and DB value, same-browser updates, keyboard-compatible movement, drag-to-slot, native form action/method/token preservation, duplicate/stale-business rejection, explicit saved Reset, cashier read-only/direct-write denial, and zero clock-triggered reapplications. Cash, Card, UPI and Split each complete exactly one bill after customization. Database inspection confirms the seeded ₹100 line stays ₹100 with zero tax (tax off); split tenders remain ₹40 cash + ₹60 card. Cash over-tender/change handling follows the existing flow.

Existing Terminal transition definitions compare identical to base. XML parsing, JS syntax and all four repository guards pass. No production data, external payment gateway or physical printer is used. Browser-native fullscreen/OS printer behavior is outside this local check.

UI direction keeps the existing Zenith white/blue theme. Guidance: UI/UX Pro Max (keyboard alternatives to drag) and Unslop by Damir Sokolovsky (CC BY 4.0); no external templates, artwork, dependencies or fonts added.
