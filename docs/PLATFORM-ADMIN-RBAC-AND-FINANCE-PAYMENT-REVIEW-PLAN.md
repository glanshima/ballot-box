# Platform Administration, RBAC, and Manual Payment Review

## Status
Approved for implementation in DEVELOPMENT only.

- Repository: `glanshima/ballot-box`
- Working branch: `fix/manual-payment-review-integrity`
- Base branch: `development`
- Automatic Vercel Git deployments are disabled and must remain disabled throughout this work.
- Do not deploy, merge to main, or modify production.
- The DEVELOPMENT migration chain 0031–0039 has since been applied/reconciled under explicit user authorization on the isolated DEVELOPMENT Neon branch. No production migration was performed.
- Do not apply further migrations to any database until implementation and review are complete and the user explicitly authorizes the specific DEVELOPMENT migration.

## Approved product decisions

### Platform administrator identities and labels

- The sole platform Super Admin is displayed as **Administrator**.
- Platform staff display as **Admin - Finance**, **Admin - Elections**, **Admin - Customer Support**, etc.
- Display labels are presentation only. Authorization must always use stored role/permission grants.
- Platform staff accounts are separate from organisation System Admin, Election Manager, and Assistant Election Manager accounts.
- The Administrator alone has final platform authority, including creating/deactivating platform staff and assigning platform roles and permissions.
- Platform staff must never acquire tenant/organisation privileges merely because their display name contains "Admin".
- Existing tenant roles and organisation/election assignments must remain compatible.

### Manual payment review

Organisation-facing payment states remain simple:
- `awaiting_verification` → display **Awaiting Verification**
- `confirmed` → display **Verified**
- `rejected` → display **Rejected**

The organisation must not see or be asked to act on internal Finance or Administrator review stages.

Internal workflow:
1. An authorised **Admin - Finance** reviews receipt evidence, transaction reference, amount, currency, order price, and OCR evidence. Finance records a recommendation and note.
2. The **Administrator** reviews the Finance recommendation and evidence, then records the final approval or rejection.
3. Only the Administrator's final approval may change payment status to `confirmed`, change the order to `paid`, and issue the purchased entitlement.
4. Finance recommendation alone must never confirm payment or issue an entitlement.
5. Finance rejection is a recommendation, not the final payment rejection. The Administrator records the final rejection.
6. Until final decision, payment remains `awaiting_verification` for the organisation.
7. Existing provider/online payment flows must not be unintentionally changed.

### Audit and legacy payment safety

- Preserve all existing approval and review-event records. Do not delete, rewrite, or silently reinterpret historical approvals.
- Introduce explicit, stage-specific Finance recommendation and Administrator final-decision records/events. Existing unique constraint `(payment_id, reviewer_admin_id)` must not block the new final decision by the same Administrator who previously made a legacy approval.
- Legacy approval rows do not satisfy the new Finance stage and do not constitute a final decision under the new workflow.
- The currently investigated ₦20,000 order (order `47276081-94af-48e0-992e-aa57fd91ed82`, payment `377b1ebb-c8e5-471d-a5ef-449e61ab6c53`) remains pending until a new Finance recommendation is recorded and the Administrator makes a fresh final decision. Keep its existing approval row as immutable history.
- Avoid a risky automatic data backfill that treats old approvals as Finance recommendations or final decisions.
- Preserve amount mismatch protections, self-review restrictions where applicable, locking/concurrency protection, and idempotent entitlement issuance.

## RBAC design requirements

