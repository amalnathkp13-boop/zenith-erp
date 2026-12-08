# CRM audit and regression checks

This change addresses [issue #444](https://github.com/amalnathkp13-boop/zenith-erp/issues/444).

## Reproduced and corrected

| Problem | Root cause | Correction |
| --- | --- | --- |
| Rejected follow-up replaces the editable page with a rendering exception | Ordinary saved errors are strings; the screen read `.message` from every error | Normalize strings and structured validation errors before rendering |
| Lead dialog has narrow fields, inconsistent labels and off-screen save buttons | Legacy size-based fields and a dialog without a viewport-bounded scrolling area; Bootstrap portals lose page-scoped styling | Scope native CRM dialog content, use full-width fields and two columns on desktop, one on mobile, scroll internally and keep lead actions visible |
| Fast dropdown selection swallows the following Confirm click | Portalled menu still receives pointer events during its leave animation | Make dismissed CRM-dialog menus transparent to pointer events; retain open-menu interaction |
| Mobile Quasar labels paint across lead save actions | Native floating labels paint above the sticky footer | Keep the opaque footer above those labels |
| WhatsApp personalization help shows a template exception | Dollar-prefixed example values are interpreted as Groovy expressions | Render those sample values literally in broadcasts and conversation help |
| Reports filters overflow the mobile page | Bootstrap negative form-row gutters exceed CRM content padding | Contain the filter rows and their selects at mobile widths |
| Prospect badge loses its semantic background | Invalid concatenation of a CSS variable and hex suffix | Restore the valid warm badge background |
| Older report/API tests stop before assertions | Fixtures omit the newer pipeline selector, resolved stage labels and template-read scope | Update only fixture inputs; retain the behavioral assertions and run them in CI |

The existing form services, field names, optional data, role checks, menus and shared ERP navigation are retained. New source creation remains available under More details. Layout wrappers affect CRM dialog content only. No migration or billing calculation changes are needed.

## Scope

The audit covers Dashboard, Leads, Pipeline, Follow-ups, Activities, Contacts, Sources & Campaigns, Segments, Reports, Workflows, lead import, settings, pipelines, targets and WhatsApp connection/contacts/broadcasts/automation/insights/workflows/knowledge/API-key pages.

Existing disposable suites verify lead create/edit/assignment/qualification/conversion, source attribution, saved views, list/board parity, pipeline handoffs/outcomes, activity scheduling/completion/rescheduling, contact validation/import, campaign URLs, segments, reporting periods/currencies, owner rules, role restrictions, organization isolation, saved records and filtered CSV/XLSX exports. WhatsApp tests use local contracts and synthetic HTTP fixtures. No real provider messages are sent.

## Run

Use the clean disposable staging runtime and seed from `.github/workflows/staging-acceptance.yml`. Never point these commands at a shop database. The browser checks require loopback port 8080 and the synthetic demo session; the form test additionally inspects the database container for tmpfs storage.

```sh
CRM_AUDIT_DISPOSABLE=1 CRM_AUDIT_DB=<disposable-db-container> \
  CRM_AUDIT_OUT=/tmp/crm-form-audit node docs/qa/crm-audit/verify-forms.mjs
CRM_AUDIT_DISPOSABLE=1 CRM_AUDIT_OUT=/tmp/crm-page-audit \
  node docs/qa/crm-audit/verify-pages.mjs
node docs/qa/crm-audit/check-presentation.cjs
```

Before starting HTTP, run `check-template-help.groovy` with the runtime classpath and `-Dcrm.qa.disposable=true`. It exercises the production resource renderer with deliberately conflicting context values to prove examples remain literal.

`verify-forms.mjs` checks rejection/error rendering and unchanged activity counts, retained input on Bootstrap, usable field widths, viewport bounds, visible actions and footer layering on both renderers at desktop/mobile widths. Quasar's form wrapper uses `display: contents`; tests wait for its visible field rather than a nonexistent wrapper box. Quasar saved-error rendering is checked through the `.qvt` child fragment, matching its normal rendering path.

`verify-pages.mjs` checks 23 pages on two renderers at two widths, totaling 92 page/layout combinations. It waits for mounted content, checks response status, template errors and horizontal containment. It is read-only.

## Limits

Real Meta/WAHA delivery, template approval and AI-provider behavior require configured sandbox accounts. The local audit does not enable integrations, send customer messages or deploy changes. Passing this finite test matrix is not a claim that every possible CRM input has been exhausted.

## Visual review

- [Lead dialog before](evidence/lead-before.png)
- [Lead dialog after, desktop](evidence/lead-desktop.png)
- [Lead dialog after, mobile Quasar](evidence/lead-mobile.png)
- [Broadcast help rendering failure before](evidence/broadcast-help-before.png)

## Verification evidence

The baseline CRM service/template suites passed (nine suites). The separate full browser suites passed: 25 lead acceptance groups, 14 pipeline groups, both follow-up lifecycles, segments/reports/workflows persistence and exports, dashboard drill-down parity, and synthetic WhatsApp REST/MCP routing and revocation. The shared smoke passed 99/99 render and interaction checks.

New regressions were observed failing before their fixes: follow-up saved-string error rendering, lead viewport/actions, mobile footer paint order, Prospect badge background, and literal template help. The production resource-renderer test fails on the original broadcast label and passes both corrected labels. The final PR check run is the authority for the exact committed candidate.
