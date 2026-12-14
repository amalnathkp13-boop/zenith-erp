# Quotation literal-text save and conversion regression

## Reproduction and fixes

On a disposable Sales fixture, add a product whose name is literal text containing angle
brackets, quotes, ampersands and Tamil. Add terms and notes containing the same characters.
Saving previously returned `HTML not allowed ... (for field Workspace Json)`.

The JSON parameter was incorrectly treated as HTML. Allowing the opaque JSON exposed the
same rejection at Mantle's OrderItem description parameter. The workspace now parses and
validates the bounded JSON as before, retains Mantle's operational item calls, and persists
the already-bounded description separately as plain text. UI and print renderers escape it.

The extended workflow test then reproduced a second failure: the saved quotation could
convert to an order, but order-to-invoice conversion rejected its description at Mantle's
InvoiceItem parameter. Conversion now persists the owned, locked source-order description
through the existing invoice tax update. Direct invoice input still uses the original
Mantle description validation. No description truncation was added to direct invoices.

## Automated verification

- `verify-runtime.cjs`: 1,299 checks passed, 42 page renders and 146 viewport cases.
- `verify-workspace.cjs`: 79 checks passed on the final production changes, on both `/apps`
  and `/qapps`. Includes literal catalogue names, description edits, distinct notes/terms,
  discounted GST, saved/reloaded values, A4 and thermal previews, quotation cancellation
  and conversion, invoice conversion, and retry returning the existing invoice.
- Malformed/oversized JSON and invalid quantities still reject without consuming a document
  or number. Existing foreign-product isolation checks remain enabled.
- Four repository lint guards, XML parsing, JS syntax, POS clock/sync guards and the
  13 clean-workspace tests passed locally. GitHub checks run again on the PR revision.
- Independent code review found no remaining blocker in the final diff.

## Hands-on browser walkthrough

Used headed Chrome with a separate disposable profile and synthetic Sales QA account on
loopback port 8081. The built-in browser helper was unavailable. Authentication for this
fixture was bootstrapped with its existing test HTTP Basic flow; normal organization login
was not part of this test.

1. Selected the literal-name catalogue product and a fixture customer. Set quantity 4,
   rate 100, discount 5%, GST 18%; the displayed and persisted total was 448.40.
2. Set validity before the start date. Save correctly rejected it without creating a document.
3. Corrected validity, saved, reloaded and checked the values. Edited quantity to 3, rate to
   125 and discount to 10%; the persisted total was 398.25 (taxable 337.50, tax 60.75).
4. Reopened terms/notes and inspected A4 and thermal previews. Literal text and Tamil remained
   visible; `<b>` was text, with no bold DOM node created from the product name.
5. Cancelled quotation conversion, then confirmed it. Converted the order to an invoice.
   SQL confirmed the original description, quantity/rate and total 398.25 in the invoice.
6. Opened the order from the other shell and retried conversion. It returned the same invoice;
   the order had one billing link. The canonical invoice PDF returned HTTP 200 and a valid PDF.

![Synthetic quotation A4 preview](evidence/quotation-text-a4.png)

![Synthetic converted invoice](evidence/quotation-text-invoice.png)

## Limits and cleanup

All writes used the disposable `quotation-workflow-qa` project and its tmpfs database. No
production/customer record or issued invoice was changed. External WhatsApp delivery,
physical printing and payment processing were not exercised. The separate UI review on
port 8080 was preserved; UI redesign files are absent from this change.

An existing, separate font limitation was observed in the legacy invoice PDF: Tamil glyphs
become placeholders. The quotation's browser A4/thermal previews display Tamil correctly.
This report does not claim that the legacy invoice PDF font has been repaired.
