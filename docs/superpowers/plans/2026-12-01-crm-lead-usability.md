# CRM Lead Usability Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to implement task-by-task.

**Goal:** Fast mobile lead entry and reliable source/category/follow-up management.
**Architecture:** Extend existing Moqui XML entities, services and screens; reuse scheduled CRM activities and existing design tokens.
**Tech Stack:** Moqui 4, XML/Groovy, Bootstrap and Quasar, PostgreSQL.
**Spec:** docs/superpowers/specs/2026-12-01-crm-lead-usability-design.md

## Global Constraints
- Exclude WhatsApp integration.
- Preserve both renderers, tenant scope, permissions and duplicate validation.
- Test only disposable local data, never production.

## Review Focus
- Missing or malicious category/source input; transactional rollback of inline source creation.
- Foreign/inactive sources and non-admin corrections must fail without mutation.
- Correcting latest attribution must preserve dates and not create customer touches.
- Follow-ups must exclude terminal activities and foreign leads; date filters use user timezone.
- Form disclosure, repeated entry and validation must work on mobile in both shells.

## Task 1: Data and service behavior
Files: CrmEntities.xml, CrmServices.xml, docs/qa/crm-lifecycle/check-lead-usability.groovy.
- [x] Add runtime tests for category round trip/invalid input, inline source reuse/rollback/isolation, unassessed rating, correction scope/history/date preservation.
- [x] Run tests red; extend lead entity/view, create/update and source services; add correct#LeadSource.
- [x] Run runtime tests green and existing CRM regressions.

## Task 2: Quick entry and corrections
Files: Leads.xml, EditLead.xml, crm-experience.css, ZenithApp.xml.
- [x] Add browser scenarios for short entry, advanced disclosure, source creation, error preservation, Save & Add Another, category filtering and correction.
- [x] Implement quick form, safe defaults, clean success redirect, structured category, readable source/owner names and correction dialog.
- [x] Verify both shells at 390px and desktop; preserve advanced entry.

## Task 3: Follow-ups and final review
Files: FollowUps.xml, Crm.xml, shared authorization mapping if needed, runtime/browser checks.
- [x] Add tests for due today/overdue/upcoming, ownership, tenant isolation and pagination.
- [x] Implement responsive scheduled-lead activity view using existing activity detail actions.
- [x] Run guards, XML schema validation, runtime/browser scenarios; review entire diff; open issue-linked PR against master and check CI.
