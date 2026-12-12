-- Payment and election entitlement foundation.
-- Existing elections are classified as real; no existing election lifecycle state is changed.
ALTER TABLE elections
  ADD COLUMN election_kind text NOT NULL DEFAULT 'real';
ALTER TABLE elections
  ADD CONSTRAINT elections_election_kind_check CHECK (election_kind IN ('real', 'demo'));

CREATE TABLE election_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE RESTRICT,
  product_description text NOT NULL DEFAULT 'One real-election entitlement',
  amount_minor integer NOT NULL CHECK (amount_minor > 0),
  currency text NOT NULL CHECK (length(currency) = 3 AND currency = upper(currency)),
  payment_method text NOT NULL CHECK (payment_method IN ('paystack', 'bank_transfer', 'cash')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'failed', 'cancelled', 'refunded')),
  created_by_admin_id uuid NOT NULL REFERENCES admins(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX election_orders_org_created_idx ON election_orders (organisation_id, created_at);

CREATE TABLE payment_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES election_orders(id) ON DELETE RESTRICT,
  provider text NOT NULL CHECK (provider IN ('paystack', 'bank_transfer', 'cash')),
  provider_reference text NOT NULL,
  amount_minor integer NOT NULL CHECK (amount_minor > 0),
  currency text NOT NULL CHECK (length(currency) = 3 AND currency = upper(currency)),
  status text NOT NULL DEFAULT 'awaiting_payment' CHECK (status IN ('awaiting_payment', 'awaiting_verification', 'confirmed', 'rejected', 'refunded', 'partially_refunded')),
  verification_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  submitted_by_admin_id uuid REFERENCES admins(id) ON DELETE SET NULL,
  verified_by_admin_id uuid REFERENCES admins(id) ON DELETE SET NULL,
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX payment_transactions_provider_reference_uq ON payment_transactions (provider, provider_reference);
CREATE INDEX payment_transactions_order_idx ON payment_transactions (order_id, created_at);

CREATE TABLE election_entitlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE RESTRICT,
  source text NOT NULL CHECK (source IN ('purchase', 'demo', 'promotion', 'manual_grant')),
  order_id uuid REFERENCES election_orders(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'pending_payment' CHECK (status IN ('pending_payment', 'available', 'reserved', 'consumed', 'released', 'refunded')),
  issued_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  issued_by_admin_id uuid REFERENCES admins(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT election_entitlements_source_order_check CHECK (
    (source = 'purchase' AND order_id IS NOT NULL) OR (source <> 'purchase' AND order_id IS NULL)
  )
);
CREATE UNIQUE INDEX election_entitlements_order_uq ON election_entitlements (order_id);
CREATE UNIQUE INDEX election_entitlements_one_demo_per_org_uq ON election_entitlements (organisation_id) WHERE source = 'demo';
CREATE INDEX election_entitlements_org_status_idx ON election_entitlements (organisation_id, status);

CREATE TABLE election_entitlement_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entitlement_id uuid NOT NULL REFERENCES election_entitlements(id) ON DELETE RESTRICT,
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE RESTRICT,
  election_id uuid REFERENCES elections(id) ON DELETE SET NULL,
  election_id_snapshot uuid NOT NULL,
  election_title_snapshot text NOT NULL,
  status text NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved', 'consumed', 'released')),
  reserved_at timestamptz NOT NULL DEFAULT now(),
  consumed_at timestamptz,
  released_at timestamptz,
  release_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX election_entitlement_assignments_election_uq ON election_entitlement_assignments (election_id);
CREATE UNIQUE INDEX election_entitlement_assignments_active_entitlement_uq ON election_entitlement_assignments (entitlement_id) WHERE status IN ('reserved', 'consumed');
CREATE INDEX election_entitlement_assignments_org_status_idx ON election_entitlement_assignments (organisation_id, status);

-- Only real elections hold the organisation's active election-cycle slot.
DO $$
BEGIN
  IF EXISTS (
    SELECT organisation_id FROM elections
    WHERE organisation_id IS NOT NULL AND election_kind = 'real'
      AND status IN ('draft', 'open', 'closed')
    GROUP BY organisation_id HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Migration 0028 blocked: at least one organisation already has multiple active real elections. Resolve the duplicate active cycles before retrying.';
  END IF;
END $$;

CREATE UNIQUE INDEX election_one_active_real_cycle_per_org_uq
  ON elections (organisation_id)
  WHERE election_kind = 'real' AND status IN ('draft', 'open', 'closed') AND organisation_id IS NOT NULL;

-- Assignment/election ownership must agree. Enforced by application transactions until
-- composite tenant keys are introduced in the existing schema.

-- Provision exactly one free demo entitlement for existing organisations and every
-- organisation created in the future. The partial unique index makes retries safe.
INSERT INTO election_entitlements (organisation_id, source, status)
SELECT id, 'demo', 'available'
FROM organisations
WHERE status = 'active'
ON CONFLICT (organisation_id) WHERE source = 'demo' DO NOTHING;

CREATE OR REPLACE FUNCTION provision_organisation_demo_entitlement()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = 'active' THEN
    INSERT INTO election_entitlements (organisation_id, source, status)
    VALUES (NEW.id, 'demo', 'available')
    ON CONFLICT (organisation_id) WHERE source = 'demo' DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER organisations_provision_demo_entitlement
AFTER INSERT OR UPDATE OF status ON organisations
FOR EACH ROW EXECUTE FUNCTION provision_organisation_demo_entitlement();

-- Keep assignment tenant ownership and demo/real classification consistent even
-- when a future code path bypasses the normal server action.
CREATE OR REPLACE FUNCTION validate_election_entitlement_assignment()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  entitlement_org uuid;
  entitlement_source text;
  election_org uuid;
  v_election_kind text;
BEGIN
  SELECT organisation_id, source INTO entitlement_org, entitlement_source
  FROM election_entitlements WHERE id = NEW.entitlement_id;
  IF NEW.election_id IS NULL AND NEW.status = 'released' AND NEW.election_id_snapshot IS NOT NULL THEN
    RETURN NEW;
  END IF;

  SELECT organisation_id, election_kind INTO election_org, v_election_kind
  FROM elections WHERE id = NEW.election_id;

  IF entitlement_org IS NULL OR election_org IS NULL
     OR entitlement_org <> NEW.organisation_id
     OR election_org <> NEW.organisation_id THEN
    RAISE EXCEPTION 'Entitlement, assignment and election must belong to the same organisation';
  END IF;

  IF (entitlement_source = 'demo' AND v_election_kind <> 'demo')
     OR (entitlement_source <> 'demo' AND v_election_kind <> 'real') THEN
    RAISE EXCEPTION 'Demo and real election entitlements cannot be interchanged';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER election_entitlement_assignment_tenant_check
BEFORE INSERT OR UPDATE OF entitlement_id, organisation_id, election_id, status
ON election_entitlement_assignments
FOR EACH ROW EXECUTE FUNCTION validate_election_entitlement_assignment();
