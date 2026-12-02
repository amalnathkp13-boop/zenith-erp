BEGIN;
DELETE FROM crm_activity WHERE organization_party_id = 'CITEST_ORG_A'
    AND activity_id IN ('CIRPT_A_OVER', 'CIRPT_A_DONE', 'CIRPT_A_NEXT', 'CIRPT_A_UP');
DELETE FROM crm_activity WHERE organization_party_id = 'CITEST_ORG_B' AND activity_id = 'CIRPT_A_OTHER';
DELETE FROM sales_opportunity WHERE organization_party_id = 'CITEST_ORG_A'
    AND sales_opportunity_id IN ('CIRPT_D_OPEN', 'CIRPT_D_HIDDEN', 'CIRPT_D_WON', 'CIRPT_D_LOST', 'CIRPT_D_NEXT', 'CIRPT_D_USD', 'CIRPT_D_INR');
DELETE FROM sales_opportunity WHERE organization_party_id = 'CITEST_ORG_B' AND sales_opportunity_id = 'CIRPT_D_OTHER';
DELETE FROM lead WHERE organization_party_id = 'CITEST_ORG_A' AND lead_id IN ('CIRPT_L_FIRST', 'CIRPT_L_LAST', 'CIRPT_L_PREV', 'CIRPT_L_NEXT');
DELETE FROM lead WHERE organization_party_id = 'CITEST_ORG_B' AND lead_id = 'CIRPT_L_OTHER';
DELETE FROM crm_stage_setting WHERE organization_party_id = 'CITEST_ORG_A'
    AND opportunity_stage_id = 'SoNegotiation' AND display_name = 'CI report Renamed stage';
DELETE FROM artifact_authz_filter WHERE artifact_authz_id = 'CIRPT_Z_ALL_ENTITIES' AND entity_filter_set_id = 'MANTLE_ACTIVE_ORG';
DELETE FROM artifact_authz WHERE user_group_id = 'ZENITH_ORG_CIRPT' AND artifact_authz_id = 'CIRPT_' || artifact_group_id;
DELETE FROM user_group_member WHERE user_id = 'CIRPT_USER' AND user_group_id IN ('ZENITH_ORG_CIRPT', 'ZENITH_ALL');
DELETE FROM user_group_member WHERE user_id = 'CIRPT_OWNER' AND user_group_id IN ('ZENITH_ADMIN', 'ZENITH_ALL');
DELETE FROM organization_access_role WHERE organization_party_id = 'CITEST_ORG_A' AND user_group_id = 'ZENITH_ORG_CIRPT';
DELETE FROM user_group WHERE user_group_id = 'ZENITH_ORG_CIRPT';
DELETE FROM user_login_history WHERE user_id IN ('CIRPT_USER', 'CIRPT_OWNER');
DELETE FROM user_preference WHERE user_id IN ('CIRPT_USER', 'CIRPT_OWNER');
DELETE FROM user_account WHERE user_id = 'CIRPT_USER' AND username = 'citest.crmreport';
DELETE FROM user_account WHERE user_id = 'CIRPT_OWNER' AND username = 'citest.crmreport.owner';
COMMIT;
