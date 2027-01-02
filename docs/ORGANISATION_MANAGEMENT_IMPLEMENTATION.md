# Organisation Management and Branding Improvements

**Repository:** `glanshima/ballot-box`  
**Branch:** `development`  
**Scope:** Shared branding renderer, dual-logo email letterhead, shared image upload interaction, and follow-up organisation-management requirements.

## Implementation record

### Completed in this change set

1. **Responsive dual-logo email letterhead**
   - When letterhead branding has both resolved logo URLs, the email header uses a three-column, table-based layout.
   - The primary logo occupies the left column, organisation identity and contact details occupy the centre column, and the secondary logo occupies the right column.
   - The centre column is wider than either logo column; image dimensions are constrained and aspect ratios are preserved.
   - If only one logo is available, the renderer falls back to a centred single-logo letterhead.
   - The same centred three-column arrangement is used for the two-logo logos presentation when its layout is both.
   - Gmail and Outlook visual verification is still required.

2. **Shared image uploader: drag-and-drop**
   - components/ImageUploader.tsx now accepts dropped files as well as files selected through the device file picker.
   - The drop target highlights while a file is dragged over it.
   - Existing compression, upload progress, MIME checks, dimension checks, Vercel Blob upload tokens, and server-side ownership validation remain in use.
   - The shared component makes the interaction available wherever ImageUploader is used.
   - The browse control remains available for touch devices and keyboard users.

3. **Pending administrator email correction**
   - The pending-invitation admin row now exposes a correction form.
   - The server action only allows correction while the account remains `invitation_pending`, validates the address, checks duplicates, updates the address, issues a fresh one-time invitation token, attempts direct email delivery, and records an audit event.
   - Issuing the replacement token invalidates earlier unused setup/reset links for that administrator.
   - The correction form captures the corrected address for the Email share action; the user can copy/share the new link if delivery fails.
   - This operation is not available after the invitation has been accepted.

4. **Password validation policy**
   - The agreed policy is minimum 6 characters, maximum 200, at least one letter, one digit, and one symbol, with no spaces.
   - The shared Zod `passwordSchema` enforces the policy server-side; the reset form mirrors it with inline, application-controlled messages and password confirmation.
   - Existing passwords are not changed; the policy applies when setting or resetting a password.

5. **Regression coverage**
   - tests/email-branding.test.ts checks that the organisation name is positioned between two logos in the dual-logo letterhead and that a single-logo letterhead remains centred.

## Organisation workspace progress (12 December 2026)

The following incremental changes have since been committed to `development`:

- System Admin creation now displays the organisation name directly when exactly one organisation exists, uses a dropdown only when multiple organisations exist, and explains the prerequisite when none exist. The server action continues to validate the submitted organisation ID.
- System Admin email addresses have been removed from the organisation access list and the System Admin list view. Email remains available in the account-management workflow where invitation correction, resend, and password-reset actions need it.
- Department names can now be edited through an audited server action. Renaming updates the department slug and revalidates the organisation and election-creation pages. It does not move election records or rewrite election branding snapshots.
- Super Admins can select multiple unassigned legacy elections and assign them to one active organisation in a single transaction. The operation rejects invalid IDs, inactive destinations, empty/oversized selections, and stale/already-assigned records. A conflict rolls back the whole batch; each successful assignment is audited.
- The organisation page is now organised into four tabs: Identity & Branding, Departments, Access & Accounts, and Lifecycle & Status. The tab controls use per-instance accessible IDs and responsive two-column/four-column layouts.
- Organisation cards can be searched by name or slug, filtered by the existing database status values, and expanded/collapsed individually or in bulk. The directory retains open form state when toggling all cards.
- Organisation creation includes a live slug preview; server-side slug generation and uniqueness handling remain authoritative.
- Super Admins can change an organisation between active, suspended, and deactivated. The action is audited and revalidates admin routes. Existing organisation and election records are retained. System Admins cannot change organisation lifecycle status.
- Pending EM/AEM invitation email correction is available from the organisation account list for an appropriately scoped System Admin. It reuses the existing server action, which validates the pending state and organisation scope, issues a replacement setup link, and audits the change.

The organisation workspace now has the approved four-tab structure, searchable/collapsible organisation cards, status filtering, and an organisation-name-to-slug preview during creation. The status filter reflects the current persisted values: Active, Suspended, and Deactivated / archived. The database enum has deliberately not been renamed. Expand all and Collapse all operate on the currently rendered cards without remounting their forms.

Additional workspace changes:
- Added a searchable legacy-election assignment control with visible-selection support, a live selected count, and destination organisation selection. Selected IDs are submitted once each; the server action still validates every ID and performs the assignment in one transaction.
- Added organisation lifecycle controls for Super Admins only. Active, suspended, and deactivated are the persisted values. The deactivated label explains its archive-like operational meaning without changing the database enum.
- Added pending invitation email correction and resend actions to the organisation-scoped EM/AEM account list. The existing action enforces the actor's organisation access and only permits email correction while the invitation is pending.
- The tab panel IDs are unique per organisation component instance. The directory's expand/collapse controls preserve mounted forms and unsaved input values.


