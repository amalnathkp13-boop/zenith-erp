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

The shared HTML head uses the approved orange diamond, a fresh v3 32px PNG favicon,
a 16/32/48px ICO at `/favicon.ico?v=3`, a monochrome Safari pinned-tab mask, and a
180px Apple touch icon. The public website manifest and public
`/zenithstatic/pos-manifest.json` alias retain their existing opaque 192px/512px
home-screen PNGs and POS launch identity. The browser check requires exactly one
manifest, public icon responses with the declared dimensions, and current icon
metadata on account pages and both app shells.

`docs/infra/framework-patches/patch-webroot-site-icons.sh` removes old header
icon/manifest metadata and the database-driven shortcut-icon loop, then inserts
the current `template/branding/SiteIcons.html.ftl`. Previously branded headers are
upgraded too. It also replaces the framework root favicon transition: resolving
an application URL relative to the framework component returned 404 even though
the PNG linked in the HTML worked. Both outputs are validated before either file
is changed. The image build and staging workflow apply the patch. For an
installation with a bind-mounted header or webroot.xml, apply it to those active
files before restarting; an image rebuild cannot replace a bind mount. Sync the
tracked patch/Dockerfile build inputs through the normal host-config deployment
step before rebuilding. No host configuration or production deployment is
performed by the verification scripts.

```sh
node docs/qa/ideaerp-brand/check-site-icons-patch.cjs
IDEAERP_QA_DISPOSABLE=1 node docs/qa/ideaerp-brand/verify-tab-icons-engines.cjs http://localhost:18086
```

This fast regression covers clean headers, the previous branded header, repeated
application, and truncated header/root rejection without partial changes. The
runtime suite also accepts isolated loopback port 18086 for concurrent local
verification without taking over the existing preview on 8080.

Regenerate the PNG/ICO assets from `ideaerp-icon.svg` with
`node docs/qa/ideaerp-brand/generate-icons.cjs` in an environment providing `sharp`.
The ICO embeds three PNG frames of the approved mark. The fresh tab-icon filename
avoids reusing the previous favicon URL. The service worker still revalidates
manifests. Safari can retain site icons for existing tabs/bookmarks; after the fix
is deployed, reopen the site in a new tab if the old tab has not refreshed. A
physical Safari tab/pinned-tab and iOS/Android home-screen installation remain
device acceptance checks; headless engines cannot inspect Safari's saved-icon
database.

The tab-icon follow-up in issue #640 was verified on a disposable clean-image
runtime with two deliberately inserted, higher-priority legacy ZC theme rows.
The full Chromium account-page/two-shell/POS suite passed. The focused engine
runner checks Chrome, Firefox and WebKit on Login, signup, onboarding and both
Dashboard layouts, including actual ICO decoding. It requires the corresponding
Playwright browsers; `IDEAERP_QA_ENGINES=edge` additionally checks an installed Edge.
The manifest cache
regression covers online refresh and offline fallback for both public manifests
and the legacy POS URL. The patch passed stock, previous-brand and captured full
framework header/root checks, repeat application, and truncated-input rejection.
`tab-icons-verification.json` records the public fallback before/after, browser
checks and cleanup. Chrome and WebKit passed locally. Native Safari WebDriver
rejected the session because remote automation is disabled. Firefox failed to
launch in both headless and visible-window modes on this Mac (renderer/sandbox
errors), so its application checks remain unverified. Edge is not installed;
Chrome provides Chromium-engine evidence, not an actual Edge test. The runner
can repeat Firefox/Edge checks on a supported workstation. No Safari settings
were changed and no shop account was used.

Platform requirements are documented in [Apple Web Clip icons](https://developer.apple.com/library/archive/documentation/AppleApplications/Reference/SafariWebContent/ConfiguringWebApplications/ConfiguringWebApplications.html) and [manifest icons](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest/Reference/icons).
