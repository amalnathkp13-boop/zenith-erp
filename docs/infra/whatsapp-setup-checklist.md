# WhatsApp (CRM engine, PR #313) — infra rollout checklist

Companion to [`whatsapp-waha.md`](./whatsapp-waha.md) and the runtime checks in
[`../qa/crm-whatsapp/README.md`](../qa/crm-whatsapp/README.md). Consolidated from those
docs plus the pre-merge review (security / org-isolation / no-op).

The feature is **no-op for existing tenants** until **A–C** exist *and* a tenant is paired.
Defaults are off (`WaAccount.isActive='N'`, bot off, broadcasts refused on WAHA). Nothing
auto-sends or charges without per-org config.

## A. WAHA server (Docker, on the server)
- [ ] Add `devlikeapro/waha:<pinned-tag>` to the prod compose, on the **Moqui network**, with **no published ports** (internal only — this is the key security boundary; see §H).
- [ ] Set `WAHA_API_KEY`; mount a **sessions volume** so pairings survive restarts.
- [ ] Choose **Core vs Plus**: Core = one WhatsApp session total → set `ZENITH_WAHA_CORE_ORG=<one orgId>`; Plus (paid) = one session per org.

## B. Moqui container env (set on the container, NEVER in git)
- [ ] `ZENITH_WAHA_URL`
- [ ] `ZENITH_WAHA_API_KEY`
- [ ] `ZENITH_WAHA_WEBHOOK_KEY`
- [ ] Optional: `ZENITH_WAHA_CORE_ORG`; `ZENITH_WA_WEBHOOK_<orgHex>_<alias>` (per workflow webhook)
- [ ] Apply via `build-from-git.sh promote` (recreates the container, so the env must be present) — not a bare `compose up -d moqui`.

## C. WAHA → Moqui inbound webhook (WAHA config)
- [ ] `WHATSAPP_HOOK_URL=http://moqui:8080/WahaWebhook` (internal, not through nginx)
- [ ] `WHATSAPP_HOOK_EVENTS=message,message.ack`
- [ ] `WHATSAPP_HOOK_HMAC_KEY` = the **same value** as `ZENITH_WAHA_WEBHOOK_KEY`
- [ ] Media download on

## D. nginx (host)
- [ ] Apply the `location ~ ^/(WaApi|WaMcp)` block (32k body, 10s/30s timeouts) from `docs/infra/nginx/sites-enabled/erp.zetaclantech.com`; `nginx -t` + reload. (The repo copy is not auto-applied.)
- [ ] **Hardening:** add a `limit_req` zone on `/WaApi|/WaMcp` — the app only throttles *after* a valid key, so an edge limit covers invalid-token / DoS.

## E. Seed data (prod) — else nothing runs in the background
- [ ] Load `WhatsAppSeedData.xml` (the 3 per-minute CRM jobs)
- [ ] Load/create the `zenith_WhatsAppRetry` job (else the retry never fires)

## F. Indexes (verify after first table creation)
New entities are new tables; Moqui should create their indexes at table creation — verify with `\d` on prod. No *existing* table gains an index (no manual-DDL risk there).
- Unique indexes that matter: `WA_ACCOUNT_PHONE_UQ`, `WA_CONTACT_PHONE_UQ`, `WA_CONVERSATION_CONTACT_UQ`, `WA_MESSAGE_META_UQ`, `WA_MESSAGE_REQUEST_UQ`, `WA_PENDING_STATUS_UQ`, `WA_TEMPLATE_NAME_UQ`, `WA_API_KEY_DIGEST_UQ`
- Non-unique: `WA_API_KEY_ORG`, `WA_FLOW_RUN_DUE`, `WA_AI_TURN_DUE`, `WA_MSG_ORG_DATE`, `WA_MSG_STATUS`

## G. Per tenant (in-app, when enabling a tenant)
- [ ] QR-pair the number; set the toggles in **Integrations**; add `WaAccount` settings in **CRM**.
- [ ] For **Meta Cloud API** instead of WAHA: phone-number id, WABA id, access token, app secret, verify token; point the Meta webhook at `/WhatsAppWebhook?phoneId=…`.
- [ ] Run `docs/qa/crm-whatsapp/README.md`'s runtime checks on this **one pilot tenant** before going wider.

## H. Policy / before-enabling
- [ ] WAHA is **unofficial → ban risk**. Keep the account warm; record **consent** before any out-of-24h-window message (the code enforces the window; consent is operational).
- [ ] **Cap the credit-reminder backlog** before enabling reminders on a tenant — otherwise old "awaiting provider" reminders blast out at once (ban-risk/spam). (Pre-merge review follow-up.)
- [ ] Trust boundary: the WAHA inbound path uses one shared HMAC key for all orgs — safe **only** because WAHA is unpublished/internal (hence §A "no published ports"). Meta's path is per-org (`appSecret`).

## Review summary (as of PR #313 @ e93ca94b)
- Security: **SAFE** — webhooks fail-closed + HMAC-verified (constant-time), credentials encrypted, API keys hashed + org-scoped + rate-limited, no SSRF, media path-traversal guarded.
- Org isolation: **SOUND** — no cross-tenant read/write across screens, webhook ingest, and the REST/MCP API.
- No-op safety: **SAFE** — inert until configured; policy guards (broadcasts refused on WAHA, 24h window, idempotent sends, POS-receipt 3-cap, billing paths try/catch-isolated) all gate.
- Pre-merge code fix landed: `Terminal.xml` `check#WhatsAppAllowed` wrapped in try/catch (so the POS render can't break if the setting table is absent).
