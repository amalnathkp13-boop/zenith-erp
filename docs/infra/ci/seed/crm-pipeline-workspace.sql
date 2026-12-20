-- Disposable CITEST_ORG_A/B only. Exact-ID collisions abort the complete fixture transaction.
BEGIN;
DO $$ BEGIN IF (SELECT count(*) FROM party WHERE party_id IN ('CITEST_ORG_A','CITEST_ORG_B'))<>2 THEN RAISE EXCEPTION 'Synthetic CI organizations required'; END IF; END $$;
INSERT INTO pipeline (pipeline_id,organization_party_id,pipeline_name,is_active,is_default) VALUES
('CITEST_PW_PIPE_A','CITEST_ORG_A','Pipeline Custom A','Y','N'),('CITEST_PW_PIPE_B','CITEST_ORG_B','Pipeline Foreign B','Y','N');
INSERT INTO sales_opportunity_stage (opportunity_stage_id,organization_party_id,pipeline_id,description,sequence_num,default_probability) VALUES
('CITEST_PW_STAGE_A','CITEST_ORG_A','CITEST_PW_PIPE_A','Custom discovery',10,0.6),('CITEST_PW_STAGE_B','CITEST_ORG_B','CITEST_PW_PIPE_B','Foreign discovery',10,0.9);
INSERT INTO party (party_id,party_type_enum_id,owner_party_id,disabled) VALUES
('CITEST_PW_CUSTOM_ACCOUNT','PtyOrganization','CITEST_ORG_A','N'),('CITEST_PW_CUSTOMER','PtyOrganization','CITEST_ORG_A','N'),('CITEST_PW_COMPETITOR','PtyOrganization','CITEST_ORG_A','N'),('CITEST_PW_FOREIGN_CUSTOMER','PtyOrganization','CITEST_ORG_B','N');
INSERT INTO organization (party_id,organization_name) VALUES ('CITEST_PW_CUSTOM_ACCOUNT','Custom Pipeline Account'),('CITEST_PW_CUSTOMER','Pipeline Workspace Account'),('CITEST_PW_COMPETITOR','Pipeline Workspace Competitor'),('CITEST_PW_FOREIGN_CUSTOMER','Pipeline Foreign Secret Customer');
INSERT INTO party_role (party_id,role_type_id) VALUES ('CITEST_PW_CUSTOM_ACCOUNT','Customer'),('CITEST_PW_CUSTOMER','Customer'),('CITEST_PW_COMPETITOR','Competitor'),('CITEST_PW_FOREIGN_CUSTOMER','Customer');
INSERT INTO lead (lead_id,organization_party_id,first_name,company_name,mobile,status_id,lead_source_id,first_touch_source_id,latest_touch_source_id,estimated_amount,assigned_to_user_id,created_date,description) VALUES
('CITEST_PW_QUAL_APPS','CITEST_ORG_A','Pipeline Apps Qualified','Pipeline Apps Handoff','919000007101','LeadQualified','Phone','Phone','Phone',1000,'EX_JOHN_DOE',CURRENT_TIMESTAMP,'Preserve source enquiry history'),
('CITEST_PW_QUAL_QAPPS','CITEST_ORG_A','Pipeline Quasar Qualified','Pipeline Quasar Handoff','919000007102','LeadQualified','Phone','Phone','Phone',1000,'EX_JOHN_DOE',CURRENT_TIMESTAMP,'Preserve source enquiry history'),
('CITEST_PW_NEW','CITEST_ORG_A','Pipeline New Unqualified','Pipeline Must Not Handoff','919000007103','LeadNew','Phone','Phone','Phone',1000,NULL,CURRENT_TIMESTAMP,'Not qualified'),
('CITEST_PW_QUAL_FALLBACK','CITEST_ORG_A','Pipeline Fallback Qualified','Pipeline Fallback Handoff','919000007104','LeadQualified','Phone','Phone','Phone',1000,'EX_JOHN_DOE',CURRENT_TIMESTAMP,'Preserve fallback history'),
('CITEST_PW_FOREIGN','CITEST_ORG_B','Pipeline Foreign Secret','Pipeline Foreign Secret','919000007199','LeadQualified','Phone','Phone','Phone',999999,NULL,CURRENT_TIMESTAMP,'Foreign history');
INSERT INTO lead (lead_id,organization_party_id,first_name,company_name,mobile,status_id,lead_source_id,created_date)
VALUES ('CITEST_PW_QUAL_CUSTOM','CITEST_ORG_A','Pipeline Custom Qualified','Pipeline Custom Handoff','919000007105','LeadQualified','Phone',CURRENT_TIMESTAMP);
UPDATE lead SET estimated_close_date=(now() AT TIME ZONE coalesce((SELECT time_zone FROM user_account WHERE username='john.doe'),'UTC'))::date+7 WHERE lead_id='CITEST_PW_QUAL_FALLBACK';
INSERT INTO sales_opportunity (sales_opportunity_id,organization_party_id,opportunity_name,account_party_id,opportunity_stage_id,estimated_amount,estimated_probability,estimated_close_date,currency_uom_id,assigned_to_user_id,next_step,won_date,lost_date,lost_reason) VALUES
('CITEST_PW_TODAY','CITEST_ORG_A','Pipeline Workspace Today','CITEST_PW_CUSTOMER','SoQualification',100,0.25,(now() AT TIME ZONE coalesce((SELECT time_zone FROM user_account WHERE username='john.doe'),'UTC'))::date,'INR','EX_JOHN_DOE','Pipeline fixture next step',NULL,NULL,NULL),
('CITEST_PW_FUTURE','CITEST_ORG_A','Pipeline Workspace Month End','CITEST_PW_CUSTOMER','SoProposal',200,0.5,(date_trunc('month',(now() AT TIME ZONE coalesce((SELECT time_zone FROM user_account WHERE username='john.doe'),'UTC'))::date)+INTERVAL '1 month - 1 day')::date,'USD','CITEST_U_A','Pipeline future next step',NULL,NULL,NULL),
('CITEST_PW_WON','CITEST_ORG_A','Pipeline Workspace Won','CITEST_PW_CUSTOMER','SoClosedWon',300,1,(now() AT TIME ZONE coalesce((SELECT time_zone FROM user_account WHERE username='john.doe'),'UTC'))::date,'INR','EX_JOHN_DOE','Won fixture',CURRENT_TIMESTAMP,NULL,NULL),
('CITEST_PW_LOST','CITEST_ORG_A','Pipeline Workspace Lost','CITEST_PW_CUSTOMER','SoClosedLost',400,0,(now() AT TIME ZONE coalesce((SELECT time_zone FROM user_account WHERE username='john.doe'),'UTC'))::date,'INR','EX_JOHN_DOE','Lost fixture',NULL,CURRENT_TIMESTAMP,'Fixture lost outcome'),
('CITEST_PW_FOREIGN_OPP','CITEST_ORG_B','Pipeline Foreign Secret Deal',NULL,'SoQualification',999999,1,(now() AT TIME ZONE coalesce((SELECT time_zone FROM user_account WHERE username='john.doe'),'UTC'))::date,'INR',NULL,'Foreign next step',NULL,NULL,NULL);
INSERT INTO sales_opportunity (sales_opportunity_id,organization_party_id,pipeline_id,opportunity_name,opportunity_stage_id,estimated_amount,estimated_probability,currency_uom_id) VALUES
('CITEST_PW_CUSTOM_OPP','CITEST_ORG_A','CITEST_PW_PIPE_A','Custom pipeline existing deal','CITEST_PW_STAGE_A',60,0.6,'INR'),
('CITEST_PW_FOREIGN_CUSTOM_OPP','CITEST_ORG_B','CITEST_PW_PIPE_B','Foreign custom pipeline deal','CITEST_PW_STAGE_B',90,0.9,'INR');
-- Opportunity timestamps store UTC instants; these five fixture literals represent caller-calendar days.
UPDATE sales_opportunity SET estimated_close_date=(estimated_close_date AT TIME ZONE coalesce((SELECT time_zone FROM user_account WHERE username='john.doe'),'UTC')) AT TIME ZONE 'UTC'
WHERE sales_opportunity_id IN ('CITEST_PW_TODAY','CITEST_PW_FUTURE','CITEST_PW_WON','CITEST_PW_LOST','CITEST_PW_FOREIGN_OPP');
-- A deal for an individual customer (Person, no Organization row) still shows and finds the customer by name.
INSERT INTO party (party_id,party_type_enum_id,owner_party_id,disabled) VALUES ('CITEST_PW_PERSON','PtyPerson','CITEST_ORG_A','N');
INSERT INTO person (party_id,first_name,last_name) VALUES ('CITEST_PW_PERSON','Individual','Walkin');
INSERT INTO party_role (party_id,role_type_id) VALUES ('CITEST_PW_PERSON','Customer');
INSERT INTO sales_opportunity (sales_opportunity_id,organization_party_id,opportunity_name,account_party_id,opportunity_stage_id,estimated_amount,estimated_probability,currency_uom_id) VALUES
('CITEST_PW_PERSON_OPP','CITEST_ORG_A','Counter enquiry deal','CITEST_PW_PERSON','SoQualification',70,0.25,'INR');
-- A Pipeline-only custom role proves handoff cannot borrow Leads read permission.
INSERT INTO user_group (user_group_id,description) VALUES ('ZENITH_ORG_CITEST_PW','Disposable Pipeline-only role');
INSERT INTO organization_access_role (user_group_id,organization_party_id,role_name,name_key,selections_json)
VALUES ('ZENITH_ORG_CITEST_PW','CITEST_ORG_A','Pipeline only','citest-pw-pipeline','{"crm":["/Crm/Pipeline","/Crm/EditOpportunity"]}');
INSERT INTO artifact_authz (artifact_authz_id,user_group_id,artifact_group_id,authz_type_enum_id,authz_action_enum_id)
VALUES ('CITEST_PW_AUTH','ZENITH_ORG_CITEST_PW','Z_CRM','AUTHZT_ALLOW','AUTHZA_ALL');
INSERT INTO party (party_id,party_type_enum_id) VALUES ('CITEST_PW_USER_PARTY','PtyPerson');
INSERT INTO person (party_id,first_name,last_name) VALUES ('CITEST_PW_USER_PARTY','Pipeline','Only');
INSERT INTO party_relationship (party_relationship_id,from_party_id,to_party_id,to_role_type_id,relationship_type_enum_id,from_date)
VALUES ('CITEST_PW_USER_REL','CITEST_PW_USER_PARTY','CITEST_ORG_A','OrgInternal','PrtAgent','2020-01-01');
INSERT INTO user_account (user_id,username,user_full_name,current_password,password_salt,password_hash_type,password_base64,password_set_date,disabled,require_password_change,locale,time_zone,party_id)
SELECT 'CITEST_PW_USER','citest.pw.only','Pipeline Only',current_password,password_salt,password_hash_type,password_base64,password_set_date,'N','N',locale,time_zone,'CITEST_PW_USER_PARTY' FROM user_account WHERE username='john.doe';
INSERT INTO user_group_member (user_id,user_group_id,from_date) VALUES ('CITEST_PW_USER','ZENITH_ORG_CITEST_PW','2020-01-01'),('CITEST_PW_USER','ZENITH_ALL','2020-01-01');
INSERT INTO user_preference (user_id,preference_key,preference_value) VALUES ('CITEST_PW_USER','ACTIVE_ORGANIZATION','CITEST_ORG_A');
COMMIT;
