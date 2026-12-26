# Platform Administration and Manual Payment Review — Implementation Plan

**Target:** DEVELOPMENT only  
**Base:** `a8af16ac30bb5ccc8267b3f4103312c93689ec85`  
**Working branch:** `feature/platform-admin-rbac-staged-payment-review`  
**Deployment:** Vercel automatic deployments remain disabled. No deployment is authorised.

## Approved behaviour

### Platform administrator identities and display labels

- The sole existing `super_admin` is displayed as **Administrator**.
- Additional platform staff are displayed using their assigned role label, e.g. **Admin - Finance**, **Admin - Elections**, **Admin - Customer Support**.
- Display labels are presentation only. Authorisation must use server-side role/permission checks.
- Platform staff accounts are separate from organisation System Admin, Election Manager and Assistant Election Manager accounts.
- Only the Administrator can create/deactivate platform staff, assign roles, and manage platform permissions.
- Platform staff cannot grant themselves permissions, create another Administrator, or administer organisation accounts unless a separate explicit permission is later approved.

### Manual payment review

- Organisation-facing payment states remain simple: **Awaiting Verification**, **Verified**, or **Rejected** (with existing refund states retained where relevant).
- Internal workflow: an authorised Finance Admin records a recommendation first; the Administrator then makes the final approve/reject decision.
- A Finance recommendation never confirms a payment or issues an entitlement.
- Finance rejection is a recommendation, not a final customer-facing rejection. The payment remains Awaiting Verification until the Administrator decides.
- Final Administrator approval confirms the payment and issues exactly one entitlement atomically. Final rejection rejects the payment/order.
- Remove the two-Super-Admin threshold from this workflow; the existing threshold setting must no longer control manual payment verification.
- Preserve all existing approval and review-event records. Historical rows are audit history only and must not satisfy the new Finance-first stage.
- The existing ₦20,000 request remains pending until a new Finance recommendation and a fresh Administrator final decision are recorded. Do not delete or rewrite its prior approval row.

### Order ID interaction

- Show a shortened UUID in the billing views.
- Clicking the ID opens an accessible full-ID/detail view.
- A separate copy control copies the complete UUID.
- Keep order ID and payment ID distinct and label them clearly.

## Implementation phases

1. **Baseline and access model**
   - Reconfirm branch head and inspect login/session, middleware, role guards, admin invitation/reset, audit, and all platform routes.
   - Introduce a distinct platform-staff role plus role/permission assignments without changing organisation role semantics.
   - Enforce permissions in server actions and page guards; hiding navigation is not security.
   - Keep the existing Administrator as the only `super_admin`.

2. **Platform staff management**
   - Add Administrator-only management for staff accounts, role assignment, activation/deactivation, and permission templates.
   - Seed role templates for Finance, Elections, Customer Support and Operations with least-privilege permissions.
   - Finance permission covers payment evidence review/recommendation only; it does not grant billing settings, refunds, entitlement grants, or final payment decisions.
   - Display Administrator / Admin - [Role] labels consistently in navigation, account menu, review history, and audit displays.

3. **Staged payment workflow**
   - Add separate Finance recommendation records/events and Administrator final-decision records/events.
   - Make transitions concurrency-safe and idempotent.
   - Finance can recommend approve, recommend reject, or request more information; all remain internally recorded while external payment state stays Awaiting Verification.
   - Only the Administrator can make the final decision.
   - Confirm payment, update order, and issue one entitlement in a single atomic database operation.
   - Remove the obsolete two-reviewer threshold UI/action from the active manual-payment workflow.

4. **Billing UI and order IDs**
   - Finance Admin sees the Finance review queue and recommendation controls only.
   - Administrator sees the Finance recommendation, evidence, history and final decision controls.
   - Organisation System Admin sees only Awaiting Verification / Verified / Rejected and no internal reviewer stage.
   - Add shortened/click-to-inspect/copy-full order IDs in the requested billing surfaces.

5. **Migration and regression safeguards**
   - Add forward-only migration(s); do not rewrite migration history.
   - Preserve legacy approval rows and render them as historical legacy activity.
   - Add tests for role isolation, self-review prevention, Finance-before-Administrator ordering, duplicate/concurrent decisions, no entitlement before final approval, exactly-one entitlement, and customer-facing status mapping.
   - Verify migration SQL and application build/tests before any deployment request.

## Safety constraints

- No production database access, migration, deployment, or merge.
- Do not re-enable Vercel automatic deployments.
- Do not treat the legacy Super Admin approval row as the Finance recommendation or as the new final decision.
- Do not infer a payment is verified merely because an approval row exists.
