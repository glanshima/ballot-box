# Organisation and Department Branding Implementation

## Decisions

- Organisation branding is the canonical master record: organisation name, address, contact details, website, preferred presentation mode, banner and two logo positions.
- Departments are children of one organisation. Each department can independently inherit, replace, or hide the primary and secondary logo. This allows a department with one logo to retain the organisation's secondary logo, or to use two department logos.
- Elections retain their own branding columns as a resolved snapshot. New elections should copy the organisation/department resolved branding at creation. Updating organisation branding must not silently alter existing elections.
- A deliberate "Refresh from organisation" action may update a draft election snapshot after confirmation. Never refresh an open, closed, or published election automatically.
- A branding mode override must distinguish inheritance from an explicit "none": null/inherit means use the organisation default; "none" means intentionally suppress branding.

## Data model migration

Migration 0026 adds organisation-level branding defaults, the departments table with per-logo inherit/custom/hidden states, and an optional department relation on elections. Existing election branding columns are retained to preserve snapshot behavior and backwards compatibility.

## Administrator invitations

- System Admin creation requires one initial organisation assignment.
- The assignment is written immediately and is auditable; additional organisation assignments remain manageable from the Organisations page.
- Resending a pending invite issues a new random token, deletes every previous unused token for that account, and sends the new token to the original email address. The existing 30-minute expiry and one-time redemption rules remain.
- A resend is permitted only while the account is still invitation_pending. The action is audit logged. Email failure does not restore the old token; the newly generated link is returned for manual delivery.

## Rollout notes

- Apply migration 0026 with the normal Drizzle migration command before deploying code that reads the new columns.
- The current branch adds the data model and administrator assignment/resend workflow. The organisation and department branding editor, department logo upload authorization, department selector on election creation, and automatic snapshot resolver are follow-on UI/action work; do not assume those screens are complete until separately implemented and tested.
