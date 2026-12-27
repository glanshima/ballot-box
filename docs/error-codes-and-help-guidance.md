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
| `VTR_` | Voter imports and records |
| `VOT_` | Standard voting |
| `RUN_` | Runoff voting |
| `PIN_` | Identity or membership verification |
| `NOM_` | Nominations |
| `FILE_` | Uploads and imports |
| `RES_` | Results |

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
