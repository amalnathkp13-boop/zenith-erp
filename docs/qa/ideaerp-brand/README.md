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

## Browser and home-screen icons

The shared HTML head uses the approved orange diamond, a 32px PNG favicon, and a 180px Apple touch icon. The public website manifest and public `/zenithstatic/pos-manifest.json` alias for the existing POS manifest use opaque 192px/512px PNGs with padding inside Android's maskable safe area. The POS launch ID, URL and scope are retained. The browser check also requires exactly one manifest in the head, public PNG responses with the declared dimensions, and the current title on account pages and both app shells.

`docs/infra/framework-patches/patch-webroot-site-icons.sh` removes old header icon/manifest metadata and the database-driven shortcut-icon loop, then inserts `template/branding/SiteIcons.html.ftl`. It is applied by the image build and staging workflow. For an installation with a bind-mounted header, apply the same patch to the active header before restarting. This covers existing databases with legacy theme rows.

Regenerate the four PNG assets from `ideaerp-icon.svg` with `node docs/qa/ideaerp-brand/generate-icons.cjs` in an environment providing `sharp`. The SVG is the source of the approved mark. The service worker revalidates manifests to discover updated icons. iOS and Android home-screen installation should also be confirmed on physical devices after deployment.

Verified for this fix on a disposable clean-image runtime with four legacy ZC shortcut-icon theme rows deliberately retained. The expanded account-page and two-shell browser suite passed, as did iPhone WebKit and Android Chrome emulation on the three public account pages. The manifest cache regression covers online refresh and offline fallback for both public manifests and the legacy POS URL. The shared header patch passed stock-header and captured legacy-header checks, repeat application, and rejection of a truncated header.

Platform requirements are documented in [Apple Web Clip icons](https://developer.apple.com/library/archive/documentation/AppleApplications/Reference/SafariWebContent/ConfiguringWebApplications/ConfiguringWebApplications.html) and [manifest icons](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest/Reference/icons).
