# CRM Activities and Contacts acceptance

Use a disposable organization and synthetic records. Verify each flow on `/apps` and `/qapps`, at desktop, tablet and 390 px mobile widths. Do not use real customers.

## Activities

- Confirm unchanged header, sidebar, module tabs and navigation. Open Activities and compare its four summary cards with stored activities.
- Combine type, owner, state and text filters. Match the result count with pagination and exports. Switch Timeline/Agenda; Agenda must exclude completed/cancelled work and retain the date range.
- Log a completed call with a past time, outcome, notes and duration. Select Note: saved outcome is `Note saved` and duration is empty. Reject future log dates, blank outcomes and negative durations.
- Schedule a future task; reject past dates and unauthorized assignees/linked records. Review the scheduled row, complete it with outcome and note, and verify audit history and Completed state.
- Open the drawer using keyboard; verify focus enters it, Tab remains inside, Escape closes it, and controls remain reachable on mobile.
- Use Advanced filters, saved views and CSV/XLSX exports. Check Leads, Pipeline and Follow-ups regression paths.

## Contacts

- In an empty organization, show one useful empty state without an empty table. With existing contacts, search for a nonexistent value and verify a distinct Clear filters action.
- Add a company, then a person linked to it. Verify live People/Companies/Customer/Prospect counts. Search by name/company/email/phone and combine directory/type/sort controls.
- Open a row, inspect contact methods and company link, then close. Preserve query and scroll. Verify keyboard focus, Escape and mobile dismissal.
- Edit a person/company, keeping the same party ID. Verify existing lead/opportunity/activity links, accounting fields and roles remain intact.
- Reject invalid email/phone, foreign company/party IDs, and normalized duplicate emails/phones. Failed requests must not create or mutate records.
- Preview CSV with custom header mapping, quoted commas, empty cells, repeated emails, invalid phones and an unknown company. Preview must create nothing. Invalid email domains such as `example.invalid` must be Failed in preview. Confirm and compare imported/skipped/failed counts with committed records. A save-time failure must roll back only that row, keep earlier and later valid contacts, and display its failure. Retry from a fresh preview: committed contacts are skipped and a corrected failed row imports once. Retry the confirmation: require a fresh preview.
- Related data and links must only be shown for CRM routes granted to the current role. Test Activities-only, Contacts-only, CRM manager, read-only and a second organization.
- Confirm import and editor cancellation preserve existing data. No sample contacts should appear in a non-test organization.

## Evidence

Local parsing and repository guards are recorded in the PR. Disposable CI performs service and browser checks. Manual acceptance and screenshots must be reviewed before the draft is marked ready; do not equate static validation with rendered UI acceptance.
