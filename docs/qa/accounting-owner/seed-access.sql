-- Disposable CI stack only. Copies the public demo account hash inside the ephemeral database.
-- This file contains no password hash or customer record.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM organization WHERE party_id='CITEST_ORG_A') OR
     NOT EXISTS (SELECT 1 FROM party_relationship WHERE party_relationship_id='CITEST_REL_UA') THEN
    RAISE EXCEPTION 'Accounting QA requires the disposable CI isolation fixture';
  END IF;
END $$;
INSERT INTO user_account (user_id,username,user_full_name,current_password,password_salt,password_hash_type,password_base64,password_set_date,disabled,require_password_change,locale,time_zone,party_id)
SELECT id,audit_username,'Synthetic Accounting QA',current_password,password_salt,password_hash_type,password_base64,password_set_date,'N','N',locale,time_zone,'CITEST_U_A_PTY'
FROM user_account CROSS JOIN (VALUES ('OWNQA_VIEW','owner.qa.viewer'),('OWNQA_WRITER','owner.qa.writer'),('OWNQA_NOORG','owner.qa.noorg')) AS users(id,audit_username)
WHERE user_account.username='john.doe' ON CONFLICT(user_id) DO NOTHING;
INSERT INTO user_group_member (user_group_id,user_id,from_date) VALUES
('ZENITH_ALL','OWNQA_VIEW','2024-01-01'),('ZENITH_AUDITOR','OWNQA_VIEW','2024-01-01'),
('ZENITH_ALL','OWNQA_WRITER','2024-01-01'),('ZENITH_ACCOUNTANT','OWNQA_WRITER','2024-01-01'),
('ZENITH_ALL','OWNQA_NOORG','2024-01-01'),('ZENITH_ACCOUNTANT','OWNQA_NOORG','2024-01-01') ON CONFLICT DO NOTHING;
INSERT INTO user_preference (user_id,preference_key,preference_value) VALUES
('OWNQA_VIEW','ACTIVE_ORGANIZATION','CITEST_ORG_A'),('OWNQA_WRITER','ACTIVE_ORGANIZATION','CITEST_ORG_A'),('OWNQA_NOORG','ACTIVE_ORGANIZATION','_NA_') ON CONFLICT DO NOTHING;
