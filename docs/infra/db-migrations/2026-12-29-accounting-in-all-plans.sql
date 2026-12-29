-- Every subscription plan includes Accounting. Seed data covers new installations only, so apply this
-- once to an existing database, before restarting the app (plan modules are cached).
-- Adds a missing grant to each plan, including plans made by the platform administrator. Plans that hold
-- ALL already have it. Prices, limits, tenants, subscriptions and invoices are not touched. Safe to re-run.
BEGIN;

INSERT INTO saas_plan_module (plan_id, module_id, last_updated_stamp)
SELECT p.plan_id, 'accounting', CURRENT_TIMESTAMP
FROM saas_plan p
WHERE NOT EXISTS (SELECT 1 FROM saas_plan_module m
    WHERE m.plan_id = p.plan_id AND lower(m.module_id) IN ('accounting', 'all'))
ON CONFLICT (plan_id, module_id) DO NOTHING;

COMMIT;
