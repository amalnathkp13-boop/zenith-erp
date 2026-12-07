-- Disposable staging database only. JDBC stores these timestamps in UTC.
BEGIN;
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM user_preference WHERE user_id = 'EX_JOHN_DOE'
        AND preference_key = 'ACTIVE_ORGANIZATION' AND preference_value = 'CITEST_ORG_A')
        OR (SELECT count(*) FROM party WHERE party_id IN ('CITEST_ORG_A', 'CITEST_ORG_B')) <> 2 THEN
        RAISE EXCEPTION 'CRM dashboard fixture requires the staging isolation seed';
    END IF;
END $$;

INSERT INTO lead (lead_id, organization_party_id, first_name, lead_source_id, status_id, created_date, converted_date) VALUES
('CIRPT_L_FIRST', 'CITEST_ORG_A', 'CI report First lead', 'Website', 'LeadConverted', '2025-03-19 18:30:00', '2025-03-20 11:00:00'),
('CIRPT_L_LAST', 'CITEST_ORG_A', 'CI report Last lead', 'Website', 'LeadNew', '2025-03-21 18:29:59', NULL),
('CIRPT_L_PREV', 'CITEST_ORG_A', 'CI report Prior lead', 'Website', 'LeadNew', '2025-03-19 18:29:59', NULL),
('CIRPT_L_NEXT', 'CITEST_ORG_A', 'CI report Next lead', 'Website', 'LeadNew', '2025-03-21 18:30:00', NULL),
('CIRPT_L_OTHER', 'CITEST_ORG_B', 'CI report Other tenant lead', 'Website', 'LeadConverted', '2025-03-20 11:00:00', '2025-03-20 12:00:00');

-- A same-range assigned record proves ownership filtering excludes real rows.
UPDATE lead SET assigned_to_user_id = 'EX_JOHN_DOE'
WHERE lead_id = 'CIRPT_L_LAST' AND organization_party_id = 'CITEST_ORG_A';

INSERT INTO sales_opportunity (sales_opportunity_id, organization_party_id, opportunity_name,
    opportunity_stage_id, estimated_close_date, estimated_amount, currency_uom_id, estimated_probability,
    won_date, lost_date, last_updated_stamp, account_party_id, lead_source_id) VALUES
('CIRPT_D_OPEN', 'CITEST_ORG_A', 'CI report Open deal', 'SoProspecting', '2025-03-20 06:00:00', 100.25, 'USD', 0.10, NULL, NULL, '2025-03-20 08:00:00', 'CITEST_A_CUST', 'Website'),
('CIRPT_D_HIDDEN', 'CITEST_ORG_A', 'CI report Hidden stage deal', 'SoNegotiation', '2025-03-21 06:00:00', 250.50, 'USD', 0.80, NULL, NULL, '2025-03-21 08:00:00', 'CITEST_A_CUST', 'Website'),
('CIRPT_D_WON', 'CITEST_ORG_A', 'CI report Won deal', 'SoClosedWon', '2025-03-10 06:00:00', 900.75, 'USD', 1.00, '2025-03-21 18:29:59', NULL, '2025-03-21 09:00:00', 'CITEST_A_CUST', 'Website'),
('CIRPT_D_LOST', 'CITEST_ORG_A', 'CI report Lost deal', 'SoClosedLost', '2025-03-20 06:00:00', 8000, 'USD', 0.00, NULL, '2025-03-20 11:00:00', '2025-03-20 11:00:00', 'CITEST_A_CUST', 'Website'),
('CIRPT_D_NEXT', 'CITEST_ORG_A', 'CI report Next deal', 'SoProspecting', '2025-03-22 06:00:00', 7000, 'USD', 0.10, NULL, NULL, '2025-03-22 08:00:00', 'CITEST_A_CUST', 'Website'),
('CIRPT_D_OTHER', 'CITEST_ORG_B', 'CI report Other tenant deal', 'SoProspecting', '2025-03-20 06:00:00', 6000, 'USD', 0.90, NULL, NULL, '2025-03-20 08:00:00', 'CITEST_B_CUST', 'Website'),
('CIRPT_D_USD', 'CITEST_ORG_A', 'CI report USD deal', 'SoProspecting', '2025-04-12 06:00:00', 120.25, 'USD', 0.10, NULL, NULL, '2025-04-12 08:00:00', 'CITEST_A_CUST', 'Website'),
('CIRPT_D_INR', 'CITEST_ORG_A', 'CI report INR deal', 'SoProspecting', '2025-04-12 06:00:00', 300.50, 'INR', 0.10, NULL, NULL, '2025-04-12 08:00:00', 'CITEST_A_CUST', 'Website');

