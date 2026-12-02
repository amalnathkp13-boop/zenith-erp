# CRM lead usability

Approved scope: implement the lead usability proposal from this chat, excluding WhatsApp integration. Preserve both Moqui renderers, organization isolation, existing permissions and duplicate checks.

Approach: extend the existing XML forms/services and activity scheduler. A separate SPA or replacement CRM would duplicate working infrastructure and conflict with parallel WhatsApp work.

Quick entry shows contact, business, phone, city, Software/Hardware/Both/Not specified, requirement, source, inline new-source name and optional follow-up. Advanced contact, tax, tracking and assignment fields remain in an expandable group. Save and Save & Add Another are supported. New sources retain administrator permission and are created transactionally with the lead. Existing callers remain compatible; old categories remain unspecified without inference.

Correct source is a separate administrator operation with original-only or original-and-latest scope and an audit note; it never creates a LeadTouch or changes touch dates. Source names display instead of IDs. A dedicated lead follow-up view reuses scheduled activities, date boundaries in the user time zone, permissions and detail actions. Both desktop and mobile preserve form input on errors, keyboard access, and clear feedback.

UX contract: daily field sales; reversible edits; quick capture then next action; short form with disclosure, stable list with visible filters, responsive follow-up cards. Target: capture in under a minute, correct source in one save, find due work in one navigation. Test creation, validation rollback, duplicates, category filtering, source permissions/isolation, attribution timestamps/history, timezone boundaries and 390px/desktop rendering in both shells. No production test records or deployment.
