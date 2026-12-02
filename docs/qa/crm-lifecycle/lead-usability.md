# Quick lead entry and follow-up verification

## Behavior

Quick Add Lead keeps contact, business, mobile, location, interest category, requirement, acquisition source and optional follow-up in the main section. More details retains email, tax, assignment, deal and campaign/tracking fields. Save & Add Another opens a blank form; successful creation clears the submitted source/assignee/category filters rather than narrowing the lead directory. Software, Hardware and Both have visible filters and are included in saved views and exports. Older records remain unspecified.

Administrators can enter a new source name in the same form. An entered name replaces the dropdown selection, reuses a matching active visible source, and commits only if the lead succeeds. Source configuration retains the existing administrator permission. Source correction is separate from general editing, supports original-only or original-and-latest, preserves touch dates, recalculates scoring and records the reason without creating a customer interaction. General edits do not submit a stale source.

Lead follow-ups show scheduled activities for open leads, with user-time-zone date boundaries, team/mine filters, counts and 25-row pages. The view links to existing completion and rescheduling actions. Custom roles select Follow-ups independently; that grant includes Activity Detail, while Activities alone does not grant the new queue. Lead links are shown only with lead access.

## Runtime regression

The staging acceptance workflow runs `check-lead-usability.groovy` before starting the HTTP JVM. Run it only in a disposable seeded Moqui/PostgreSQL runtime, with its demo password in `CRM_QA_PASSWORD`:

```sh
java -Dcrm.qa.disposable=true -cp 'WEB-INF/lib/*:execlib/*:runtime/classes' groovy.ui.GroovyMain /tmp/check-lead-usability.groovy
```

The suite exercises real services, persistence, screen actions and role-scope calculation. It covers category validation/update/view persistence, safe unassessed rating, duplicate rejection, inline-source reuse and rollback, submission replay, original/both correction, legacy nullable attribution, date/history preservation, score recalculation, foreign/inactive source denial, administrator boundaries, saved category views, due-date boundaries, terminal/foreign activity exclusion, ownership and pagination. Synthetic records are deleted by their captured IDs, and the original active-organization preference is restored.

Artifact authorization is disabled within the fixture harness so it can create/remove synthetic fixtures. Explicit service/group/organization guards are exercised; this is not a substitute for HTTP route-authorization tests.

## Browser checks performed locally

Using disposable records only, on both `/apps` and `/qapps`:

- Created quick leads with Software and Hardware interest, inline source reuse and unassessed rating; checked PostgreSQL records.
- Used Save & Add Another and verified a blank form plus an unchanged directory scope.
- Submitted a duplicate phone; creation was rejected, entered values were preserved, and the saved error appeared inside the capture dialog.
- Viewed advanced-field disclosure and native phone input.
- Filtered Software leads and verified the Hardware lead was excluded.
- Created a scheduled first follow-up, opened Upcoming and verified its linked business, contact, due time and next action.
- Corrected original and latest source in the Quasar dialog; verified readable source labels and the correction reason in the timeline. Confirmed the general edit form has no hidden source input.
- Inspected quick entry and follow-up cards at 390px and desktop widths. At 390px, document width remained 390px and cards stacked without page overflow.

The local runtime uses seeded demo data and no external providers. The production application was not deployed or changed by this PR. Physical-device testing remains a rollout check. Strict screen/service XSD validation is blocked by existing attributes unsupported by the published schema (`conditional-field@name`, `entity-find-one@disable-authz`); entity XSD validation passed. XML parsing, real Moqui compilation and both browser renderers were used as the executable checks.
