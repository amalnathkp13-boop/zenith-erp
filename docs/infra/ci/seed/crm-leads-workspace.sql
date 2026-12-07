-- Disposable CITEST_ORG_A/B database ONLY. Deliberate exact-ID collisions fail atomically.
-- Load after isolation.xml and before starting the HTTP JVM (entity/security caches).
BEGIN;
DO $$ BEGIN
  IF (SELECT count(*) FROM party WHERE party_id IN ('CITEST_ORG_A','CITEST_ORG_B')) <> 2 THEN
    RAISE EXCEPTION 'CRM workspace fixture requires both disposable CI organizations';
  END IF;
END $$;
INSERT INTO lead_source (lead_source_id,organization_party_id,description,is_active) VALUES
('CITEST_LW_SOURCE_A','CITEST_ORG_A','Workspace direct shop visit','Y'),
('CITEST_LW_SOURCE_B','CITEST_ORG_B','Workspace foreign source','Y');
INSERT INTO lead (lead_id,organization_party_id,first_name,last_name,company_name,mobile,phone,
  lead_source_id,first_touch_source_id,latest_touch_source_id,status_id,interest_category,
  assigned_to_user_id,estimated_amount,created_date,description) VALUES
('CITEST_LW_NEW','CITEST_ORG_A','Workspace Alpha','Contact','Workspace Bakery','919000006101','044006101',
 'CITEST_LW_SOURCE_A','CITEST_LW_SOURCE_A','CITEST_LW_SOURCE_A','LeadNew','Software','EX_JOHN_DOE',100,CURRENT_TIMESTAMP,'Needs a bakery billing system'),
('CITEST_LW_CONTACTED','CITEST_ORG_A','Workspace Beta','Contact','Workspace Hardware','919000006102','044006102',
 'CITEST_LW_SOURCE_A','CITEST_LW_SOURCE_A','CITEST_LW_SOURCE_A','LeadContacted','Hardware',NULL,200,TIMESTAMP '2025-07-14 12:00:00','Hardware inquiry'),
('CITEST_LW_QUALIFIED','CITEST_ORG_A','Workspace Gamma','Contact','Workspace Qualified Shop','919000006103','044006103',
 'CITEST_LW_SOURCE_A','CITEST_LW_SOURCE_A','CITEST_LW_SOURCE_A','LeadQualified','Both','CITEST_U_A',300,CURRENT_TIMESTAMP,'Conversion acceptance fixture'),
('CITEST_LW_LOST','CITEST_ORG_A','Workspace Delta','Contact','Workspace Lost Shop','919000006104','044006104',
 'CITEST_LW_SOURCE_A','CITEST_LW_SOURCE_A','CITEST_LW_SOURCE_A','LeadLost','Software',NULL,400,CURRENT_TIMESTAMP,'Closed lost'),
('CITEST_LW_CONVERTED','CITEST_ORG_A','Workspace Epsilon','Contact','Workspace Converted Shop','919000006105','044006105',
 'CITEST_LW_SOURCE_A','CITEST_LW_SOURCE_A','CITEST_LW_SOURCE_A','LeadConverted','Software',NULL,500,CURRENT_TIMESTAMP,'Closed converted'),
('CITEST_LW_FOREIGN','CITEST_ORG_B','Workspace Foreign Secret','Contact','Foreign hidden company','919000006199','044006199',
 'CITEST_LW_SOURCE_B','CITEST_LW_SOURCE_B','CITEST_LW_SOURCE_B','LeadQualified','Software',NULL,999999,CURRENT_TIMESTAMP,'Must never be visible in tenant A');
UPDATE lead SET city='Workspace Chennai' WHERE lead_id IN ('CITEST_LW_NEW','CITEST_LW_CONTACTED');
UPDATE lead SET city='Workspace Madurai' WHERE lead_id IN ('CITEST_LW_QUALIFIED','CITEST_LW_LOST','CITEST_LW_CONVERTED');
INSERT INTO crm_activity (activity_id,organization_party_id,lead_id,activity_type,subject,status_id,due_date,activity_date,assigned_to_user_id) VALUES
('CITEST_LW_DUE','CITEST_ORG_A','CITEST_LW_NEW','Call','Workspace overdue call','Scheduled',CURRENT_TIMESTAMP-INTERVAL '2 days',CURRENT_TIMESTAMP,'EX_JOHN_DOE'),
('CITEST_LW_FUTURE','CITEST_ORG_A','CITEST_LW_QUALIFIED','Meeting','Workspace future meeting','Scheduled',CURRENT_TIMESTAMP+INTERVAL '7 days',CURRENT_TIMESTAMP,'CITEST_U_A'),
('CITEST_LW_HISTORY','CITEST_ORG_A','CITEST_LW_NEW','Note','Workspace earlier note','Completed',NULL,CURRENT_TIMESTAMP-INTERVAL '3 days','EX_JOHN_DOE'),
('CITEST_LW_FOREIGN_ACT','CITEST_ORG_B','CITEST_LW_FOREIGN','Call','Foreign hidden activity','Scheduled',CURRENT_TIMESTAMP-INTERVAL '1 day',CURRENT_TIMESTAMP,NULL);
-- A genuine view-only role, no ADMIN/tenant-admin membership. ZENITH_ALL supplies the shell.
INSERT INTO user_group (user_group_id,description) VALUES ('ZENITH_LW_READ','Disposable CRM workspace read-only');
INSERT INTO artifact_authz (artifact_authz_id,user_group_id,artifact_group_id,authz_type_enum_id,authz_action_enum_id)
VALUES ('CITEST_LW_READ_AUTH','ZENITH_LW_READ','Z_CRM','AUTHZT_ALLOW','AUTHZA_VIEW');
INSERT INTO party (party_id,party_type_enum_id) VALUES ('CITEST_LW_READ_PARTY','PtyPerson');
INSERT INTO person (party_id,first_name,last_name) VALUES ('CITEST_LW_READ_PARTY','Workspace','Read only');
INSERT INTO party_relationship (party_relationship_id,from_party_id,to_party_id,to_role_type_id,relationship_type_enum_id,from_date)
VALUES ('CITEST_LW_READ_REL','CITEST_LW_READ_PARTY','CITEST_ORG_A','OrgInternal','PrtAgent','2020-01-01');
INSERT INTO user_account (user_id,username,user_full_name,current_password,password_salt,password_hash_type,password_base64,
 password_set_date,disabled,require_password_change,locale,time_zone,party_id)
SELECT 'CITEST_LW_READ','citest.lw.read','Workspace Read only',current_password,password_salt,password_hash_type,password_base64,
 password_set_date,'N','N',locale,time_zone,'CITEST_LW_READ_PARTY' FROM user_account WHERE username='john.doe';
INSERT INTO user_group_member (user_id,user_group_id,from_date) VALUES
('CITEST_LW_READ','ZENITH_LW_READ','2020-01-01'),('CITEST_LW_READ','ZENITH_ALL','2020-01-01');
INSERT INTO user_preference (user_id,preference_key,preference_value) VALUES ('CITEST_LW_READ','ACTIVE_ORGANIZATION','CITEST_ORG_A');
COMMIT;
