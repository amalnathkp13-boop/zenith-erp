# Native WhatsApp CRM verification

This workspace uses Zenith's CRM contacts, leads, segments, permissions, and selected organization. It connects directly to the Meta WhatsApp Business Platform. WACRM's separate Next.js/Supabase runtime is not required.

## Set up a test organization

1. Use an owner or CRM administrator account and select a test organization with CRM enabled.
2. Open **CRM → WhatsApp → Connection & quick replies**. Enter the Meta phone number ID, business account ID, Graph API version, access token, app secret, and a unique verification token. Enable the connection.
3. Register `https://<ERP_HOST>/WhatsAppWebhook?phoneId=<PHONE_NUMBER_ID>` as the Meta webhook callback and subscribe to `messages`. Use the same verification token. Do not put the access token or app secret in the URL.
4. Sync approved templates. Import CRM contacts if needed; only internationally formatted numbers are imported and they start without marketing consent.
5. Keep the two seeded scheduler jobs enabled: `zenith_WaBroadcastDispatch` and `zenith_WaAutomationDispatch` (one minute interval). Verify the service job log after deployment.

## Manual checks before a shop rollout

| Check | Expected result |
| --- | --- |
| Valid signed inbound message; repeat the same webhook | One contact, one conversation, one message, one unread increment. |
| Wrong `X-Hub-Signature-256` or unknown phone number ID | HTTP 403 and no CRM records created. |
| Inbound message from another organization | Records remain under the receiving Meta number's organization. |
| Reply within 24 hours, then submit the same form twice | One outbound attempt, with a visible delivery status. |
| Reply after the 24 hour window | Plain text is rejected; an approved template is offered. |
| Meta timeout after sending | Attempt remains visible as `NeedsReview`; do not send again until the provider result has been checked. |
| Delivery webhook before outbound row is saved | Status is retained and reconciled by the scheduler. |
| Quick reply, team assignment, status, unread reset, internal note | Each change appears in the same conversation and remains scoped to the selected organization. |
| Custom role with only the WhatsApp CRM submodule | Inbox and its detail screens work; other CRM submodules remain unavailable. |
| Draft broadcast with a segment and recorded consent | Recipient list can be reviewed before launch. Only pending recipients with current consent are sent. |
| Withdraw consent after draft creation | That recipient is skipped at send time. |
| Concurrent scheduler runs or provider timeout | No automatic second send for a claimed recipient or automation run; ambiguous attempts are marked for review. |
| Disable connection or revoke an approved template | Broadcast pauses; restore the connection/template and resume only pending recipients. |

## Feature coverage

| WACRM capability | Native Zenith workflow |
| --- | --- |
| Inbox, assignments, notes, consent, delivery/read state | WhatsApp inbox and conversation |
| Tags, custom fields, CSV import and deduplication | Contacts & tags; CSV accepts up to 1,000 rows |
| Deal pipeline and linked customer records | Existing CRM lead/pipeline/contact pages; WhatsApp contact links preserve tenant scope |
| Media replies and download | Conversation attachment form; tenant and phone scoped Meta download |
| Template variables and recipient personalization | Approved template metadata and values; `$name`, `$phone`, `$custom.field` substitutions |
| Image/video/document template headers | Administrator upload in Connection settings; renew locally after 29 days or when changing phone |
| No-code flows | Visual workflows: inbound or one-time scheduled trigger, keyword condition, branches, waits, tags, reply/template and named webhooks |
| AI assistant and optional bot | AI & knowledge: OpenAI/Anthropic BYOK, ranked knowledge, drafts reviewed before sending, bounded auto replies, human takeover and explicit resume |
| Volume, response times and activity | Insights & activity; existing CRM dashboard supplies pipeline value and sales activity |
| Team and account management | Zenith users, custom roles, organization membership and existing account/profile controls are shared across ERP and CRM |
| Scoped public REST API | `/WaApi/me`, `/contacts`, `/conversations`, `/messages`, `/templates`; bearer key only |
| MCP access | `/WaMcp`, stateless streamable HTTP JSON-RPC; read-only tools unless a key has sending scope and MCP writes explicitly enabled |

