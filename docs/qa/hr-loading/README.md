# HR-UI-001 loading consistency

The HR workspace loads its browser module and then reads workspace data asynchronously. A plain status span was the only initial content. Its host had no reserved height, so the shell footer appeared near the top while HR was pending. Classic Copilot positioning also depended on its later JavaScript style injection.

The host now reserves viewport height before styles or data arrive. Loading status remains available to assistive technology. Classic navigation reuses its existing top progress functions when HR busy state changes, and Quasar uses its existing LoadingBar. Errors clear busy state and retain Retry. A read that does not respond within 30 seconds reaches that same recovery UI. A detached workspace cannot render its completed read into a later route. Classic Copilot has its existing fixed positioning from initial markup.

The template's existing timestamp bundle version includes hr-workspace.js and both imported bundles. Changing the module updates that URL on both shells. No duplicated loader, business query, entity or permission logic is introduced.

## Local verification

Verified against fresh upstream a5167d4c in an isolated localhost Moqui/H2 runtime using existing synthetic CI Tenant A fixtures. No data writer was exercised.

- 32 browser assertions passed across /apps and /qapps. They cover held data responses, accessible hidden loading status, viewport height, fixed Copilot, shared progress, data success, visible read-error recovery, Retry, desktop/mobile overflow and all seven HR routes.
- A stalled read timed out after 30 seconds, cleared busy state and offered Retry.
- 2 module-load-failure cases passed. Both surfaces show an actionable refresh message and clear busy state.
- 12 navigation controls passed over two POS -> CRM -> HR cycles per surface. Non-HR documents contain no HR workspace host.
- Desktop and 390px widths were checked. Real browser screenshots were retained locally for user review.
- Four repository guards, changed XML parsing, JavaScript syntax and whitespace checks passed.

Browser fault injection is confined to the test browser. No production endpoint was contacted. Existing fixture data was left unchanged. Six additional sidebar-click checks passed for POS -> CRM -> HR on both shells, including actual Quasar SPA navigation.

GitHub acceptance is separate and must be checked on the pushed head. Keep the PR draft until the user approves opening.
