# TAX-G1-007 and TAX-G1-008

The reports share a document-identity problem. On master `13540c6e`, a registered customer's new Sales invoice has null buyer/supplier GSTIN and supply-state fields. Calculation resolves registrations, but GSTR-1 reads the missing invoice snapshot. The direct CreateInvoice screen also omits these fields. Country filtering drops Contacts' numberless Indian state hint.

New Indian drafts now initialize missing GST identities through one guarded service, used by both Sales service writers and the direct screen. Explicit document values remain authoritative; issued and foreign invoices are rejected. Non-Indian companies are skipped. Order conversion keeps its document GST values. A contact's selected registration type is persisted when adding a GSTIN and survives partial saves.

`verify-gstr1-classification.groovy` exercises the actual services with the disposable Tax fixture. Its 22 checks cover contact persistence, both invoice writers, registered/unregistered supply states, charged values, B2B non-duplication, T-0.01/T/T+0.01 classification, July/August 2024 thresholds, explicit-state item calculation, issued/foreign guards and fixture removal. Its transaction is rolled back. The guarded hidden QA transition installs only in the disposable Tax profile; normal production does not include it.

Local verification used an isolated H2 copy and current repository components. The regression passed, followed by authenticated HTTP verification of committed preview invoices/return JSON on both shells and the direct CreateInvoice screen. Existing Tax service coverage was also checked. The old local database required its missing state catalogue entry to be refreshed from the repository; no application calculation guard was bypassed.

The B2CL threshold expression is unchanged. Reference: [GST portal GSTR-1 guide](https://tutorial.gst.gov.in/userguide/returns/Creation_of_Outward_Supplies_Return_in_GSTR-1.htm).

Only disposable local preview documents remain, at the user's request for review. They are outside git and production; retain until localhost review, then discard the isolated runtime. CI tears down its entire disposable environment. No customer data, old issued invoice, bill number, historical return or production database is changed. Existing issued documents with missing data require a separate reconciliation; this change does not backfill them.

Hosted acceptance is pending when this draft is created. Keep draft until the user explicitly requests opening.