Knowledge retrieval supports keyword search and optional hybrid semantic search against up to 100 organization articles. Administrators can enable OpenAI text-embedding-3-small with an encrypted embedding key (or reuse their OpenAI reply key), then save each article to index it. Query embeddings combine cosine similarity with keyword ranking; unavailable or malformed vectors fall back to keyword search. Workflows have a maximum of 30 acyclic nodes; waits are bounded, scheduled triggers run once, and later configuration edits do not change queued run snapshots. Named webhook destinations are deployment-configured, not arbitrary URLs supplied by staff.

## Configure automation and AI

1. Enable `zenith_WaWorkflowDispatch` (one minute). Create a disabled workflow, add nodes, check the diagram and branches, then activate it. One-time schedules require a selected conversation.
2. For a webhook node with alias `ORDERS`, configure `ZENITH_WA_WEBHOOK_<ORG_UTF8_HEX_UPPERCASE>_ORDERS` as the exact HTTPS destination. No redirect is followed. Unconfirmed deliveries require review and are never automatically replayed.
3. Set an OpenAI or Anthropic key and an available model in AI & knowledge. Keys are encrypted and hidden. Add FAQ/policy articles. Enable the bot only after reviewing drafted answers against those articles.
4. A human takeover, staff assignment, customer handoff request or reply cap prevents automatic replies. To hand back, unassign the conversation and use **Resume AI and reset reply limit**. Resuming does not replay past turns.

## External access

An administrator creates a named, expiring API key with selected scopes. Copy it once; only its SHA-256 digest is stored. Send `Authorization: Bearer <key>` on every request. Never put keys in URLs. Revocation takes effect on the next request. Each key is limited to 120 requests per minute and reads are capped at 100 records with bounded offsets.

- `GET /WaApi/contacts?limit=50&offset=0`, `GET /WaApi/conversations`, `GET /WaApi/messages?conversationId=...`, `GET /WaApi/templates`.
- `POST /WaApi/messages` JSON: `{"conversationId":"...","requestId":"<UUID>","text":"Hello"}`. Alternatively send `templateId` and `templateValues` using the names returned by template metadata. A UUID request ID prevents repeated submissions.
- MCP client URL: `https://<ERP_HOST>/WaMcp`, using the same bearer header. Supported protocol negotiation, tools/list and tools/call share the REST authorization layer.
- Deploy both tracked nginx configurations when exposing the public API. Their 32 KiB buffered request limit applies before Moqui parses a body, including chunked uploads. Keep the Moqui backend private behind the proxy.

## Additional regression checks

| Check | Expected result |
| --- | --- |
| Edit an existing contact phone | Rejected; create a new contact with fresh consent instead |
| Edit a CRM display name, then receive a webhook | Saved name remains |
| Cross-organization conversation/message/template IDs | No data returned and no sends |
| CSV quoted commas, invalid fields, duplicate numbers | Correct parsing; invalid file rejected before writes |
| Attachment spoofed MIME or oversized content | Rejected before upload/send |
| Template variables or missing/expired/wrong-phone header | Validation error before send; broadcast pauses for missing header |
| Graph cycle, foreign target or unknown destination | Save rejected or run retained for review; no replay |
| Edit a workflow while a wait is pending | Existing run keeps its original graph |
| Take over while an AI draft is pending | Automatic sender rechecks the thread before claiming a send |
| AI draft | Populates reply editor once; sending is a separate action |
| Resume bot after takeover | Resets cap deliberately, leaves past turns untouched |
| Browser login but no bearer key | REST/MCP return unauthorized |
| Revoked/expired/narrow key, MCP writes disabled | Request/tool denied without data mutation |

## Verification evidence and limits

Focused Groovy tests cover payload validation, media header ownership, shared send claims, contact normalization/CSV, graph traversal/wait resumption, knowledge ranking, bot handoff/cap, API key lifecycle and REST/MCP authorization. CI also boots disposable Moqui, renders the new pages on both shells, edits a synthetic contact and checks PostgreSQL state, and exercises REST/MCP routing, tenant isolation and revocation. See the PR's latest CI result for the current run.

No live Meta, OpenAI, Anthropic or webhook-destination credentials were supplied. Provider delivery, template approval, quality limits, actual AI answer quality and external webhook delivery still need the configured sandbox checks above before rollout. The shared `ZenithApp.xml` baseline has an unrelated strict-XSD `subscreens` issue; modified WhatsApp XML is validated independently.