## Important findings and remaining work

This commit set does not claim that the complete organisation-management redesign or every issue reported during manual testing is finished.

- Department-aware election branding resolution has been extracted into `lib/organisation-branding.ts` and is now used by election creation and draft branding refresh. It resolves primary and secondary logos independently, including inherit/custom/hidden modes, and carries the resolved URLs and asset paths into the election snapshot.
- `tests/organisation-branding.test.ts` covers inheritance, primary-only replacement, secondary-only replacement, independent hiding, effective layout, and retention of organisation identity/banner fields. These tests have been added but have not yet been executed in this environment.
- The election outbox delivery path passes the stored election row as the email branding object (`branding: e`), so election emails use the saved snapshot rather than looking up current organisation logos at send time.
- Organisation-level administrator setup invitations remain organisation-branded. They have no department context because the administrator invitation model currently associates those accounts with an organisation, not a department. Do not silently assign a department identity to those emails; only add that capability if the account model and product rules explicitly define a department assignment.
- Department logo overrides do not imply department-specific name or contact-detail overrides; the organisation name and contact details remain the identity in the centre column.
- Consider pagination for very large legacy-election lists; the current client-side search filters the loaded unassigned list.
- Department lifecycle is implemented using soft archiving. Archived departments are read-only, excluded from new election selection, and retain their references in existing elections.
- Organisation lifecycle remains `active`, `suspended`, and `deactivated`; department lifecycle is independently represented by `archived_at`.
- Add drag-and-drop interaction tests for the shared uploader and verify file picker, keyboard, touch, upload-failure preservation, and progress states.
- Verify organisation and department asset upload paths, MIME/size/dimension validation, and permissions using actual preview data.
- Run npm run typecheck, npm run lint, npm run test:unit, and npm run build; run database migration checks separately where schema changes are required.
- Test email rendering in Gmail and Outlook with one logo, two logos, long organisation names, missing optional details, and images disabled.

## Safety and compatibility constraints

- Do not alter election voting, nomination, tallying, runoff, secrecy, or results logic as part of these UI and branding changes.
- Do not mutate production data or apply migrations to production during development verification.
- Do not delete or overwrite an existing branding asset until the replacement upload has completed and the corresponding save action succeeds.
- Keep upload authorization and asset ownership checks server-side; client-side validation is only an early usability check.
- Existing election branding snapshots must remain unchanged when organisation or department branding changes. Only an explicitly authorised draft-election refresh may update a snapshot.

## Current verification status

The code changes above were committed to development through GitHub. Implementation is still in progress; the final test/build/typecheck pass is intentionally deferred until the remaining features are complete. The password policy and pending-email correction are implemented in their server and UI paths, and department-aware election branding now uses a shared resolver with focused unit coverage. These paths have not been exercised against a running application. No local repository runtime was available in this session, so no build, lint, typecheck, automated test execution, browser upload test, or live email-provider test is claimed here.

## Remaining implementation updates (12 December 2026)

### Department lifecycle and historical references
- Departments now use a nullable `archived_at` timestamp. Archiving is a soft-state change; there is no department delete action in the workspace.
- Archive and restore operations are organisation-permission protected and audit logged.
- Archived departments are excluded from the department selector when creating a new election. The server-side branding resolver also rejects an archived department ID during election creation, so a forged/stale client request cannot attach a new election to an archived department.
- Existing elections retain their `department_id` and their saved branding snapshot. The explicit draft-branding refresh path may still resolve the archived department's branding so an existing draft can be maintained without silently rewriting its department reference.
- The migration is `drizzle/0027_department_soft_archive.sql`; the Drizzle journal includes the matching entry.

### Unsaved branding changes
- `ActionForm` now supports an opt-in `warnUnsaved` mode.
- Organisation identity/branding and department logo forms use this mode. A browser before-unload warning is registered after an edit and cleared only after a successful save. Validation or server-action failures retain the dirty state so the user can correct and retry.

### Account and invitation safeguards
- Pending invitation resend now has the current invitation email as its direct share recipient in the organisation workspace.
- System Admin assignment to an inactive organisation is rejected. A Super Admin must activate the organisation before granting a new assignment.
- Organisation-scoped account creation inserts the account and its organisation assignment in one database transaction, preventing an unassigned orphan account if assignment creation fails.
- System Admin and delegated EM/AEM assignment restoration rejects inactive administrator accounts; new System Admin assignment also rejects inactive organisations.
- Pending email correction and resend continue to use server-side role, assignment, and pending-state checks. Invitation token replacement invalidates prior unused setup links. The organisation workspace passes the existing invitation email into the resend share action so a manual email fallback is addressed to the correct recipient.

