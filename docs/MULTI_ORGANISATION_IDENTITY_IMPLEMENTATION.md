# Multi-Organisation Administrator Identity — Implementation Contract

**Status:** Implementation branch; not a release approval  
**Base:** `feat/organisation-onboarding-phase-1` at `52c1d780233046870a8f34ef39b0c64b4049c1cc`

## Approved behaviour

One human has one administrator identity and one credential set. That identity may hold independent assignments in multiple organisations. The role and authority are evaluated within the selected organisation, not inferred from a global organisation role on `admins.role`.

Platform Super Admin and platform staff remain platform identities and must never acquire platform authority from organisation assignments. An organisation assignment cannot grant access to another organisation.

Every organisation switch, including a switch back, requires the user to enter the exact unique ID of the destination organisation. The UI displays the destination name and ID and offers a copy control. The server independently compares the submitted ID with the destination ID, re-reads the user's active assignment and organisation status, and changes the active organisation only after all checks pass. Cancellation leaves the current organisation unchanged. A successful switch is audited. The confirmation is not an access grant.

A user with one active organisation assignment is taken directly into that organisation. A user with multiple active assignments sees an organisation selector after login. A remembered last-used organisation is only a hint and must be revalidated.

## Required data model

1. Retain `admins` as the unique human login identity.
2. Add an organisation role to `admin_organisation_assignments`; allowed values are `system_admin`, `election_manager`, and `assistant_election_manager`.
3. Backfill existing assignment roles from the current administrator role before making the new column mandatory. Abort the migration if any existing assignment cannot be mapped safely; do not guess.
4. Preserve assignment effective dates, expiry, status, assigned-by history and the composite admin/organisation identity.
5. Keep `election_admins` as a separate election-level assignment. Organisation membership alone does not grant EM/AEM access to every election.
6. Keep platform role assignments separate. Do not map platform staff or Super Admin into organisation roles.

## Authentication and authorisation

- JWT identifies the human account only. It must not be treated as proof of active organisation membership or organisation role.
- Resolve the active organisation from a server-validated session selection and re-read its assignment on every protected server request.
- Derive organisation role from the active `admin_organisation_assignments` row, not `admins.role`.
- Refactor all organisation and election guards to receive or resolve the active organisation role explicitly.
- Election access requires an active organisation assignment and, for EM/AEM, a separate active election assignment with matching role.
- Platform permission checks continue to use platform identity and platform role assignments only.
- Revocation, expiry, suspension, organisation deactivation and session-version changes must invalidate access immediately.
- Never trust an organisation ID, role, or permission supplied only by the browser.

## Switch transaction

The server action must:
1. Require an authenticated human identity.
2. Validate both destination UUID and exact typed destination ID.
3. Query the destination organisation and the caller's assignment in one server-side operation.
4. Require assignment status `active`, effectiveAt <= now, expiresAt null or > now, and organisation status `active`.
5. Persist the active organisation in a signed/secure server session or equivalent server-controlled session state; do not accept a client-written role.
6. Write an append-only audit event with actor, source organisation, destination organisation, timestamp and outcome.
7. Revalidate the session and route data after switching.

A failed or cancelled switch must not alter active organisation state. A switch must not alter credentials, global account status, or assignments in any other organisation.

## Migration and rollout safety

- Add a new migration after the current latest migration; do not edit historical migrations.
- Update Drizzle schema and migration journal together.
- Do not apply the migration to production during this work.
- Test migration against a disposable database with: one existing System Admin assignment, EM/AEM assignments, revoked/expired assignments, and platform-only accounts.
- Existing administrator credentials and account IDs must remain unchanged.
- Do not merge to `main`, trigger Vercel Preview/Production deployment, or change deployment settings.

## Required verification before release

### Identity and assignment
- One human can have active assignments in two organisations with different organisation roles.
- One login works for both organisations; no duplicate account is created.
- Revoking organisation A does not revoke organisation B.
- A matching email alone never links or merges two human accounts.
- A platform staff member cannot become a Super Admin or organisation administrator through an assignment.

### Switching
- Exact destination ID succeeds.
- Wrong, partial, case-altered or whitespace-padded ID fails (unless canonical ID policy explicitly defines normalization).
- Cancel leaves the current organisation unchanged.
- Every switch back requires confirmation.
- A revoked, expired, suspended or deactivated destination is rejected server-side.
- Tampering with client state or direct server-action calls cannot bypass the check.
- Successful switches create audit events; failed attempts do not change active context.

### Authorisation
- Organisation A role grants no authority in organisation B.
- System Admin in A and Election Manager in B receive the correct independent permissions.
- EM/AEM still require separate election assignments.
- Platform billing, staff, entitlements and Super Admin controls remain platform-scoped.
- Revocation takes effect on the next protected request.

### Regression
- Existing sign-in, sign-out, password reset, invitation redemption and session invalidation.
- Organisation onboarding and Stage 3 duplicate review.
- Corrected designated-admin email flow.
- Election creation, assignment, management, results and runoff.
- Billing and entitlement reservation concurrency.
- Migration snapshot consistency, typecheck, lint, unit, integration and production build.

## Completion rule

This contract is not evidence that the feature is implemented or tested. The branch must not be declared complete until schema, server-side role resolution, switch flow, UI, audit events and all required tests are implemented and verified. No deployment is authorised by this document.
