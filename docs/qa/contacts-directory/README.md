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
