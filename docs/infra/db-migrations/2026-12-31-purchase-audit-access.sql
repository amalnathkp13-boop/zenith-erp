-- Purchase audit: let shop owners approve their own supplier bills, and let a sent RFQ be cancelled.
-- Seed data covers new installations only, so apply this once to an existing database, then restart the app
-- (permissions and status changes are cached). Bills, payments, stock and RFQs are not touched. Safe to re-run.
BEGIN;

INSERT INTO user_group_permission (user_group_id, user_permission_id, from_date, last_updated_stamp)
SELECT 'ZENITH_ADMIN', 'INVOICE_APPROVE', TIMESTAMP '2020-01-01 00:00:00', CURRENT_TIMESTAMP
WHERE EXISTS (SELECT 1 FROM user_group WHERE user_group_id = 'ZENITH_ADMIN')
ON CONFLICT (user_group_id, user_permission_id, from_date) DO NOTHING;

INSERT INTO status_flow_transition (status_flow_id, status_id, to_status_id, transition_name, last_updated_stamp)
SELECT 'Default', 'RfqSent', 'RfqCancelled', 'Cancel', CURRENT_TIMESTAMP
WHERE EXISTS (SELECT 1 FROM status_item WHERE status_id = 'RfqSent')
ON CONFLICT (status_flow_id, status_id, to_status_id) DO NOTHING;

COMMIT;
