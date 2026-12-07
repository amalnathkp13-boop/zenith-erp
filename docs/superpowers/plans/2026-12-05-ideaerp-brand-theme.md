# ideaERP Brand and Local Preview Plan

Goal: rename the visible product to ideaERP and match the supplied Ideastone navy, blue and orange logo, then let the user review localhost before any PR.

Architecture: retain the existing Moqui components, routes, roles, databases and navigation structure. Update presentation assets and brand colour values in the existing CSS/inline styles. Keep protocol headers, cache keys, platform organization IDs and financial calculations compatible.

Brand reference: the user-supplied ideaERP wordmark and official Ideastone Technologies logo. Palette sampled from the official image: blue #016BF7, navy #031A3C, orange #F97715 and gold #FEAE33. Use white backgrounds, readable blue text, and existing semantic success/error colours.

- [x] Inventory visible brand names, images, login overrides, PWA and print footers.
- [x] Apply the wordmark and compact diamond icon; update default theme resources and cache versions.
- [x] Replace old violet brand values while preserving status colours and workflow logic.
- [x] Validate XML, JavaScript, assets, contrast and repository guards.
- [x] Run an isolated localhost preview using existing Docker images and a fresh demo database. Preserve all existing volumes and containers; disable automatic restart.
- [x] Inspect both ERP shells, login, representative modules, POS and mobile/dark layouts; provide the localhost link and screenshots.
- [x] User verified the localhost preview and approved one combined PR for all branding and account-page changes.

Review focus: legacy branding resource URLs, dark-mode logo legibility, POS/PWA identity and offline compatibility, inline brand colours, unchanged navbar/sidebar behaviour.

Validation: XML and JavaScript syntax, repository guards and whitespace checks passed. Browser checks covered login plus Dashboard, CRM, Sales, Inventory and POS in both shells, mobile layout and authenticated PWA identity. Dark filled-button hover contrast verified at 6.69:1. Final read-only review found and corrected a duplicate asset version and dark hover fill contrast. PR/push deliberately pending user approval.

Authentication UI follow-up: replaced the legacy automatic dark login presentation with a shared white, navy, blue and orange account-screen theme. Added persistent credential labels, correct autocomplete hints, keyboard-accessible password visibility controls, responsive form sizing and grouped signup fields. Matched `/signup` and `/get-started`; retained conditional Google/SSO, MFA and all server-side login/reset/change/registration transitions. Browser checks passed for all three pages with light/dark system preferences at desktop, 390px and 320px widths, including visible control containment, logo loading, tab navigation, password reveal, required login fields, native select controls, subdomain availability and normal organization sign-in. No tenant provisioning, reset email or live Google authentication was performed. XML parsing, JS syntax, shared repository guards and whitespace checks passed. No PR or push; local approval remains pending.

Focused visual regression fixes: excluded Bootstrap clearfix pseudo-elements from the signup grid, spanned generated section headings across both form columns, constrained the legacy 380px sign-in form to its mobile card, sized native onboarding selects, and replaced non-rendered self-closing Quasar icon tags with closed decorative spans on the public page. Form-control containment and feature-heading visibility were then verified in the browser. Primary button text contrast is 4.72:1, navy text 17.26:1, muted text 5.87:1, and input borders 3.17:1 against white. Final authentication assets are cache-versioned; preview services retain restart=no.

PR packaging: linked issue #414; added a reproducible Puppeteer regression and staging CI artifact step for approved branding and account screens. Public screenshots contain blank forms. GitHub staging acceptance must pass before the PR is marked ready.
