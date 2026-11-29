# WACRM completion implementation plan

**Goal:** Complete the native WhatsApp CRM capabilities in PR 313.
**Architecture:** Organization scoped Moqui entities, services and screens; shared durable outbound send path. Each subsystem owns separate files and tests.
**Spec:** ../specs/2026-11-29-wacrm-completion-design.md

## Global constraints
Preserve shared shell, enforce selected organization on every read/write, encrypt secrets, never retry ambiguous sends, never expose credentials, keep live integration limits explicit.

## Review focus
Cross-organization IDs; malformed template components; cycles and wait resumption; revoked/narrow API keys; AI/provider timeout.

### Task 1: Media and template messaging
- [ ] Extend existing send service and template metadata; implement bounded upload and authenticated media download.
- [ ] Add conversation controls and per-recipient broadcast substitution.
- [ ] Test payload construction and unsafe media inputs.

### Task 2: Workflow, AI and knowledge
- [ ] Add separate entities/services/screens for visual graph workflows and durable wait state, schedule, condition, tag, webhook actions.
- [ ] Add encrypted OpenAI/Anthropic settings, knowledge retrieval, draft and capped bot with handoff.
- [ ] Test graph validation, wait/branch execution and retrieval/limits.

### Task 3: REST and MCP
- [ ] Add separate scoped API key entities/services and public routes with hashed keys, expiry, revocation, bounded pagination and write opt-in.
- [ ] Implement REST and MCP adapters; test boundary and protocol handling.

### Task 4: Integration and verification
- [ ] Add contact metadata, activity/dashboard and feature coverage mapping to native Zenith team/account facilities.
- [ ] Add new screens to navigation, role mapping and smoke suite.
- [ ] Review all changes, run static/unit checks and stage acceptance; fix failures and update PR 313.
