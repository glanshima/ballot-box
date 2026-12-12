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

3. **Regression coverage**
   - tests/email-branding.test.ts checks that the organisation name is positioned between two logos in the dual-logo letterhead and that a single-logo letterhead remains centred.

## Important findings and remaining work

This commit set does not claim that the complete organisation-management redesign or every issue reported during manual testing is finished.

- Trace the exact email flow shown in the supplied screenshot and confirm whether it is an election-scoped invitation or an organisation-level administrator setup email. Organisation-level setup invitations currently receive organisation branding data; they do not have a department context unless the account/invitation model explicitly associates the recipient with a department.
- Confirm that each department custom logo URL and path is resolved into the election branding snapshot and that every email template receives that snapshot without substituting organisation logos.
- Department logo overrides alone do not imply department-specific name or contact-detail overrides. Add those only if included in the approved data model.
- Add pending administrator email correction with token invalidation, a new invitation token, delivery feedback, duplicate checks, and audit history.
- Replace native browser password constraint bubbles with application-controlled inline validation while retaining server-side validation.
- Complete the organisation-management workspace UI from the approved prompt, including collapsible cards, tabs, search/filter, department controls, access/account management, archive lifecycle, and bulk legacy-record assignment.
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

The code changes above were committed to development through GitHub. No local repository runtime was available in this session, so no build, lint, typecheck, automated test execution, browser upload test, or live email-provider test is claimed here.