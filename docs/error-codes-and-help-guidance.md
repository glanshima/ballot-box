# BallotBox error codes and support guidance

## Single source of truth

The authoritative error-code register is `lib/errors/catalogue.ts`. Do not invent a new code in a page or action. Add or update the catalogue entry first, then use its typed code through `AppError` or `errorPayload`.

The automated contract tests are in `tests/error-catalogue.test.ts`. They verify that every code has a title, plain-language message, next step and valid severity, and that selected operational errors include navigation and escalation guidance.

## Code naming

Codes use a stable `AREA_PURPOSE` pattern:

| Prefix | Area |
|---|---|
| `SYS_` | General application and validation |
| `AUTH_` | Authentication and account recovery |
| `PERM_` | Roles and permissions |
| `ELC_` | Election setup and lifecycle |
| `TPL_` | Election templates |
| `VTR_` | Voter imports and records |
| `VOT_` | Standard voting |
| `RUN_` | Runoff voting |
| `PIN_` | Identity or membership verification |
| `NOM_` | Nominations |
| `FILE_` | Uploads and imports |
| `RES_` | Results |
| `BILL_` | Billing, payment review, entitlements and refunds |

Use uppercase snake case. Once an error code is released, do not silently change its meaning or reuse it for a different failure. Add a new code for a materially different condition.

## Required catalogue fields

- `title`: short heading shown to the user.
- `message`: what happened, without exposing implementation details.
- `nextStep`: the immediate safe action.
- `whereToGo`: exact screen or section, when navigation is relevant.
- `contact`: responsible role/team, when escalation is needed.
- `severity`: `error`, `warning` or `info`.
- `retryable`: whether retrying is safe.
- `operationMayHaveChanged`: set when the result may have been committed despite an uncertain response.

For new workflow errors, include all three user guidance dimensions: what to do, where to go and who can help. Do not tell a user to contact a named individual or publish a telephone number unless the organisation has configured and verified that support contact. Prefer role names such as Finance reviewer, organisation System Admin or BallotBox Administrator.

## Quick error-code index

The code is the stable technical identifier. The title is the plain-language meaning shown to the user. Full messages, safe next steps, navigation, escalation role and retry safety remain in `lib/errors/catalogue.ts`.

| Code | Meaning |
|---|---|
| `SYS_UNEXPECTED` | We couldn't complete this request |
| `SYS_VALIDATION` | Check the information entered |
| `SYS_RATE_LIMITED` | Please wait before trying again |
| `AUTH_INVALID_CREDENTIALS` | Sign-in details not accepted |
| `AUTH_RESET_LINK_INVALID` | Reset link no longer works |
| `AUTH_TOO_MANY_ATTEMPTS` | Please wait before trying again |
| `PERM_DENIED` | You do not have access |
| `ELC_ENTITLEMENT_REQUIRED` | An election entitlement is required |
| `ELC_SETTINGS_LOCKED` | Election settings are locked |
| `ELC_LAUNCH_BLOCKED` | Election is not ready to launch |
| `TPL_SOURCE_INVALID` | Template source is unavailable |
| `VTR_IMPORT_INVALID` | Voter file could not be imported |
| `VOT_INVALID_LINK` | Voting link not available |
| `VOT_LINK_EXPIRED` | Voting link expired |
| `VOT_NOT_OPEN` | Voting has not opened |
| `VOT_CLOSED` | Voting has closed |
| `VOT_ALREADY_RECORDED` | Vote already recorded |
| `VOT_INVALID_SELECTION` | Review your selections |
| `VOT_VENUE_REQUIRED` | Confirm you are at the venue |
| `VOT_MEMBERSHIP_REQUIRED` | Verify your eligibility |
| `VOT_RATE_LIMITED` | Please wait before trying again |
| `VOT_SUBMISSION_UNCERTAIN` | Checking your vote |
| `RUN_INVALID_LINK` | Runoff link not available |
| `RUN_NOT_OPEN` | Runoff voting has not opened |
| `RUN_CLOSED` | Runoff voting has closed |
| `RUN_ALREADY_RECORDED` | Runoff vote already recorded |
| `RUN_NOT_ELIGIBLE` | Not eligible for this runoff |
| `RUN_INVALID_SELECTION` | Review your runoff selection |
| `RUN_SUBMISSION_UNCERTAIN` | Checking your runoff vote |
| `PIN_VERIFICATION_EXPIRED` | Verification expired |
| `PIN_VERIFICATION_FAILED` | Details could not be verified |
| `NOM_PERIOD_CLOSED` | Nominations are closed |
| `NOM_ALREADY_SUBMITTED` | Submission already received |
| `FILE_UPLOAD_FAILED` | Upload did not finish |
| `FILE_IMPORT_PARTIAL` | Import stopped before all rows were saved |
| `BILL_FINANCE_REVIEW_STALE` | This payment is no longer awaiting Finance review |
| `BILL_FINAL_DECISION_EXISTS` | A final decision is already recorded |
| `BILL_FINANCE_RECOMMENDATION_REQUIRED` | Finance recommendation required |
| `BILL_AMOUNT_MISMATCH` | The verified amount does not match the order |
| `BILL_ENTITLEMENT_UNCONFIRMED` | Payment confirmed; entitlement needs checking |
| `BILL_REFUND_RECONCILIATION` | Refund could not be confirmed |
| `RES_EXPORT_FAILED` | Results export could not be completed |
| `RES_NOT_AVAILABLE` | Results are not available |
 
