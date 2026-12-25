-- Run once before restarting with the owner Accounting component; safe to run again.
-- Existing databases do not automatically reload component seed data on promotion.
BEGIN;
INSERT INTO financial_account_type (fin_account_type_id,description,is_refundable)
VALUES ('IdeaOwnerCash','Business cash','N'),('IdeaOwnerBank','Business bank account','N')
ON CONFLICT (fin_account_type_id) DO NOTHING;
COMMIT;
-- Money entry stays disabled by default. Enable only the explicitly selected organization
-- using the documented OWNER_CASHBOOK_ENABLED setting after its cashbook/ledger review.
