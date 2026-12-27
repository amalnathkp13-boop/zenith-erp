-- Synthetic rows for a disposable LOCAL stack seeded like CI (needs CITEST_ORG_A from isolation.xml).
-- Never run on a production database.
BEGIN;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM party WHERE party_id = 'CITEST_ORG_A') THEN
    RAISE EXCEPTION 'This fixture requires the synthetic CI organization';
  END IF;
END $$;
INSERT INTO department (department_id,organization_party_id,department_name,is_active) VALUES
 ('AUDIT_HR_D1','CITEST_ORG_A','R&D "Q" ''x'' <i> \','Y'),
 ('AUDIT_HR_D2','CITEST_ORG_A','{{ Night }} shift','Y'),
 ('AUDIT_HR_D3','CITEST_ORG_A','A department name that is long','Y') ON CONFLICT DO NOTHING;
INSERT INTO zenith_employee (employee_id,organization_party_id,department_id,status_id,joining_date) VALUES
 ('AUDIT_HR_E1','CITEST_ORG_A','AUDIT_HR_D1','EmpActive',CURRENT_DATE),
 ('AUDIT_HR_E2','CITEST_ORG_A','AUDIT_HR_D1','EmpActive',CURRENT_DATE),
 ('AUDIT_HR_E3','CITEST_ORG_A','AUDIT_HR_D1','EmpActive',CURRENT_DATE),
 ('AUDIT_HR_E4','CITEST_ORG_A','AUDIT_HR_D2','EmpActive',CURRENT_DATE),
 ('AUDIT_HR_E5','CITEST_ORG_A','AUDIT_HR_D2','EmpActive',CURRENT_DATE),
 ('AUDIT_HR_E6','CITEST_ORG_A','AUDIT_HR_D3','EmpActive',CURRENT_DATE) ON CONFLICT DO NOTHING;
INSERT INTO okr_objective (objective_id,employee_id,title,progress_percent) VALUES
 ('AUDIT_HR_O1','AUDIT_HR_E1','{{ Night }} shift "goal" <i> \',40),
 ('AUDIT_HR_O2','AUDIT_HR_E2',NULL,10) ON CONFLICT DO NOTHING;
COMMIT;
