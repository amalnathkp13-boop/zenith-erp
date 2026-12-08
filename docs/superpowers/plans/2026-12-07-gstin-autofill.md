# GSTIN Autofill Implementation Plan

> Execute natively using superpowers:executing-plans. Review the whole branch after implementation.

**Goal:** Fetch company details from a GSTIN without interrupting manual customer or supplier entry.

**Architecture:** A scoped Contacts service wraps the existing India validator and the reviewed MIT GST portal session/CAPTCHA sequence. A shared delegated client script adds suggestions to existing forms. Integrations uses the same lookup.

**Tech Stack:** Moqui XML services/screens, Groovy, native browser JavaScript, existing India GST validation.

**Spec:** `docs/superpowers/specs/2026-12-07-gstin-autofill-design.md`

## Global Constraints

- No real credentials, real customer fixtures, paid calls or production writes.
- Preserve both renderers, contact save paths, shared navigation and issued bills.
- Bind server-side CAPTCHA sessions to the authorized user, active organization and GSTIN. No paid API credentials.
- No new runtime dependency, database migration or background server.

## Review Focus

- A user changes the GSTIN or name while a lookup is in flight.
- A view-only or foreign-organization request must never consume credits or read cache.
- HTTP success with a wrong identity or malformed data must not populate the form.
- Duplicate requests, expired cache and upstream failure must remain bounded.
- The company name may exceed the existing 120-character limit and must not be truncated silently.

### Task 1: Scoped lookup service

Files: create Contacts `GstinServices.xml`, `script/GstinLookup.groovy`, and `docs/qa/gstin-autofill/check-lookup.groovy`.

- [x] Write failing mock-provider tests for authorization, validation, normalization, cache, throttling and provider response failures.
- [x] Run with the staging runtime's Groovy and verify missing implementation failure.
- [x] Implement `zenith.contacts.GstinServices.lookup#Gstin(gstin)` returning `lookupResult: Map`.
- [x] Run tests and verify no real provider requests.

### Task 2: Contact entry and verification screen

Files: Contacts child transition include, shared `gstin-autofill.js`, ZenithApp asset registration, Integrations lookup screen/service and component dependency.

- [x] Write browser tests for empty-field autofill, manual-value preservation, explicit application, invalid/inactive responses and stale results.
- [x] Run tests before implementation and observe failure.
- [x] Implement POST-only lookup transition and shared client enhancement for company-create forms.
- [x] Replace format-only Integrations result with the shared lookup result, keeping historical rows intact.
- [x] Verify both renderers and existing manual save behavior in disposable staging.

### Task 3: Delivery

Files: setup/limitations document, upstream attribution, CI regression wiring.

- [x] Document server configuration, provider costs, source/license, scope and cache behavior.
- [x] Run lint guards, targeted tests and a whole-branch review, addressing meaningful findings.
- [ ] Commit explicit paths, push feature branch and open PR closing #434. Verify actual GitHub checks.
