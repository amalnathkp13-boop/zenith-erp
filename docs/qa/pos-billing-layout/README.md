# POS billing layout customizer

Open **POS → Billing Layout**, or use **Customize** in an open POS terminal. Settings apply to the validated active business, shared by its POS cashiers. List and Grid views use the same configuration. KOT has no new screen or runtime hook.

The editor shows the actual server-rendered POS terminal beside one-button settings. It reuses the terminal markup, icons, product catalog, CSS and the same layout decorator that live billing uses. Click a real button to select its settings, or choose a hidden button from **Button** and turn it back on. List/Grid switches the actual terminal mode classes. Both modes share the saved business layout; the preview switch does not change a register's chosen mode. **Undo** reverses a draft edit; **Save** applies it.

The editor uses one compact toolbar, short field labels and a narrow settings panel. The real terminal fits the available canvas, keeping the payment row visible at laptop heights without changing the live register dimensions. Checks include 1536×729 and 1366×650, in both modes, with all payment controls inside the canvas and no inspector scrolling.

The preview reads an authorized open POS session, with `newCart=Y` and no transaction id, so it does not resume a working bill. Open sessions are scoped to the validated business and assigned terminals; an absent/closed session offers a return to billing. The document is placed in a script-free sandbox after removing handlers, scripts, form actions and tokens. A restrictive CSP blocks scripts, connections, navigation and form submission. Preview clicks only select controls. No billing/offline/QZ scripts execute in the preview; it never opens or saves a sale. Loading failures offer **Try again** without discarding draft edits.

## Behavior

- Move the 16 existing controls between predefined positions in their own group: toolbar left/right, payment row first/last, or the fixed Clear Cart position.
- Reorder with Move earlier / Move later in the side panel. Native forms remain whole and within their original toolbar/payment parent, preserving field ownership and delegated handlers.
- Hide/show controls; a hidden control ignores every key: its own shortcut, the billing screen's default F-key, and T, F, C or M. For **Tax**, choose **When Tax button is hidden → Tax On / Tax Off**. The choice only takes effect while Tax is hidden; showing the button restores normal manual toggling.
- Assign F1–F10 or None. A default key that is moved, set to None or given to an unavailable button no longer presses its old button. With a saved layout, F-keys combined with Ctrl, Shift, Alt or Cmd never press a billing button, so Ctrl+F5 refreshes the page. Single letters are not offered, because a barcode scanner types them. Duplicate assignments are rejected. Search, quantity, arrows, Tab, Enter and dialog keys remain with the billing flow.
- Choose comfortable/compact controls and show/hide shortcut hints.
- Back from either app shell returns to the supported full-page `/apps` POS terminal, retaining the selected session.
- Preview is inert. Save applies the draft; Reset only changes the draft until saved. At least one payment method remains visible.
- Refresh keeps the selected settings panel, List/Grid view and valid unsaved draft in this browser tab, scoped to the signed-in user and business. Recovered drafts remain Unsaved and support Undo; they never change live billing until saved. A newer server layout supersedes a draft based on an older saved layout. Saved values still work when editor storage is unavailable.
- Only existing POS manager approval roles with module write access can save. Cashiers can review read-only. Presentation preferences do not grant business permissions.
- An expected-business check rejects stale-tab saves after the active business changes.
- Saved tabs in the same browser update through BroadcastChannel. Other registers read the preference on their next terminal page load. Existing pages retain their loaded configuration when offline.
- Clock/product-search changes do not rerun the decorator; it watches toolbar and payment/cart-heading replacements.

The canonical registry is pos-billing-layout.json. Both server and browser validation use it. The setting is CompanySettings / POS_BILLING_LAYOUT; no schema migration or package/subscription changes. The hidden-tax option is an explicit billing policy: the terminal resolves it server-side and the existing tender review gate recalculates an unissued cart before payment. If a stale checkout amount changes, payment is blocked for review rather than recorded at the wrong total. Historical receipt/edit and offline-sync paths retain their issued snapshots; KOT is excluded.

## Verification

Use a fresh, loopback-only Moqui runtime with in-memory H2 named pos-layout-local and its TCP listener bound to 127.0.0.1:19124. Never use a real tenant or production runtime.

1. Copy current application components, runtime classes and normal local prerequisites into a temporary runtime beneath the checkout's tmp directory. Set the local MoquiDevConf identity to pos-layout-local.
2. Run: uv run python docs/qa/pos-billing-layout/prepare_fixture.py tmp/ui-runtime. This installs existing synthetic isolation/billing fixtures plus a cashier. Credentials are derived from Moqui's public demo account in that runtime and are not embedded in this change.
3. Start HTTP on loopback port 18097. Supply Playwright through normal Node resolution / NODE_PATH.
4. Set POS_LAYOUT_FIXTURE=1, SMOKE_PASS to the disposable demo password, and POS_LAYOUT_H2_JAR to the runtime's H2 JAR.
5. Run the model.test.cjs and verify.cjs scripts in this directory with Node.
6. Stop the owned temporary JVM after verification, discarding the entire in-memory database and all test writes.

