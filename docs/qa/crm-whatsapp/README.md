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

## Current scope

This change implements a shared inbox, CRM contact and lead links, assignments, notes, replies and quick replies, Meta templates, consented broadcasts, delivery tracking, and inbound/keyword/first-contact automations. Existing Zenith CRM provides the sales pipeline and segmentation. Media download/send, template variables, visual branching/wait workflows, AI draft replies and knowledge base, and a public REST/MCP API are not part of this change. Do not represent this as full WACRM feature parity.

Static validation: the new WhatsApp XML, CRM mount, role service, and component configuration pass Moqui XML schemas (with Xerces full schema checking disabled for the framework's existing wildcard ambiguity); Groovy script parsing and the repository's four lint guards also pass. The shared `ZenithApp.xml` already fails strict schema validation on `subscreens` in the unchanged baseline. Live Meta webhook, scheduler, browser, and multi-organization checks require a running ERP and Meta test credentials.
