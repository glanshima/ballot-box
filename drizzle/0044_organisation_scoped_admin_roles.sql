-- Store each administrator's operational role on the organisation assignment.
-- Refuse to guess if legacy assignment rows cannot be mapped to a supported organisation role.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM admin_organisation_assignments assignment
    JOIN admins account ON account.id = assignment.admin_id
    WHERE account.role NOT IN ('system_admin', 'election_manager', 'assistant_election_manager')
  ) THEN
    RAISE EXCEPTION 'Cannot migrate organisation assignments: one or more assigned accounts have no organisation role mapping';
  END IF;
END $$;

ALTER TABLE admin_organisation_assignments ADD COLUMN role text;

UPDATE admin_organisation_assignments assignment
SET role = account.role
FROM admins account
WHERE account.id = assignment.admin_id
  AND account.role IN ('system_admin', 'election_manager', 'assistant_election_manager');

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM admin_organisation_assignments WHERE role IS NULL) THEN
    RAISE EXCEPTION 'Cannot migrate organisation assignments: role backfill is incomplete';
  END IF;
END $$;

ALTER TABLE admin_organisation_assignments ALTER COLUMN role SET NOT NULL;
ALTER TABLE admin_organisation_assignments
  ADD CONSTRAINT admin_org_assignment_role_check
  CHECK (role IN ('system_admin', 'election_manager', 'assistant_election_manager'));
