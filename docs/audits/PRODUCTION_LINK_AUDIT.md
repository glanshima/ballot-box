# BallotBox production link audit

Audit date: 2026-12-07  
Repository baseline: `main` at `3e0d203` (`origin/main` at inspection)  
Remediation branch: `codex/production-link-audit-fixes`

## Executive summary

The production domain was reachable for the two incident links. The nomination URL returned an actual Next.js 404. The shared voting URL returned HTTP 200 but rendered the generic unavailable-link message. The user has clarified both screenshots were captured while nominations were open. Therefore the nomination-window-closed state observed later during the audit does **not** explain the screenshot-time 404. A homepage request timed out and is inconclusive. I could not verify the active Vercel deployment ID, commit, deployment URL/time, or deployed environment-variable compatibility: Vercel deployment metadata was unavailable and environment values are masked. Therefore production cannot be certified as matching `main`.

For the two incident URLs tested: 0 working, 2 unavailable, 0 unexpected redirects. These figures describe only the two user-reported URLs; they are not an all-production-link pass rate. Other authenticated and tokenized workflows could not be safely exercised through the live UI. No production settings, election records, voter records, ballots, or tokens were changed.

Highest-priority findings:

1. Admin screens could display nomination or voting links even when the corresponding public-sharing category was disabled (and, for nominations, outside its valid window). This mismatch made an unavailable link look usable.
2. The reported group link corresponds to a stored shared token, but production had the voting sharing category disabled. The resolver correctly rejected it. The token was exposed during this investigation; it has **not** been rotated. An authorized election manager should rotate/reissue it after correcting sharing settings.
3. Runoff selections were serialized with a JSON property that did not match PostgreSQL's `option_id` recordset field in the earlier implementation, causing selected votes to be interpreted as abstentions. The fix in PR #2 is present in current `main`; a follow-up in this branch also ensures the participant is marked voted only after the expected ballot rows insert successfully, using a single SQL statement compatible with Neon HTTP.

## Link audit

Capability tokens and personal data are omitted. “Source” is compared with current `main`; “deployed” could not be confirmed without Vercel deployment metadata.

| Link/category | Production URL (redacted) | Source and access | Production result | Cause / priority | Recommendation |
|---|---|---|---|---|---|
| Nomination | `/nominate/693db2c5-f571-4ef2-9ca8-ac939f103c2e` | `app/(public)/nominate/[electionId]/page.tsx`; requires an existing election, nominations enabled, nomination sharing enabled, and a valid nomination period | **404**, no redirect | User confirms the period was open at screenshot time, so a closed window is ruled out as the cause then. The read-only state snapshot taken during the audit found nomination sharing disabled; if that setting was unchanged at screenshot time, it explains the 404. The route uses `notFound()` for a disabled sharing category, while a closed period renders a “Nominations closed” page. The admin UI previously presented the URL under weaker conditions. **High** | Confirm the nomination sharing-category value as of the incident or current setting; enable it if nominations should be public. Local fix suppresses unavailable links and explains the specific gate. |
| Shared/group voting | `/vote/s/[redacted]` | `app/(public)/vote/s/[token]/page.tsx`, `lib/vote-claim.ts`; token hash, enabled state, and voting sharing category must all match | **200**, generic “This link is not working” page, no redirect | Read-only production state matched the supplied token to the election's stored token hash; shared voting was enabled, but the voting sharing category was disabled. Election remained draft. Resolver rejection is expected; admin Access previously exposed the URL without checking that category. **High** | Enable the “General voting link” category if intended. Keep the ballot unavailable until election launch. Rotate/reissue this exposed capability link after settings are corrected. |
| Homepage | `/` | Public landing page | Request timed out at 20 seconds | Inconclusive; no HTTP status captured. **Medium** | Recheck from browser/Vercel logs; no source change indicated by this observation. |
| Individual voting | `/vote/[token]` | `app/(public)/vote/[token]/page.tsx`; personal voter link and election/eligibility checks | Not live-tested | Requires a valid individual capability link and a safe test voter. | Test with a disposable preview election and voter. |
| Election announcement | `/election/[id]` | Public category/lifecycle checks | Not live-tested | No production UI session or safe test election available. | Verify each sharing category against published production state. |
| Contestant information | `/election/[id]?view=contestants` | Public sharing category and election options | Not live-tested | Same limitation as above. | Exercise on a preview election. |
| Public results / outcome | `/results/[id]` and view variants | Requires intended publication state | Not live-tested | No safe test election/session. | Verify published and unpublished behavior separately. |
| Runoff vote and results | `/vote/runoff/[token]`, runoff admin/results views | Round-specific token, eligibility, round lifecycle and result aggregation | Not live-tested against production | Source-level runoff regression tests were run; no real production ballots changed. | Verify with an isolated test election; never replay historical ballots. |
| Nomination consent / verification | `/consent/[token]` and related endpoints | Token and nomination state checks | Not live-tested | State-changing; intentionally not submitted in production. | Test only with preview fixtures. |
| Venue voting | `/vote/p/[pass]` | Venue pass and location/access checks | Not live-tested | Requires authorized venue configuration and safe test election. | Exercise with preview configuration. |
| Invitations, admin navigation, exports, PDFs and APIs | Authenticated admin routes / download endpoints | Admin session and role checks; format varies by endpoint | Not live-tested end-to-end | No authorized live admin browser session. Source routes were inspected where they intersected the reported issues; 401/403 behavior was not sampled. | Run role-based checks on preview and verify response content types. |

