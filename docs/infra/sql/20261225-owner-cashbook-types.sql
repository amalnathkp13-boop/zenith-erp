-- Run once before restarting with the owner Accounting component; safe to run again.
-- Existing databases do not automatically reload component seed data on promotion.
BEGIN;
INSERT INTO financial_account_type (fin_account_type_id,description,is_refundable)
VALUES ('IdeaOwnerCash','Business cash','N'),('IdeaOwnerBank','Business bank account','N')
ON CONFLICT (fin_account_type_id) DO NOTHING;
COMMIT;
-- Money entry no longer waits for this: the app adds a missing type with a shop's first account.
-- Who can record money is described in docs/qa/accounting-owner/README.md.
