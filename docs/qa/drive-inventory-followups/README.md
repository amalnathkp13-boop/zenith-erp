# Inventory report follow-ups

This batch follows the Inventory UI reports after PR #612. It is separate from
the POS billing customizer. Test only with the disposable Docker/H2 fixture;
never point these scripts at a customer database or the normal localhost database.

## Changes

- Native report dialogs have top labels, aligned controls and a Cancel/Save footer.
- The Serial Numbers column editor fits eight fields on desktop, with native
  hide, grouping, save, undo and reset actions. No new drag behavior is added.
- Serial product option labels are escaped for the Quasar HTML-label renderer.
  Stock quantities and serial service behavior are unchanged.
- Expiry filters use the Quasar navigator on `/qapps` and normal navigation on
  `/apps`. Selected CSV export remains a real file download.
- Expiry column saving reads submitted checkboxes rather than remembered screen
  defaults. Checked and unchecked choices can both be restored after refresh.
- Common Inventory navigation replaces the Expiry/Catalogue header overrides.
- Stock Aging keeps the existing precision/calculations and uses six summary tiles.
- The shared re-login UI clears its password, contains keyboard focus and shows
  one contextual message for rejected login/401 responses. Other errors and native
  authentication/MFA/session handlers remain in charge.
- Expiry PDFs use Helvetica with the existing Sales PDF factory's bundled Noto
  Tamil fallback, explicit line spacing and adjusted column widths. No new global
  FOP configuration or dependency is installed.

## Report coverage

| Report | Verification |
| --- | --- |
| Product/group forecast card | Visible label, native SKU/name/ID/group lookup, no-sale product submission |
| Operating hours | Native options and save/reopen/refresh |
| Saved Finds | Native form save and database record |
| Serial Column Fields | Eight fields, hide/restore/group, save/reload, undo, reset, failed-save retention |
| Re-login | Empty/wrong/valid sign-in, password clearing, focus, Enter, close/reopen, Reload, protected reads |
| Serial Batch column | Live values/blanks, literal names, pagination and desktop column sizing |
| Register Serial | Native product/location/date/notes controls; one identity created; stock sum unchanged |
| Expiry PDF | HTTP 200, PDF MIME/bytes/EOF, normal/filtered/empty and multiple pages; visual font check |
| Aging table | Quantity `59.734567` retained, CSV, contained horizontal overflow |
| Aging summary | Six buckets including zero Unknown, original values |
| Aging filters | Native fields and CSV/action alignment |
| Inventory navigation | Shared label visible, Catalogue/Expiry header position matches |
| Expiry Filter/Reset | Actual filtered asset and reset, no Quasar document reload |
| Expiry Columns | Six native labels; Cancel, Apply, refresh, restoration |
| Expiry Save View | Named view saved and recoverable |
| Expiry chips | Six existing ranges and selected state |
| Expiry alert settings | Native layout/save and company setting assertion; sending disabled in QA |
| Catalogue dialog | PR #612 retained; valid create produces one owned catalogue |

The original browser `ERR_INVALID_RESPONSE` was not reproduced on the current
base: the PDF endpoint already returned valid responses locally. The confirmed
PDF defect was missing Tamil glyphs. PDF visual rendering is checked separately
from text extraction: FOP's shaped glyph mapping may use private-use characters
in extracted text. No physical printer, production proxy or customer dataset is
covered by this local verification. These tests are not a zero-bug guarantee.

## Reproduce

1. Use a disposable container named `zenith-inventory-qa`, HTTP port `18096`,
   memory H2 database `inventory-followups`, and H2 TCP port `19123` inside the
   container. Disable scheduled jobs, outbound mail and Elasticsearch. Load the
   normal public demo tenant before loading this fixture. Keep the normal ERP
   application stopped while testing on memory-constrained Docker hosts.
2. Run `uv run python docs/qa/drive-inventory-followups/prepare_fixture.py`.
   Copy the generated ignored `tmp/inventory-runtime/FollowupsDemoData.xml` into
   a test-only component data directory and load it through Moqui's data loader.
   Never commit that generated file or install the fixture in production.
3. Provide Playwright through the local test environment. Set
   `DRIVE_UI_FIXTURE=1`, `SMOKE_PASS` to the public demo user's password, and
   optionally `DRIVE_UI_URL=http://localhost:18096`. The scripts reject nonlocal
   URLs. `verify.cjs` also checks the expected synthetic product and serial counts.
4. Run these sequentially (preference tests mutate synthetic user settings):

   ```text
   node docs/qa/drive-inventory-followups/verify.cjs
   node docs/qa/drive-inventory-followups/preferences.cjs
   node docs/qa/drive-inventory-followups/relogin.cjs
   node docs/qa/drive-inventory-followups/pdf.cjs
   ```

5. Inspect generated screenshots/PDFs in ignored `tmp/followup-evidence` and run
   the four repository guards plus XML/JS syntax and `git diff --check`.
6. Stop the QA container after verification. Its in-memory H2 database disappears,
   including all synthetic registrations/catalogues/preferences. Restart the
   normal Docker localhost app. No normal or production database is modified.

Tests use unique registration, saved-find and catalogue names on repeat runs.
Keep source reports, rendered screenshots, HTTP logs and credentials outside git.
