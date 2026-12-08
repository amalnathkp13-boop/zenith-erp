# Facility location validation

The warehouse create/edit forms now validate optional GSTIN and Indian PIN fields before submission. A pre-service guard on generated Facility create/update/store services also rejects bypassed browser validation. It reuses `zenith.india.GstServices.validate#Gstin` for format, configured state and checksum checks. GSTIN is normalized to uppercase; surrounding whitespace is removed. The GSTIN state must match the facility's GST State Code.

An explicitly international facility, or a generic writer with no declared country, keeps its own postal format. Both partial and full-form updates compare normalized submitted values to the stored row: unchanged legacy fields do not block unrelated edits. New assignments remain validated. A valid GSTIN supplies a blank state code; a supplied mismatched state is rejected. Clearing optional values remains supported.

The supplied signup layout report describes the defect fixed in PR #308, already in master. This change preserves that fix and rechecks uniform field widths, helper text placement, subdomain feedback, and light/dark rendering at desktop/mobile sizes. It never provisions an account.

## Run

Install Playwright outside the repository or expose an existing installation through `NODE_PATH`. Set `FACILITY_QA_USER`, `FACILITY_QA_PASSWORD`, `FACILITY_QA_ORG`, optionally `BROWSER_CHANNEL`, and `FACILITY_QA_OUT`, then run:

```text
node docs/qa/facility-location/verify.cjs
```

The script accepts loopback URLs only. It creates one empty warehouse in the disposable QA organization and captures its ID in `fixture.json` under the output directory. A rerun reuses that exact fixture.

Checks cover invalid create/edit requests, checksum/state mismatch, optional blanks, normalization, valid UI saves, paste handling, field feedback and limits, international postal formats, partial updates, and both rendering surfaces. The GSTIN vector is reused from the existing tax QA fixture; the PIN is the value supplied in the report. No stock, accounting or issued-document operation is performed.

After the checks, verify the captured row's owner/name and blank optional fields directly in the disposable database, confirm that rejected creates produced no extra rows, then purge that exact empty facility ID. Remove `fixture.json` after confirming cleanup. Never run cleanup against a live/customer facility or delete by a broad name predicate.

## Scope

The backend guard runs before CRUD writes, including callers outside these screens. Existing tenant access checks remain in place. The frontend's small attribute observer is scoped to these two forms because the framework's `m-text-line` wrapper can drop native length/accessibility attributes on Vue updates; remove this repair when the wrapper forwards them correctly.

Reference material: [GST registration number structure](https://dor.gov.in/files/inline-documents/Registration_29102015.pdf) and [Department of Posts PIN structure](https://www.pib.gov.in/newsite/PrintRelease.aspx?lang=2&reg=3&relid=99700). These are format checks; they do not perform an external taxpayer-registration lookup.

## Review regressions

`review.groovy` exercises actual Facility create/update/store services, including a full form containing legacy placeholder fields, independent corrections, rejection without partial writes, blank-state derivation, 97/99, optional blanks, unspecified-country and international postal codes. It deletes only its captured empty facility IDs and asserts zero residue. Its GSTIN payload is derived from the existing format-only tax QA vector; it is never represented as an actual registration. No real tenant, stock or document operation is used.

Stop the local server, set `REVIEW_QA_RUNTIME` to the existing Moqui root, `REVIEW_QA_USER` / `REVIEW_QA_PASSWORD` to the existing disposable writer, and run Java 21 from that runtime's `runtime` directory:

```powershell
$rt = $env:REVIEW_QA_RUNTIME
java '-Dh2.bindAddress=127.0.0.1' -cp "$rt/WEB-INF/classes;$rt/WEB-INF/lib/*;$rt/execlib/*" /absolute/path/to/RunReviewChecks.java /absolute/path/to/review.groovy
```

The official GST Council [jurisdiction table](https://gstcouncil.gov.in/sites/default/files/2024-02/revenue-collection_feb_2021.pdf) includes 97 (Other Territory) and 99 (Centre Jurisdiction). Seed data includes these entries; the two validators also accept them on existing installations before seed data is reloaded.

Code 97 uses the Union Territory classification: the [UTGST Act](https://www.indiacode.nic.in/bitstream/123456789/2252/1/A2017_14.pdf) includes Other Territory. The existing calculator consumes this flag; no tax algorithm or issued document is changed.

### Facility writer audit

| Writer | Compatibility |
| --- | --- |
| Inventory create/edit | Create declares India. Editing a new PIN on a country-less legacy row declares India; name-only edits preserve its existing country and location values. |
| InventoryStockServices ensure-facility, Stores create/update, CleanWorkspace | Name/type/owner or name-only maps have no changed location fields, so validation is a no-op. |
| Mantle FacilityServices and generic CRUD/store APIs | Explicit India uses six-digit PIN validation; explicit international and unspecified countries keep their postal formats. |
| SimpleScreens Facility create/edit | Existing country is respected; unchanged legacy full-form fields are not revalidated. |
| Mantle ContactServices | FacilityContactMech writes are a different entity and do not trigger this SECA. |