## User-facing error design

Every actionable error should answer:

1. What happened?
2. What should I do now?
3. Which screen should I open?
4. Which role can resolve it?
5. Is it safe to retry?

For uncertain payment, approval, account-creation or entitlement operations, instruct the user to inspect the record and its activity history before retrying. Never recommend repeating an action that could create a duplicate payment, decision, account or entitlement.

Show the support reference ID for unexpected technical failures. Never show SQL, stack traces, secrets, tokens, database connection strings or raw provider errors to end users. Structured server logs may contain allowlisted diagnostic metadata only.

## Adding a new code

1. Identify the exact business condition and the role that encounters it.
2. Add a stable code and complete guidance to `lib/errors/catalogue.ts`.
3. Use `new AppError(message, { code: 'AREA_REASON' })` or `errorPayload('AREA_REASON')` in the relevant action.
4. Add tests for the message, safe next step, navigation, contact role and retry safety.
5. Verify that the relevant UI renders the guidance fields.
6. Update this reference when adding a new prefix or changing the code lifecycle.

## Help tips

Use the existing `components/HelpTip.tsx` component for concise contextual explanations beside controls, fields, statuses and actions that are not self-explanatory. Follow existing usage patterns. Tips should explain purpose, effect, prerequisites or consequences; they should not repeat the visible label. Keep error resolution instructions in the error message itself rather than hiding urgent guidance inside a tooltip.

## Keeping this reference useful

The catalogue is the machine-readable source. This document explains its conventions and maintenance process. Review both when introducing a new module or support workflow. Never rely on a developer remembering undocumented numeric or abbreviated codes.


## Contextual help coverage register

This register records the screens reviewed and the help-tip coverage added. It is intentionally incremental; do not mark an area complete until its primary and secondary actions have been reviewed.

| Area | Reviewed functions | Help coverage |
|---|---|---|
| Platform Billing | Billing plans, platform billing settings, manual entitlement grants, Finance recommendations, Administrator final decisions, verified amount fields | Help tips added to section headings and high-consequence amount fields. |
| Platform Staff | Staff invitations, multi-role assignment, role additions/removals, account status changes | Help tips added to invitation, role selection, account management and role-change controls. |
| Organisation administration | Organisation creation, identity/branding, departments, System Admin assignments, delegated Election Manager accounts, invitation correction, access history, lifecycle and legacy election assignment | Help tips added to high-consequence actions and lifecycle/assignment sections. |
| Organisation billing | Entitlement balances, orders/transactions, entitlement history and recent billing audit history | Help tips added to clarify reserved balances, payment-attempt reconciliation and audit-history purpose. |
| Organisation billing | Plan selection, payment method, receipt submission, payment reference and amount, order/payment status history | Help tips explain payment submission, evidence confirmation, and the distinction between an entitlement order and its payment status; advise checking history before resubmitting. |
| Election setup and management | Election basics, schedules, positions, options, voter imports, membership, invitations, access settings, suggestions, nominations, lifecycle and results | Existing HelpTip usage found across these areas. Continue checking individual controls and less-used actions for missing explanations. |
| Public voting and nomination | Ballot submission, PIN and ballot access, membership verification, nomination consent and evidence | Existing HelpTip usage found in the main voter and nomination flows. |
| Platform System Admin accounts | Account creation, initial organisation assignment, invitation correction, resend, password reset and activation/deactivation | Help added to account creation, organisation scope, account status, invitation correction and password reset actions. |
| Administrator account security | Own-password change and recovery route | Help added to password-change purpose, current-password requirement and global sign-out consequence. |
| Election monitoring | Summary KPI filters and attention indicators | Help added to explain card filtering and the route to resolve flagged elections. |
| Election personnel and invitations | Manager assignment scope, replacement semantics, invitation delivery statuses, resend/export consequences and automatic outbox processing | Help explains assignment replacement and delivery statuses. The sending panel now explains automatic processing, pauses on status failures, shows actionable guidance and offers a status-check retry without automatically resending messages. |
| Results exports | CSV/PDF separation, checksum, layout choice, rate limits and download failures | Help explains checksum scope and layout effects. CSV/PDF failures now show safe next steps, navigation, escalation role and a support reference for unexpected failures. |

### Remaining audit areas

Continue the screen-by-screen audit for billing order history, refunds, receipts and OCR review, embedded audit history, system settings and support/monitoring secondary actions. The current admin route inventory has no standalone notification-management or audit-log page: notification delivery is handled within election invitations/outbox workflows (including the automatic sending panel), while organisation access history and billing review history are embedded in their respective administration screens. Do not mark standalone screens complete unless they are introduced. Election invitation batches, voter-link exports, access codes, shared voting links, delivery channels and results exports already have contextual tips in their principal screens; review secondary actions and less-used states during regression testing. Add tips only where a control, status or consequence is not already clear from nearby instructions.

For every new HelpTip, keep its text short, factual and role-specific. Explain what the control changes, any prerequisite, and any irreversible or security-sensitive consequence. Do not duplicate nearby help text or hide required instructions only inside a tooltip.
