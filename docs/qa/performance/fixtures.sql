-- Only for the fresh disposable ideaerp-performance-qa database after CI seeds.
BEGIN;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM party WHERE party_id = 'CITEST_ORG_A') OR
       NOT EXISTS (SELECT 1 FROM party WHERE party_id = 'CITEST_ORG_B') THEN
        RAISE EXCEPTION 'Fresh CI tenant fixtures required';
    END IF;
    IF EXISTS (SELECT 1 FROM party WHERE party_id LIKE 'PERF_QA_%') THEN
        RAISE EXCEPTION 'Performance fixture prefix already exists; use a fresh stack';
    END IF;
END $$;
INSERT INTO party (party_id, party_type_enum_id, owner_party_id)
SELECT 'PERF_QA_' || n, 'PtyPerson', CASE WHEN n < 100 THEN 'CITEST_ORG_A' ELSE 'CITEST_ORG_B' END
FROM generate_series(0,104) AS n;
INSERT INTO person (party_id, first_name, last_name)
SELECT 'PERF_QA_' || n, 'Synthetic', 'Performance ' || n FROM generate_series(0,104) AS n;
INSERT INTO party_role (party_id, role_type_id)
SELECT 'PERF_QA_' || n, 'Customer' FROM generate_series(0,104) AS n;
COMMIT;
