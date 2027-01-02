-- Allow an organisation to run multiple independent real elections concurrently.
-- Each election remains protected by its own atomic, one-entitlement assignment.
DROP INDEX IF EXISTS election_one_active_real_cycle_per_org_uq;
