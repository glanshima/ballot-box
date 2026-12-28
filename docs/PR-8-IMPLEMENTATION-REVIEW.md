# PR #8 implementation and review notes

**Pull request:** [#8 — Integrate platform administration, billing and payment safeguards](https://github.com/glanshima/ballot-box/pull/8)  
**Working branch:** `fix/manual-payment-review-integrity`  
**Base:** `development` (`4cd352508a78b09731089faf33d45506191f45d1`)  
**Reviewed head:** `1745992e7c674f8fb8bdeb3cd57c5f605736058b` (latest head at final review; commits after application head `b39bad21de5c7a74a95044feb1c50c97e3e3fb7a` are documentation-only)  
**Review status:** Application review complete; no outstanding PR-specific blocker identified in the reviewed scope. Merge remains pending explicit user authorisation. No deployment approval is implied.

## Scope reviewed

The pull request changes 99 files. The review covered the changed-file inventory and patches, platform authorisation and admin-action paths, staged payment actions, billing and receipt UI, email and password-reset changes, CI/test-database workflow, and migrations 0031–0039 with their Drizzle journal/snapshot state. Follow-up inspection also checked the monitoring API, platform staff role management, receipt access, entitlement lifecycle and related baseline behaviour.

## Payment workflow implementation and regression coverage

The server actions retain the intended authority split:

1. Finance staff with `platform.billing.finance_review` can record a recommendation.
2. Finance staff cannot make the final decision.
3. Only the Super Admin/Administrator can record the final decision.
4. Approval requires the submitted amount, Finance-verified amount and Administrator-verified amount to match the immutable order amount.
5. The final-decision insert is unique per payment and bound by a composite foreign key to the exact recommendation, payment and evidence receipt.
6. Payment confirmation, order payment and purchased entitlement issuance are performed in one SQL statement. The final-decision unique constraint and payment/order row locks protect the concurrent-decision path.
7. Finance recommendations, final decisions and review events are append-only.

The database-backed integration suite exercises successful Finance recommendation and Administrator approval, missing-recommendation denial, Administrator rejection, exact-amount rejection, Finance final-decision denial, concurrent final decisions, entitlement count, custom-role permission changes, and sequential replacement-evidence review rounds.

The replacement-evidence test initially exposed a fixture issue: the test submitter lacked an active organisation assignment. The fixture was corrected to create that assignment before the resubmission action. The permission check itself was not weakened. The corrected test passed in the full push integration run #431.

The integration suite uses the disposable Neon test database provisioned by CI. It does not use Production.

## Platform role management and access review

Added custom platform-role creation and editing to the Administrator-only Platform Staff page.

- Role keys are validated and unique.
- Permissions are selected from an explicit allowlist.
- Staff roles cannot receive Administrator-only powers, including final payment decisions, billing configuration, entitlement grants or staff administration.
- Built-in roles cannot be edited through the custom-role action.
- Permission updates are atomic, audited and invalidate sessions for assigned staff.
- Organisation System Admin and election-scoped roles remain separate from platform staff roles.
- Platform Elections permission exposes a read-only monitoring dashboard, with election detail/action links withheld from platform staff; Operations organisation visibility is a read-only directory. These permissions are checked server-side as well as in navigation.
- Platform billing read, Finance recommendation and Administrator final-decision actions are separately gated server-side. Finance cannot submit a final decision; custom platform roles cannot be granted the Administrator-only final-decision permission.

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

A read-only check of the existing DEVELOPMENT recommendation confirmed that its linked receipt belongs to the same order and its receipt reference matches the payment provider reference. No database writes were made during that review.

## Review defects found and corrected

1. **Password reset strength regex:** the reset form had doubled backslashes in a regular-expression literal, causing digit/whitespace checks to test the wrong characters. Corrected in commit `4d6ce41`.
2. **System Admin invitation branding:** platform branding logic unintentionally removed organisation branding from System Admin invitations. Corrected so organisation-created System Admin invitations retain their organisation branding; platform staff invitations retain BallotBox branding. Added a regression test in commits `b16147d` and `ce1efcf`.
3. **Replacement-evidence integration fixture:** added the submitter's active organisation assignment so the test exercises the authorised resubmission path. Corrected in commit `b39bad21de5c7a74a95044feb1c50c97e3e3fb7a`; the full integration suite now passes.

## CI validation — 2026-12-28

**Push workflow #431** ([run](https://github.com/glanshima/ballot-box/actions/runs/52379770398), run ID `52379770398`) completed successfully. All three jobs passed:

- Dependency security audit (report only): the full dependency tree and production-only dependency tree both reported **0 vulnerabilities** in run #431.
- Drizzle migration snapshot consistency, TypeScript typecheck, lint, unit tests and production build.
- Temporary Next.js 16/Vitest 5 dependency candidate verification, migration checks, and database integration tests against the isolated disposable Neon test database.

**Pull-request workflow #432** ([run](https://github.com/glanshima/ballot-box/actions/runs/52379778160), run ID `52379778160`) also passed its dependency audit and typecheck/lint/unit/build job. Its Neon integration job was skipped by design because repository secrets are not exposed to pull-request-triggered code. The successful push workflow #431 provides the full integration result. **Pull-request workflow #442** ([run](https://github.com/glanshima/ballot-box/actions/runs/52382768633), run ID `52382768633`, head `e0ba96d`) passed the dependency audit and typecheck/lint/unit/build jobs; the secret-dependent Neon job was skipped by design. The final review-record commit `1745992` is documentation-only and has no new GitHub Actions run at the time of this check. No application code changed after the successful full integration run #431; the commits since then are documentation-only. The Vercel status on `1745992` was `Canceled by Ignored Build Step`, consistent with the deployment restriction.

**Dependency-scope clarification:** the PR itself already changes the committed dependency manifest and lockfile relative to `development`: Next.js `15.5.29` → `16.5.3`, Vitest `^2.1.8` → `5.1.2`, Vite `6.4.6`, Drizzle ORM `0.38.4` → `0.45.4`, Drizzle Kit `0.30.6` → `0.31.11`, ESLint Next config/plugin `15.5.29` → `16.5.3`, removes the direct `resend` dependency, pins `@vercel/blob` to `3.0.1`, and adds the Drizzle loader override. These are committed PR changes, not merely a temporary candidate. The ordinary CI typecheck/lint/unit/build job runs `npm ci` against the branch's committed lockfile and passed. The separate integration job then creates a temporary runner candidate from that checkout, applies its additional remediation steps, and validates it against the disposable Neon database; its artifact is temporary and does not itself commit changes. The earlier wording could be read as implying that the dependency upgrades were absent from the PR, which is incorrect.

## Follow-up findings outside the PR #8 change set

These behaviours are present on the `development` base branch as well as the feature branch. They are recorded separately and must not be misrepresented as regressions introduced by PR #8.

1. **Global outbox drain endpoint:** `app/api/admin/outbox/drain/route.ts` accepts a signed-in admin request with no `electionId`. It then calls `drainOutbox` without an election filter, allowing that request to process the global queue. The Sending panel always supplies an election ID, so the user-facing route should fail closed when the ID is absent and should require an authorised election scope. The daily cron endpoint already provides the separate secret-protected global drain. This is an inherited baseline hardening item, not a PR #8 regression.
2. **Entitlement consumption timing:** `lib/entitlements.ts` currently consumes a reserved entitlement inside `publishElectionWithEntitlement`, and `lib/actions/elections.ts` calls it at publication. The approved product rule is consumption when voting formally opens, not when the election is merely created/prepared and not at later publication. The current implementation therefore does not match that approved lifecycle rule.
3. **60-day price-protection window:** the reviewed entitlement and billing paths do not implement the approved 60-day price-protection window beginning at final payment approval. The approved rule is that an unused entitlement loses price protection after 60 days; if the applicable price has increased, the organisation pays the difference before opening voting, while no top-up applies if the price is unchanged or lower. Expiry must not remove the entitlement itself. This requires a separately designed and tested lifecycle change; do not silently fold it into PR #8.

The two entitlement findings are product-rule gaps in the existing baseline, not changes made by PR #8. They should be addressed before the relevant commercial lifecycle is treated as release-ready.

## Branch comparison

At the latest comparison before this documentation-only commit, the feature branch was 370 commits ahead of `development` and 0 commits behind, with a 99-file tree diff. The high commit count reflects the accumulated history on this long-running feature branch; it is not, by itself, evidence of 370 unrelated file changes. The complete 99-file diff remains the unit of review. The two documentation-only review updates add two commits to the feature branch and do not change the application diff.

## Final review conclusion and outstanding release gates

The final review found no outstanding PR-specific security, payment-authority, migration-integrity or test failure that requires blocking PR #8. The application changes were validated by the full push workflow #431, and the latest documentation-only head passed workflow #442's non-secret jobs. Recommendation: **PR #8 is ready for the user's merge authorisation**, subject to normal GitHub branch protection and required checks. This is a review recommendation, not a merge action.

- Keep PR #8 in draft until the user explicitly authorises merge. Passing CI is not approval to merge.
- Obtain explicit user authorisation before merging.
- Resolve or explicitly schedule the inherited entitlement lifecycle and price-protection gaps before commercial release.
- Assess and harden the inherited global outbox drain endpoint.
- Do not deploy to Production, apply production migrations or write production data.
- Do not introduce sample/demo data into Production.
- Keep Vercel automatic deployments disabled until explicit final-release authorization.
- PR #7 remains separate and must not be used to bypass these restrictions.

## Safety status

No merge, Vercel deployment, production migration or production data write was performed.
