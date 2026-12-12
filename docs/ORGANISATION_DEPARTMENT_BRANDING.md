# Organisation and Department Branding Implementation

## Decisions implemented

- Organisation branding is the canonical source for organisation name, address, contact details, website, default presentation mode, banner, and two logo slots.
- Departments belong to one organisation. Each department logo slot independently supports **inherit**, **custom**, or **hidden**. A department can therefore use its own primary logo while retaining the organisation's secondary logo.
- New elections copy the resolved organisation and department branding into the existing election branding columns. This is a snapshot: later organisation changes do not silently change existing elections.
- An authorised organisation branding manager can deliberately refresh the branding snapshot of a draft election. Open, closed, and published elections cannot be refreshed through this action.
- Explicit no-branding is distinct from inheritance: an organisation default of `none` suppresses branding; a department's `inherit` setting means use that organisation's logo slot.
- Organisation and department branding uploads use the existing Vercel Blob upload service, with target-specific paths and server-side organisation permission checks.

## Administrator management

- System Admin creation requires one initial organisation assignment. Additional assignments can be made later on the Organisations page.
- Pending Election Manager and Assistant Election Manager invitations can be resent from the relevant organisation card. The Super Admin can resend pending administrator invitations from the Admins page.
- Resending issues a fresh random token and invalidates all previous unused tokens for that account. The new link retains the existing 30-minute expiry and single-use redemption behavior. Email delivery failure does not reinstate the old link; the new link is returned for manual delivery.
- Resend is restricted to pending accounts. Organisation-scoped users can only resend EM/AEM invitations within organisations they are authorised to manage.

## Migration and rollout

- Migration `0026_organisation_department_branding.sql` adds organisation branding defaults, the departments table, and the optional department relation on elections. It also stores blob paths so existing uploads can be retained safely when an administrator edits only contact details.
- Apply migration 0026 before deploying code that reads the new columns: `npm run db:migrate`.
- Existing election branding columns remain intact. Existing elections are not automatically rebranded.
- Legacy organisation logos with no stored blob path are preserved when the branding form is saved without replacing or explicitly removing them. New uploads record their path.

## Verification still required

- Run `npm ci`, `npm run typecheck`, `npm run lint`, `npm run test:unit`, and `npm run build`.
- Run the migration against a disposable Neon branch, then test organisation and department logo upload, inheritance, hiding, replacement, election snapshot creation, draft refresh, and pending invitation resend.
- The repository CI workflow currently runs on `main` pushes and pull requests. A direct push to `development` does not by itself prove the CI suite passed.
