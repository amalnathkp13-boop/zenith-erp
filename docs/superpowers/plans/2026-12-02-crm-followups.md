# CRM Follow-ups workspace

Spec: /Users/vishnu/Downloads/ZcERP_CRM_Followups_UI_Implementation_Report.pdf

## Global constraints
Preserve the shared ERP shell and CRM navigation. Start from origin/master 3ca42df4; do not include unmerged PR364. Use existing CRM activities and audited services, organization scope, user timezone and existing edit permissions. No customer data or production changes.

### Task 1: Implement the follow-up workspace
Interfaces: FollowUps.xml -> page query script and scoped FTL/CSS/JS; new workspace services -> existing schedule/reassign/complete/reschedule services.
1. Add disposable regression scenarios for completed queue, combined search/ownership counts, scheduling with a lead/owner, required outcome note, audited rescheduling and forbidden organization/owner edits. Run against the baseline and observe failure.
2. Implement grouped dated rows, summary counts, semantic queue colors, owner/search filters, pagination and useful empty state. Add accessible schedule/detail drawers using native forms. Keep server validation, audit history, linked lead and permissions.
3. Run service and browser checks on /apps and /qapps, including phone and keyboard behavior.
Expected: persisted state and audit events agree with the UI; no cross-organization mutation or shared-shell change.
4. Commit explicit paths only.
Task verification: run the focused disposable Follow-ups regression suite.

### Task 2: Review and publish
Interfaces: current branch -> existing GitHub guards and staging acceptance.
1. Run four lint guards and XML validation; perform fresh whole-branch review, fix important findings with regression evidence.
2. Open an issue-linked PR against master. Check every required check, repair any failures in this PR.
Expected: acceptance, guards and linked-issue pass on the final commit; PR remains open for review.
3. Tear down only the disposable stack and remove exact test fixtures.
Task verification: gh pr checks plus clean git status.

## Review focus
Authorization on every write and picker, atomic schedule/reassign, unchanged shared shell, retained notes/history and lead relation, account timezone boundaries, search counts/paging, drawer keyboard focus and qapps rendering.
