# PR #8 implementation and review notes

**Pull request:** [#8 — Integrate platform administration, billing and payment safeguards into development](https://github.com/glanshima/ballot-box/pull/8)  
**Working branch:** `fix/manual-payment-review-integrity`  
**Base:** `development`  
**Review status:** Draft; not approved for merge or deployment.

## Scope reviewed

The pull request currently changes 99 files. The review covered the changed-file inventory and patches, the platform authorisation and admin-action paths, staged payment actions, billing and receipt UI, email and password-reset changes, CI/test-database workflow, and migrations 0031–0039 with their Drizzle journal/snapshot state.

## Payment workflow implementation and regression coverage

The server actions retain the intended authority split:

1. Finance staff with `platform.billing.finance_review` can record a recommendation.
2. Finance staff cannot make the final decision.
3. Only the Super Admin/Administrator can record the final decision.
4. Approval requires the submitted amount, Finance-verified amount and Administrator-verified amount to match the immutable order amount.
5. The final-decision insert is unique per payment and bound by a composite foreign key to the exact recommendation, payment and evidence receipt.
6. Payment confirmation, order payment and purchased entitlement issuance are performed in one SQL statement. The final-decision unique constraint and payment/order row locks protect the concurrent-decision path.
7. Finance recommendations, final decisions and review events are append-only.

Added `tests/integration/manual-payment-review.test.ts` to exercise the actual server actions against `TEST_DATABASE_URL`, covering successful Finance recommendation and Administrator approval, missing-recommendation denial, Administrator rejection, exact-amount rejection, Finance final-decision denial, concurrent final decisions, entitlement count, and custom-role permission changes.

The integration test uses only the disposable Neon test database provisioned by CI. It does not use production.

## Platform role management

Added custom platform-role creation and editing to the Administrator-only Platform Staff page.

- Role keys are validated and unique.
- Permissions are selected from an explicit allowlist.
- Staff roles cannot receive Administrator-only powers, including final payment decisions, billing configuration, entitlement grants or staff administration.
- Built-in roles cannot be edited through the custom-role action.
- Permission updates are atomic, audited and invalidate sessions for assigned staff.
- Organisation System Admin and election-scoped roles remain separate from platform staff roles.
- Platform Elections permission now exposes a read-only monitoring dashboard, with election detail/action links withheld from platform staff; Operations organisation visibility is a read-only directory. These permissions are checked server-side as well as in navigation.

## Migration review

Reviewed migrations 0031–0038 and the 0039 snapshot-only baseline.

- 0031 adds named plans and review-event structures; the Standard Election plan is derived from the environment's existing platform billing settings rather than hard-coded sample data.
- 0032 adds receipt extraction evidence.
- 0033 adds payment-view tracking.
- 0034 adds separate platform staff roles and permission assignments.
- 0035–0036 add staged Finance recommendations, Administrator decisions and receipt review rounds.
- 0037 adds immutable-history triggers, same-order evidence validation, sequential review-round validation and the composite review-match foreign key.
- 0038 changes review-event actor history to `ON DELETE RESTRICT`.
- 0039 is a no-op Drizzle snapshot baseline for schema effects already represented by earlier SQL migrations.

A read-only check of the existing DEVELOPMENT recommendation confirmed that its linked receipt belongs to the same order and its receipt reference matches the payment provider reference. No database writes were made during this review.

## Review defects found and corrected

1. **Password reset strength regex:** the reset form had doubled backslashes in a regular-expression literal, causing digit/whitespace checks to test the wrong characters. Corrected in commit `4d6ce41`.
2. **System Admin invitation branding:** platform branding logic unintentionally removed organisation branding from System Admin invitations. Corrected so organisation-created System Admin invitations retain their organisation branding; platform staff invitations retain BallotBox branding. Added a regression test in commits `b16147d` and `ce1efcf`.

## Outstanding release gates

- The latest commit at the time of this note is `8c9b7f32cc1003cd99bfb1b6e961371578d709cf`. Its push and pull-request CI runs must finish successfully before this review can be closed.
- GitHub comparison currently reports the head branch as 359 commits ahead of `development`, although the tree diff is 97 files. Confirm the complete commit history is intentional and that no unrelated work is being carried into `development`. This is a merge blocker until explained.
- Review the final CI result for the new database-backed tests, especially the concurrent decision test and custom-role SQL CTEs.
- Keep PR #8 in draft. Do not merge, deploy, apply production migrations or enable Vercel automatic deployments as part of this work.

## Safety status

No merge, Vercel deployment, production migration or production data write was performed.
