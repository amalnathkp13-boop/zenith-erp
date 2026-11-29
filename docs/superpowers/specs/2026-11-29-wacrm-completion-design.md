# Native WACRM completion

Extend PR 313 with the remaining capabilities from the installed WACRM reference. Zenith remains the identity, organization, contact and sales source of truth. Preserve the shared ERP shell. Live Meta/AI calls require administrator supplied credentials; all local behavior must be testable without those credentials.

Approach: extend native services and screens rather than embedding the separate Supabase application, as requested. Keep independent media/template, workflow/AI and API modules with shared organization authorization. Retain durable send claims and uncertain-send review.

Deliver media replies and authenticated downloads, per-recipient template components, tags and custom contact data, visual branch/wait/tag/webhook workflows with resumable state, scheduled triggers, AI drafts and bounded bot with human handoff and knowledge retrieval, scoped revocable REST keys and read-only-default MCP tools, dashboard metrics and activity, and explicit reuse of Zenith team/account management.

Validation: unit tests of parsers, graph traversal, limits and authorization boundaries; Moqui schema/script compilation; CI render checks on both shells, existing staging regression checks. Do not claim provider delivery without live credentials.
