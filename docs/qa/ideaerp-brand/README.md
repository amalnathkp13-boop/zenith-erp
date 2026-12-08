# ideaERP branding and account screens

The approved brand uses deep navy, bright blue, an orange/gold diamond, and light account pages. Technical module names, organization IDs, PWA launch identity and offline storage/protocol names remain compatible.

## Regression fixes

| Before | After |
| --- | --- |
| 150px wordmark overflowed the 62px collapsed sidebar | 28px diamond stays inside the sidebar; expanded mode retains the wordmark |
| Legacy system-dark rules conflicted with the supplied white logo | Shared light sign-in, signup and onboarding styles under either system preference |
| Fixed 380px sign-in form clipped its fields on narrow phones | Form and controls fit their card at 390px and 320px |
| Bootstrap clearfix elements occupied signup grid cells | Only the two actual form/feature panels participate in the grid |
| Native onboarding selects and section headings broke narrow layouts | Constrained selects, full-width section headings and responsive field columns |
| Self-closing Quasar icons were invalid on the public HTML page | Closed decorative spans retain all feature labels |

## Run against disposable staging

The normal staging-acceptance workflow runs this automatically after installing its existing Puppeteer dependency and saves an `ideaerp-brand` artifact.

```sh
IDEAERP_QA_DISPOSABLE=1 node docs/qa/ideaerp-brand/verify-runtime.cjs http://localhost:8080
```

Use `PUPPETEER_EXECUTABLE_PATH` to reuse an installed Chrome and `IDEAERP_QA_OUTPUT` to select the evidence folder. The loopback-only guard rejects production addresses. The test follows Moqui's configured loopback form origin so CSP and font CORS remain enabled. Login uses the existing disposable CI fixture, configurable with `SMOKE_USER`, `SMOKE_PASS` and `SMOKE_ORG`.

Coverage: logo loading; account-page light/dark system preferences; desktop, 390px and 320px field containment; visible labels; reset/change tab navigation; keyboard-accessible password reveal; native required-field validation; preserved signup controls and feature content; normal organization login; expanded/collapsed sidebars and reload persistence in both shells; PWA launch URL/scope compatibility; browser JavaScript errors.

No tenant is provisioned, password changed, reset email sent, or existing bill modified by this test. Google/SSO/MFA conditional server transitions remain intact; live identity-provider authentication is outside this presentation check. Staging's existing POS, Sales, Tax and organization-isolation suites remain enabled.

Approved blank-form previews: [Sign in](screenshots/sign-in.png), [Sign up](screenshots/sign-up.png).