The inventory above separates the two exact incident URLs from source-derived route families. It does not claim every generated production URL was retrieved or checked; doing so requires an authorized live admin session and a disposable production-safe test election, which were not available.

## Detailed incidents

### 1. Nomination URL returns 404

The exact URL uses the expected `/nominate/{electionId}` shape and election UUID. The production route returned 404, with no redirect. The user confirms nominations were still open when the screenshots were taken. The read-only production snapshot gathered later found the election exists, nominations enabled, `sharing_categories.nomination` false/missing, draft status, and a closed nomination period at snapshot time. **The later closed period does not explain the earlier 404:** when only the window is closed, the page renders “Nominations closed”; the 404 guard at `app/(public)/nominate/[electionId]/page.tsx:27` instead rejects a missing election, disabled nominations, or disabled nomination sharing. The category being disabled is the leading explanation, but its exact value at screenshot time was not independently captured. This is an intentional access block if that category was off, not evidence of a malformed route.

The admin dashboard, nominations, and suggestions pages previously constructed a URL from `nominationsEnabled` without consistently applying public category and date-window rules. This was the confirmed UI mismatch. The local patch uses shared availability logic for URL display and the admin share-links API. It does not weaken the public checks or reopen the election.

### 2. Shared/group voting page says the link is not working

The supplied URL has the expected token shape. The secret itself is redacted. Read-only DB inspection confirmed its hash matches the election's stored hash, `shared_voting_enabled` is true, and encrypted token data exists. The election's `sharing_categories.voting` value was false/missing. `lib/vote-claim.ts` checks this flag after token lookup, so the generic unavailable page from `app/(public)/vote/s/[token]/page.tsx:35` is expected. The election was draft; its scheduled opening time had passed, but launch had not occurred. PIN setup before opening is no longer available after its configured opening time; the ballot remains gated until launch.

The Access screen displayed/decrypted the token based on the shared-voting flag and encrypted value without also requiring the public voting category. The local fix only displays the copyable link when that category is enabled and shows a clear admin warning otherwise. No token rotation or settings change was made. Since this capability URL was included in the audit material, rotate/reissue it after diagnosis.

### 3. Runoff PR #2 and vote integrity