Recorded: both scripts pass on headless Microsoft Edge. Checks cover Bootstrap/Quasar settings, 390/768/1366px containment, manager save and DB value, same-browser updates, keyboard-compatible movement, predefined-position controls, native form action/method/token preservation, duplicate/stale-business rejection, explicit saved Reset, cashier read-only/direct-write denial, and zero clock-triggered reapplications. Cash, Card, UPI and Split each complete exactly one bill after customization. Database inspection confirms the seeded ₹100 line stays ₹100 with zero tax (tax off); split tenders remain ₹40 cash + ₹60 card. Cash over-tender/change handling follows the existing flow.

Existing Terminal transition definitions compare identical to base. XML parsing, JS syntax and all four repository guards pass. No production data, external payment gateway or physical printer is used. Browser-native fullscreen/OS printer behavior is outside this local check.

For the real-page editor regression, run `preview.cjs` with `POS_LAYOUT_FIXTURE=1`, `SMOKE_PASS` set to the public demo credential and `POS_LAYOUT_URL` pointing to a loopback disposable tenant. This also runs on the local Docker/PostgreSQL preview without the H2 adapter. It covers both shells: real terminal markup/CSS, button/keyboard selection, List/Grid switching, move, hide/restore, undo, size/hints, duplicate keys, save/reload, valid positions restricted to each button group, responsive widths and an unobstructed Save. It checks that the isolated preview has no scripts, handlers, form actions or tokens and sends no billing POSTs. The executable terminal retains its native payment form, token and empty-cart gate. It restores the starting normalized demo layout. Earlier financial-flow checks remain the baseline; all Terminal transition definitions are unchanged.

UI direction keeps the existing Zenith white/blue theme. Guidance: UI/UX Pro Max (keyboard alternatives to drag) and Unslop by Damir Sokolovsky (CC BY 4.0); no external templates, artwork, dependencies or fonts added.


## Hidden-tax verification

`tax-policy.cjs` is restricted to the separate `zenith_pos_tax_qa` database, a loopback URL and an HTTP-served terminal marked `PBL_TAX_QA_ONLY`. Never point it at the normal local preview or a real tenant. Start a disposable Moqui JVM inside the local Docker container with `entity_ds_database=zenith_pos_tax_qa`, using the synthetic isolation/billing fixtures, then set `POS_LAYOUT_TAX_DB=zenith_pos_tax_qa` and the public demo credential in `SMOKE_PASS`. Stop that JVM and drop only the explicitly created QA database afterward; resume the normal preview database.

Recorded on the isolated PostgreSQL database: a synthetic ₹100 item at 5% produces tax ₹5 / payable ₹105 with the hidden policy On; Off produces ₹0 / ₹100. Cash, Card, UPI and Split store the expected tax, payable and paid totals. Changing the policy updates the open unissued cart; a contrary direct tax request cannot override it. Showing Tax restores the manual toggle. Invalid policy values are rejected, previously issued bills remain unchanged, and cached offline calculations honor the policy. The normal localhost demo database receives none of these test bills.


## Editor refresh regression

Run `refresh.cjs` against the synthetic CITEST_A tenant in the local Docker preview with `POS_LAYOUT_FIXTURE=1`, `POS_LAYOUT_DB=moqui`, a loopback `POS_LAYOUT_URL`, and the public demo credential in `SMOKE_PASS`. It asserts the PostgreSQL saved preference, refresh after both List/Grid selections, retained Tax settings panel and view, saved Tax On and Off, unsaved draft recovery without applying it, Undo, newer server settings superseding stale drafts, and operation with editor storage unavailable. It also refreshes the actual terminal in both modes for each tax choice. The original normalized demo configuration is restored in a finally block; transaction/payment counts must remain unchanged.

Recorded on the Docker/PostgreSQL localhost preview: all refresh checks pass on both `/apps` and `/qapps` for Tax On and Tax Off, with no browser errors and unchanged billing/payment counts.


## Actual billing after refresh

`billing-tax-refresh.cjs` requires `POS_LAYOUT_TAX_DB=zenith_pos_tax_qa`, a loopback `POS_LAYOUT_URL`, and the public demo credential in `SMOKE_PASS`. Both the database and HTTP terminal must carry the known isolated QA marker. Run it only while a dedicated local Docker JVM points to that database, then stop that JVM and restore the normal preview. It never calls an external payment service or physical printer.

The eight-case matrix covers Tax On/Off × List/Grid × apps/qapps customizer entry points. Each case saves through the real customizer, refreshes it, checks the persisted PostgreSQL preference, starts with a contrary tax URL, refreshes the empty terminal, adds through List search or Grid tiles, refreshes the populated cart, adds another item, refreshes again, and completes checkout. Synthetic items are ₹100 with 5% tax: two units must store ₹10 tax / ₹210 payable with Tax On or ₹0 / ₹200 with Tax Off. Cash, Card, UPI and Split use the real payment dialogs; bill/payment rows are checked for status, amounts and duplicates. POS billing is intentionally `/apps`-only; the test asserts that both customizer Back links reach that canonical terminal rather than an unsupported `/qapps` terminal. No writes go to the normal preview database.

Recorded on isolated Docker/PostgreSQL QA: all eight actual checkout cases pass, producing eight distinct completed bills and ten expected payment rows with no browser errors or duplicate bills/tenders. Both Tax On and Off survive empty and populated-cart refresh in List/Grid. The normal localhost database, bills, payments and saved layout are unchanged after restoring the preview; the QA database is inactive. The incorrect qapps-customizer Back link was corrected to the supported apps terminal.
