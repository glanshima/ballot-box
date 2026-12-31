-- Add platform staff identities without changing tenant-role assignments.
ALTER TABLE admins DROP CONSTRAINT IF EXISTS admins_role_check;
--> statement-breakpoint
ALTER TABLE admins ADD CONSTRAINT admins_role_check
  CHECK (role IN ('super_admin','platform_staff','system_admin','election_manager','assistant_election_manager'));
--> statement-breakpoint
CREATE TABLE platform_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  role_key text NOT NULL UNIQUE,
  name text NOT NULL,
  is_system boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  created_by_admin_id uuid REFERENCES admins(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT platform_roles_key_check CHECK (role_key ~ '^[a-z][a-z0-9_]{1,48}$')
);
--> statement-breakpoint
CREATE TABLE platform_role_permissions (
  role_id uuid NOT NULL REFERENCES platform_roles(id) ON DELETE CASCADE,
  permission text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (role_id, permission)
);
--> statement-breakpoint
CREATE INDEX platform_role_permissions_permission_idx ON platform_role_permissions(permission);
--> statement-breakpoint
CREATE TABLE platform_admin_role_assignments (
  admin_id uuid NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
  role_id uuid NOT NULL REFERENCES platform_roles(id) ON DELETE RESTRICT,
  assigned_by_admin_id uuid REFERENCES admins(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (admin_id, role_id)
);
--> statement-breakpoint
CREATE INDEX platform_admin_role_assignments_role_idx ON platform_admin_role_assignments(role_id);
--> statement-breakpoint
INSERT INTO platform_roles (role_key, name, is_system) VALUES
 ('finance','Finance',true),
 ('elections','Elections',true),
 ('customer_support','Customer Support',true),
 ('operations','Operations',true),
 ('compliance','Compliance',true)
ON CONFLICT (role_key) DO NOTHING;
--> statement-breakpoint
INSERT INTO platform_role_permissions (role_id, permission)
SELECT r.id, p.permission
FROM platform_roles r
JOIN (VALUES
 ('finance','platform.billing.view'),
 ('finance','platform.billing.finance_review'),
 ('elections','platform.elections.view'),
 ('customer_support','platform.support.manage'),
 ('operations','platform.organisations.view'),
 ('operations','platform.elections.view'),
 ('compliance','platform.billing.view')
) AS p(role_key, permission) ON p.role_key = r.role_key
ON CONFLICT DO NOTHING;