Current `origin/main` contains PR #2's merge commit (`326b43d`); the source change aligns the JSON key `option_id` with `jsonb_to_recordset(... AS x(option_id uuid))`. That change is correct and addresses the selected-vote-to-abstention mismatch. GitHub checks/comments could not be retrieved, so their outcome is not asserted. Production deployment of that merge is unverified because the active deployment SHA was unavailable.

The follow-up in this branch uses one SQL statement to insert runoff ballot rows and mark participation only if the expected rows were inserted. This avoids the unsupported interactive `db.transaction()` API on the configured Neon HTTP driver and prevents a failed ballot insert from consuming the participant link. Ballot rows remain associated with their runoff round; explicit abstention records participation without candidate tallies.

### 4. Other broken links

No additional broken production link was confirmed. The homepage timeout is inconclusive. Other link types are listed above as not live-tested, not “working”.

## Prioritized remediation

| Priority | Remediation | Files | Migration / data impact | Verification |
|---|---|---|---|---|
| High | Show nomination and suggestion links only when the public category and active nomination window permit them; return no unavailable URL from share-links API | `lib/public-link-state.ts`, admin election/nominations/suggestions pages, `app/api/admin/elections/[id]/share-links/route.ts` | No migration; no data changes | `tests/public-link-state.test.ts`; typecheck/lint/build |
| High | Hide shared voting URL when public voting sharing is disabled and show actionable setup state; retain public resolver checks | election Access page | No migration; no data changes | Admin page source review; production setting must be enabled by election manager if intended |
| Critical | Preserve runoff selection payload shape and mark participant voted only after ballot insert succeeds | `app/api/vote/runoff/route.ts`, `lib/runoff-ballot.ts` | No migration; no historical ballot edits | Unit and integration cases below |
| High | Verify deployed SHA, environment compatibility, and real generated links using authenticated Vercel/admin access | Deployment configuration / live app; no source change determined | No database writes | Requires authorized Vercel metadata and admin session |

The focused code changes are on a separate local branch and have not been committed, pushed, merged, or deployed. No database migration is required for these changes.

## Verification matrix

| Verification | Result |
|---|---|
| Production HTTP checks | Nomination URL: 404. Group voting URL: 200 with unavailable page. Homepage: timed out; inconclusive. |
| Authenticated browser check | Not performed; no authorized live admin browser session. |
| Read-only production DB check | Confirmed election existence, nomination/category/lifecycle values, token hash match, shared voting/category/lifecycle values. Queries were read-only and rolled back. No voter records or secrets are included here. |
| Source inspection | Confirmed nomination route/category gates, shared token/category checks, admin link-condition mismatch, runoff serialization contract. |
| Runoff integration tests | `npx vitest run tests/integration/runoff-vote.test.ts`: 6 passed. Covers candidate A/B tally, explicit abstention, multiple choices, invalid candidate, duplicate submit, and failed insert rollback. |
| Unit tests | `npm run test:unit`: 20 files, 124 tests passed. |
| Typecheck | `npm run typecheck`: passed. |
| Lint | `npm run lint`: exited 0; existing warnings remain (52 warnings, 0 errors in the final run). |
| Build | `npm run build`: passed after rerunning with the filesystem permission needed for `.next`; Next.js compiled, completed lint/type validation, generated static pages, and emitted route traces. Existing ESLint warnings remain, with no errors. |
| Deployment identity | Not verified. Vercel deployment metadata was unavailable; secret environment values are masked. Do not infer deployed SHA or environment compatibility from branch state. |

## Final recommendation

The confirmed admin-link mismatch and runoff persistence fix are ready for review on `codex/production-link-audit-fixes`. The public access gates should remain as implemented. An election manager must decide whether to enable/reopen nomination sharing and enable general voting sharing for the affected election; those production changes were deliberately not made. Rotate/reissue the exposed shared capability link after confirming the intended settings. Before deployment, verify the actual Vercel production deployment SHA and runtime environment compatibility.
