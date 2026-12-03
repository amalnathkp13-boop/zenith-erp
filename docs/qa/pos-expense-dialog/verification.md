# New Expense dialog

Verified on 2026-12-03 in a fresh, disposable Docker runtime bound to loopback only.
All screenshots use the synthetic POS QA tenant; no production data or services were used.

The dialog keeps its native form, date picker, category/payment selectors, fields and validation.
A receipt icon and introduction establish the header. A focused, full-width amount panel uses
larger numbers and a rupee prefix. Date/category and payment/reference share desktop rows;
description spans the width. Mobile uses one column with scrollable content.
The purple Save Expense button sits in a muted footer with currency context and fills the mobile width.
Dialog styles are scoped to New Expense; the Expenses page and budget forms retain their styles.

Native Quasar saving exposed an existing problem: a transition declared `method="post"`
is unresolved during GET rendering, so its form becomes `m-form-link` and navigates without saving.
The transition now uses the repository's existing action-level POST guard pattern so Quasar renders
`m-form`. Module write access, organization scoping, positive-amount validation, transaction handling,
CSRF protection and the entity write remain in place.

All 78 maintained Expenses regression checks and 52 focused dialog checks passed (130 total).
The 52 dialog checks were repeated after the final visual refinements. Coverage includes
both `/apps` and `/qapps`:

- Dialog layout at 1366×900, 768×900, 390×844, 320×640 and 844×390; no horizontal clipping,
  readable date value, and a reachable save button.
- Native category/payment selection, saving one expense and asserting stored values and organization.
- Zero-amount rejection and closing without saving.
- GET and missing-CSRF rejection through the existing Expenses runtime regression suite.
- Existing filtering, pagination, export, analytics, budget persistence and cross-organization deletion denial.
- Synthetic expenses removed through the guarded delete transition by exact IDs; original budget restored.
- CSS-comment, party-picker, cross-module-transition and form-DOM-collision guards.

Run the maintained regression suite using the disposable POS runner with `POS_QA_FOCUS=expenses-ui`.

| Surface | Desktop | Mobile |
| --- | --- | --- |
| Bootstrap | ![Bootstrap desktop](apps-dialog-1366.png) | ![Bootstrap mobile](apps-dialog-390.png) |
| Quasar | ![Quasar desktop](qapps-dialog-1366.png) | ![Quasar mobile](qapps-dialog-390.png) |