### Current implementation review notes
- Organisation access checks include active organisation status and active, effective, non-expired assignments. Election access uses the same organisation boundary, so suspending/deactivating an organisation blocks delegated administrators without deleting election records.
- Department IDs are globally unique UUIDs and server-side election creation verifies that the selected department belongs to the selected organisation.
- Department branding is resolved independently for primary and secondary logo slots. Election branding is copied into an election snapshot; later organisation/department branding edits do not rewrite existing election snapshots.
- The pre-test implementation consistency review is complete for the organisation workspace scope described here. Department lifecycle, branding protections, organisation/account assignment guards, invitation handling, and assignment audit visibility are implemented. Automated tests, manual browser testing, lint, typecheck, and final production build remain intentionally deferred until the user approves the testing phase.


### Additional consistency safeguards
- Archived departments are read-only. The workspace hides department rename and logo-edit forms while archived, and the corresponding server actions independently reject stale or manually submitted updates. Restore the department before editing it.
- System Admin invitation creation requires an active organisation and commits the new account plus its organisation assignment in one transaction.
- The System Admin creation and resend paths refresh the organisation workspace after issuing invitations, so pending account state is reflected without a manual navigation refresh.


### Organisation assignment history panel
- The Access & Accounts tab now includes a collapsible organisation access history list for System Admin and EM/AEM assignment and revocation events.
- Each event displays its action, role where available, acting administrator, target account ID, and timestamp.
- Initial System Admin and delegated EM/AEM invitation flows now write explicit assignment audit events in addition to the invitation audit event. The existing audit log is the historical source; `admin_organisation_assignments` remains the current access-state source.
- The workspace currently loads the latest 300 matching assignment events globally and filters them by organisation. Older events remain in the audit log; historical pagination is a future scalability improvement.


## Development database migration and rollout

The department soft-archive change requires migration `0027_department_soft_archive.sql`.

1. Confirm the development deployment/database environment points to the intended development database.
2. Apply the committed Drizzle migrations using `npm run db:migrate` with the development `DATABASE_URL` configured.
3. Do not use `npm run db:push` as a substitute for the committed migration history.
4. Verify the migration runner reports the department `archived_at` column applied before using Archive or Restore in the workspace.
5. Do not apply this migration to production until the development implementation has been reviewed and the production rollout is explicitly approved.

The migration is additive and nullable: existing department rows remain active because their `archived_at` value is null. It does not update or delete election rows. Existing election department references and saved branding snapshots remain intact.

## Final pre-test consistency review

- New department creation keeps the organisation-scoped unique slug constraint. Archiving does not free the old slug for reuse, preventing a new department from silently taking over the identity of a historical department. Restore the original department to reuse that identity.
- The organisation access controls now consider assignment status, effective date, and expiry date when deciding whether the current row represents active access. Server-side authorization remains authoritative.
- Assignment and revocation history is shown from audit events; current access continues to be read from `admin_organisation_assignments`. The history panel is intentionally limited to the latest 300 matching events and is not a replacement for the full audit log.
- The shared branding forms warn before leaving after field edits, uploader changes, and button-driven changes such as removing an uploaded asset. The warning clears after a successful save.
- System Admin and delegated EM/AEM invitations create the account and organisation assignment atomically, write invitation and initial-assignment audit events, and refresh the organisation workspace after invite/resend actions.
- Organisation lifecycle enforcement remains in the shared server-side organisation/election authorization checks. Suspending or deactivating an organisation blocks assigned delegated users without deleting their account assignments, elections, or history.
- No test, lint, typecheck, build, migration execution, or live email/upload validation was run as part of this implementation pass, in accordance with the decision to leave testing until last.


## Organisation-specific administrator roles (2 January 2027)

The organisation assignment is now the authority source for tenant roles. A single administrator account may be assigned different roles in different organisations. The organisation management screen lists eligible customer administrator accounts across organisations and lets an authorised System Admin assign an Election Manager or Assistant Election Manager role within the selected organisation. Only a Super Admin can create, change, or revoke a System Admin assignment.

Server-side authorisation resolves the active, effective, unexpired assignment for the requested organisation and requires the election-level assignment role to match for EM/AEM election access. Platform Staff and Super Admin accounts do not receive tenant authority from organisation assignments. Billing organisation selection and monitoring scopes use the same organisation-specific role boundary.

Migration `0040_organisation_assignment_roles.sql` adds and validates the assignment role column. It is additive and guarded for environments where the column already exists. Existing migration histories across Neon branches are not identical; this migration must be verified against the disposable integration branch and reviewed before any shared or production database migration.

Regression coverage includes different roles across two organisations, platform-staff tenant isolation, assignment effective dates, and election-manager role matching. Deployment remains blocked until the final repair-branch CI run and the integration checklist pass.