- Inspect and extend the existing `admins` identity and authentication model without collapsing tenant roles into platform roles.
- Prefer explicit platform role/permission assignment tables or an equivalent normalized model over hard-coded display-name checks.
- Support multiple staff accounts per role and multiple roles per account if the existing identity model can safely support it.
- Provide role templates such as Finance, Elections, Customer Support, Operations, and Compliance; allow the Administrator to assign granular permissions.
- The Administrator's authority must be protected as a non-delegable platform capability. No staff role may grant, remove, or modify Administrator authority.
- Do not allow platform staff to create or promote another Administrator.
- Include account status, session invalidation on role/permission changes, audit events, and least-privilege defaults.
- Organisation System Admins remain organisation-scoped and must not access platform administration or platform billing review actions.
- Check every server action and page/API guard. Hiding navigation is not authorization.
- If one admin identity may hold both platform and tenant roles, explicitly prevent unintended privilege crossover; otherwise use a separate account boundary. Document the chosen safe approach.

## Platform administration UI

- Add a platform staff management screen accessible only to the Administrator.
- Create/invite staff, assign role templates and permissions, edit assignments, suspend/deactivate, and reissue setup links using existing secure invitation/password-token patterns where suitable.
- Display the Administrator label for the existing Super Admin identity and role-derived labels for platform staff.
- Preserve the existing organisation Admin management flow and labels.

## Payment review UI

- Finance admins see a dedicated review queue with evidence and a recommendation action.
- The Administrator sees the queue after Finance review, with the Finance reviewer, recommendation, timestamp, note, receipt and payment evidence, plus final approve/reject actions.
- Do not show an internal "Awaiting Super Admin Approval" status to organisation System Admins.
- Organisation billing views and notices show only Awaiting Verification, Verified, or Rejected.
- Preserve receipt preview and full receipt download.
- Display order IDs in shortened form (for example `47276081…ed82`); clicking the ID opens the full order/payment detail view. A separate copy control copies the complete UUID. Ensure keyboard accessibility and provide a visible copy confirmation.

## Migration and rollout safeguards

- Generate the next sequential Drizzle migration and matching schema/journal/snapshot changes.
- Inspect the generated SQL carefully; avoid destructive changes and avoid altering existing payment status values unless essential.
- Do not run additional migrations against Neon or any other database during implementation.
- Provide exact DEVELOPMENT migration commands and verification SQL only after implementation is reviewed.
- Keep deployment disabled. No Vercel deployment, production migration, merge to main, or production change.

## Required test coverage

- RBAC: only Administrator can manage platform staff, roles, permissions, platform settings, and final payment decisions.
- Finance can access only its explicitly granted finance review functions; cannot issue entitlements or make final decisions.
- Elections/Support/Operations roles cannot access finance review unless explicitly granted.
- Tenant System Admin cannot access platform administration or review queues.
- No role-name or display-label spoofing can grant access.
- Session invalidation after role/permission/account-status changes.
- Multiple Finance admins can exist; enforce the configured Finance review policy without requiring a second Super Admin.
- Finance recommendation is recorded once safely; repeated submissions are idempotent or return a clear state conflict.
- Administrator cannot finalize before Finance recommendation.
- Only Administrator final approval confirms payment and issues exactly one entitlement.
- Administrator final rejection changes payment/order state consistently and does not issue entitlement.
- Amount mismatch, invalid receipt, wrong currency, self-review, stale state, and concurrent review remain protected.
- Legacy approval rows are retained but do not bypass the new staged workflow.
- Organisation-facing UI/notices never expose an internal Administrator-approval stage.
- Order ID opens full details; copy control copies the exact full UUID.
- Existing online payment, refunds, billing notices, and organisation payment submission regressions are tested.

## Implementation sequence

1. Finish codebase inspection and document the precise current auth/session/permission model and UI routes.
2. Implement schema and authorization foundations with additive migrations.
3. Implement Administrator-only platform staff management and role/permission assignment.
4. Implement Finance recommendation and Administrator final-decision workflow with immutable audit events.
5. Update billing UI, organisation-facing status presentation, and order ID interaction.
6. Add/adjust tests and run lint, typecheck, unit/integration tests, and production build locally/CI.
7. Review diff, migration SQL, and test evidence. Stop for user review before any database migration or deployment.
