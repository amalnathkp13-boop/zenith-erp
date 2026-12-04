# Optional POS WhatsApp PDF sharing

Issue: #372

The live checkout dialog offered only Save and Save & print. Terminal History and transaction details did not offer PDF sharing. The existing legacy receipt button retains free `wa.me` text sharing (including its authenticated ERP download link) when server delivery is disabled or unavailable.

The new action is optional: Payment Complete → WhatsApp PDF, History → WhatsApp PDF, or Transactions → open a completed bill → WhatsApp PDF. Nothing sends until **Send PDF** is selected. Save and Save & print retain their original behavior and arrow-key shortcuts. Unsynced offline sales can be shared from History after synchronization.

Sharing checks the organization, assigned terminal and operator, then renders the saved bill with its existing receipt template, discounts, GST, rounding and revision marker. The saved customer recipient is confirmed in a read-only field before sending; a conflicting submitted number is rejected instead of silently ignored. Embedded Noto fonts preserve English and Tamil printing. The queue holds a PDF snapshot for delivery/retry through the shop's WAHA session and removes its temporary attachment after success or terminal failure. Queued snapshots expire after 24 hours even when a stuck gateway prevents normal retries; expired rows become Failed and their PDF data is cleared. The message-log query selects display fields only. The existing three-per-bill limit remains. Existing text notifications keep their text transport.

A pending share can be closed while the cashier continues billing. Reopening the same pending share observes the same request. An interrupted response instructs the user to check delivery status before retrying. A queued result is labelled **queued**, never represented as customer delivery confirmation.

## Shop setup

An administrator connects the shop under Integrations → WhatsApp, enables WhatsApp and POS bill receipts, then saves. The gateway must support document sending. A bill's saved customer number takes precedence; the entered number is used for walk-in bills without a number. Delivery state is shown as Queued / Sent / Failed in Integrations → WhatsApp. When server delivery is not allowed, new-bill/History/detail sharing offers an explicit free `wa.me` action with the saved bill text; the dialog explains that this route does not attach a PDF. The legacy receipt action keeps its direct free route. Both `/apps` and `/qapps` explicitly load the sharing script.

## Verification

- `check-whatsapp-dialog.cjs`: missing checkout action reproduced before the fix; browser checks cover explicit sending, Enter, unchanged Save/print keys, offline boundaries, repeated clicks, closing/reopening a stalled request, the restored legacy fallback with Tamil/percent characters, saved-recipient confirmation and manual sharing without a gateway.
- `verify-whatsapp.cjs`: disposable tenants, real service/PDF execution and local WAHA stub. Covers actual PDF bytes, Tamil glyphs and totals, revised bills, terminal History, both transaction-detail surfaces, disabled configuration, missing/invalid numbers, foreign organization and cashier scope, the send cap, attachment cleanup, identical retry payload, disabled/missing-gateway fallback, expired attachment cleanup and existing text transport.
- `verify-payment-complete.cjs`: 20 cash/card/UPI/credit/split scenarios across normal/advanced and online/offline operation. Asserts that normal Save/print never queues WhatsApp and cannot save or charge twice.
- Receipt PDFs are rendered for visual review, including Tamil item wrapping, table spacing and the total.

No production bills, customer numbers, physical printers or real WhatsApp accounts are used by these tests. Actual delivery from the deployed shop account requires that shop's connected gateway; it is not established by a mocked gateway test.