INSERT INTO crm_stage_setting (organization_party_id, opportunity_stage_id, display_name, sequence_num, is_active) VALUES
('CITEST_ORG_A', 'SoNegotiation', 'CI report Renamed stage', 0, 'N');

INSERT INTO crm_activity (activity_id, organization_party_id, activity_type, subject, activity_date,
    due_date, status_id, priority, lead_id) VALUES
('CIRPT_A_OVER', 'CITEST_ORG_A', 'Task', 'CI report Overdue task', '2025-03-15 07:00:00', '2025-03-20 06:00:00', 'Scheduled', 'High', 'CIRPT_L_FIRST'),
('CIRPT_A_DONE', 'CITEST_ORG_A', 'Task', 'CI report Completed task', '2025-03-15 07:00:00', '2025-03-21 06:00:00', 'Completed', 'Normal', 'CIRPT_L_FIRST'),
('CIRPT_A_NEXT', 'CITEST_ORG_A', 'Task', 'CI report Next task', '2025-03-15 07:00:00', '2025-03-22 06:00:00', 'Scheduled', 'Normal', 'CIRPT_L_FIRST'),
('CIRPT_A_OTHER', 'CITEST_ORG_B', 'Task', 'CI report Other tenant task', '2025-03-15 07:00:00', '2025-03-20 06:00:00', 'Scheduled', 'Normal', 'CIRPT_L_OTHER'),
('CIRPT_A_UP', 'CITEST_ORG_A', 'Task', 'CI report Upcoming task', '2025-03-15 07:00:00', '2035-03-20 06:00:00', 'Scheduled', 'High', 'CIRPT_L_FIRST');
-- Exercise the real custom-role route policy with a dashboard-and-leads-only user.
INSERT INTO user_account (user_id, username, user_full_name, party_id, time_zone, locale, currency_uom_id, disabled, require_password_change,
    current_password, password_hash_type, password_salt, password_base64)
SELECT qa.user_id, qa.username, qa.full_name, 'CITEST_U_A_PTY', 'Asia/Kolkata', 'en_US', 'USD', 'N', 'N',
    current_password, password_hash_type, password_salt, password_base64
FROM user_account
CROSS JOIN (VALUES ('CIRPT_USER', 'citest.crmreport', 'CRM report scoped user'),
    ('CIRPT_OWNER', 'citest.crmreport.owner', 'CRM report owner')) qa(user_id, username, full_name)
WHERE user_account.user_id = 'EX_JOHN_DOE';
INSERT INTO user_preference (user_id, preference_key, preference_value)
VALUES ('CIRPT_USER', 'ACTIVE_ORGANIZATION', 'CITEST_ORG_A'),
    ('CIRPT_OWNER', 'ACTIVE_ORGANIZATION', 'CITEST_ORG_A');
INSERT INTO user_group (user_group_id, description) VALUES ('ZENITH_ORG_CIRPT', 'CRM report scoped role');
INSERT INTO organization_access_role (user_group_id, organization_party_id, role_name, name_key, selections_json)
VALUES ('ZENITH_ORG_CIRPT', 'CITEST_ORG_A', 'CRM report scoped role', 'crm report scoped role',
    '{"crm":["/Crm/Dashboard","/Crm/Leads"]}');
INSERT INTO user_group_member (user_id, user_group_id, from_date) VALUES
('CIRPT_USER', 'ZENITH_ORG_CIRPT', '2020-01-01 00:00:00'),
('CIRPT_USER', 'ZENITH_ALL', '2020-01-01 00:00:00'),
('CIRPT_OWNER', 'ZENITH_ADMIN', '2020-01-01 00:00:00'),
('CIRPT_OWNER', 'ZENITH_ALL', '2020-01-01 00:00:00');
INSERT INTO artifact_authz (artifact_authz_id, user_group_id, artifact_group_id, authz_type_enum_id, authz_action_enum_id, authz_service_name)
SELECT 'CIRPT_' || artifact_group_id, 'ZENITH_ORG_CIRPT', artifact_group_id, 'AUTHZT_DENY', 'AUTHZA_ALL',
    'zenith.base.RoleAccessServices.check#RoleArtifactAccess'
FROM artifact_group WHERE starts_with(artifact_group_id, 'Z_') AND artifact_group_id <> 'Z_BASE_APP';
INSERT INTO artifact_authz_filter (artifact_authz_id, entity_filter_set_id)
VALUES ('CIRPT_Z_ALL_ENTITIES', 'MANTLE_ACTIVE_ORG');
COMMIT;
