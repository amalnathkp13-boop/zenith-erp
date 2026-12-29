# Regional UI language

Open **Language** in the shared header or account menu, choose a language, preview the labels, then save. English, Tamil, Telugu, Malayalam, Kannada and Hindi are available. The choice is saved as the signed-in user's `ZENITH_LANGUAGE` preference, so it persists across refreshes and navigation. POS and KOT open this preference page in a separate tab so choosing a language does not navigate away from an unfinished bill; refresh other open pages after saving.

The initial catalogue has 146 shared message keys. It covers navigation, selected dashboard labels and common POS/KOT controls. Untranslated page-specific copy falls back to English. This is not a complete translation of every feature's help text or status message.

Client translation only changes explicitly marked UI elements. It does not walk arbitrary text, change input values, translate product/customer/shop names, rewrite print names, or replace receipt templates. A marked action whose text changed to an in-progress message is left alone. Keyboard shortcuts and payment codes retain their original values.

The account locale is deliberately left alone. Changing it would also translate month names in PDFs, CSV files and WhatsApp bill text, and rename native Moqui labels such as Find Options that other scripts look up in English. Labels in native Moqui lists and forms therefore stay in English for now.

## Source and deployment

- Edit `component/zenith-erp-app/script/RegionalLanguageMessages.json`.
- Run `node docs/infra/assets/build.cjs`; commit the generated client catalogue and referenced shared bundles.
- No seed data or database change is needed. Restart the application as part of the normal deployment process.
- `node docs/infra/assets/build.cjs --check` checks that the generated data and bundles match their source.

## Verification

- Four lint guards, changed-screen XML parsing, JavaScript syntax and asset reproduction checks passed.
- `node docs/infra/ci/regional-language.mjs` checks six languages, English fallback, preview, SPA fragments, unchanged input/data/amounts, and preservation of action-progress labels. It needs Playwright; optional `PLAYWRIGHT_MODULE` and `CHROMIUM_PATH` select an existing local installation.
- Local runtime: the same sale made through the `/apps` billing screen in all six languages gave the same stored amounts, product names and receipt text. Bill, invoice, report print, tax, pricing and owner dashboard pages returned the same server text in English, Tamil and Hindi.
- Filters on Stock Levels, Stock Transfers, Contacts, Customer Groups and Purchase Orders open in Tamil as they do in English. Menu search accepts both the English and the chosen language. Folded sidebar groups survive a language change. Payment buttons keep their language after the cart changes. These were checked on both `/apps` and `/qapps`.
- Missing, empty and invalid session tokens, signed-out mutation, unsupported language codes and a harmless markup value were rejected without changing the saved choice. The setter ignores a caller-supplied user ID.
- A synthetic restricted staff scope passed the personal route check; exact synthetic user/group cleanup counts were zero. This is not a full staffed-login acceptance test.
- Language cards were checked at 1366, 768 and 390px. Regional sidebar labels wrap rather than clipping to one line.
- The existing inert POS checkout sample rendered the translated Cash label. KOT terminal entry rendered. No KOT bill was completed, no tax calculation was re-certified and nothing was printed on paper.

## Requested testing repositories

The screenshot repositories were evaluated outside the ERP checkout. Claude-BugHunter's CSRF/triage references and Agentic-Bug-Hunter's validation guidance informed the focused tests. The latter's scope checker ran against eight local URLs; a literal-IP rule ignores ports, so the harness separately pinned port 8080. HackTools supplied a harmless markup test case. Dirsearch ran a bounded unauthenticated GET check (one worker, two requests/second, eight supplied local paths, no recursion).

Strix's installed CLI help check passed; an autonomous scan was not run because no provider is configured. Reconftw's configuration was reviewed, but its full Linux toolchain was not installed or run. Awesome-Hacking and Awesome-OSINT-List are reference indexes, not executable tests; public-domain or identity reconnaissance was not performed. No third-party testing repo is added as an ERP runtime dependency. These checks do not imply an exhaustive penetration test or a guarantee that the entire ERP has no bugs.
