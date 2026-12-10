# Contacts directory acceptance check

Use the disposable Contacts preview, initialized with `docs/qa/pos-runtime` and its guarded QA helper:

```powershell
python docs/qa/contacts-directory/verify-runtime.py http://127.0.0.1:18131 zenith-contacts-preview-db-1
python docs/qa/contacts-directory/verify-edit-tax.py http://127.0.0.1:18131 zenith-contacts-preview-db-1
python docs/qa/contacts-walkin/verify-runtime.py http://127.0.0.1:18131 zenith-contacts-preview-db-1
```

The first check creates synthetic people and companies through the actual directory transition, including separate first/last names, business structure, international country code, GST registration, TDS, place-of-supply state and role. It checks Contact, Customer, Supplier and combined roles; name operators, negation and case matching; all remaining filters; sorting; pagination; disabled records; CSV/Excel and selected exports; status preservation of credit and banking fields; legacy Supplier/Vendor deduplication; role changes through Edit Contact; validation rollback; organization isolation; and dashboard totals matching the active directories. It retains its synthetic records for preview. The second check verifies POS/KOT bills, receipts and both billing pickers, and excludes anonymous billing identities from directory screens and exports while preserving named customers.

The list controls use the shared Directory service. Export uses the same filtered data before pagination. Writes retain the existing create-contact workflow, use the current user's authorized organization, and require Contacts write access. Supplier is the displayed role; legacy Vendor IDs remain compatible.

Browser checks cover both shells, the centered filter dialog, closing menus/dialogs, creation, selected CSV download, bulk disable and row enable, the existing full-page editor and profile saving, and desktop/mobile layout. No reference localStorage records or mock actions are used.

Preview login: organization `POS_QA_A`, user `pos.qa`, public demo password `moqui`.

The Edit Contact tax check verifies direct GSTIN/PAN entry, removed TDS/MSME/CIN controls, retained stored metadata on save, invalid-number rejection, GST state saving and foreign-organization rejection. It uses blank/invalid tax identifiers rather than fabricating legal data.

## Customer Groups and Merge Contacts

```powershell
python docs/qa/contacts-directory/verify-groups-merge.py http://127.0.0.1:18131 zenith-contacts-preview-db-1
```

Exercises real create/update transitions, all group fields and status, input/duplicate validation, owned price lists, filtered CSV/XLSX, search/sort/paging, stored column preferences, customer-only member addition, idempotent assignment, member removal without deleting contacts, and cross-organization rejection. Merge checks preserve the kept primary email, transfer a missing phone and roles, deduplicate and transfer memberships, disable the source, populate organization-scoped history, and reject repeated, simultaneous, self, foreign and walk-in merges. Synthetic groups, price lists and contacts remain available for preview. No legal identifiers are fabricated.

The reference's localStorage actions are replaced by the existing ERP services. The native confirmation dialog accurately describes the ERP merge, including linked transaction references and tax registrations. Browser review covers Create Group and its return to the list, the group editor and member dialog, columns/filters, merge selections/preview/confirmation/history, and narrow layouts. Sidebar/top navigation retain their existing UI.

Write acknowledgements wait for their service transaction to commit before triggering a list reload. The group check exercises 20 immediate remove/add/reload cycles without sleeps and chooses an unused reserved sample phone for repeatable merge checks.

The native Add Company dialog retains the scoped optional GSTIN lookup and PAN/name autofill, while manual fields remain editable. The GSTIN client regression covers native-form reset and Person exclusion; the actual-renderer regression follows New Contact → Add Company on all three directories and verifies the submitted FormData fields on both shells. Removed dashboard shortcuts stay removed.

Existing `_openDialog=NewPersonDialog`, `_openDialog=NewOrgDialog` and `newContact=1` entry links open the corresponding shared native creation dialog after the directory loads. CRM dashboard quick-action regression checks the real Add Person dialog and profile type on both shells.
