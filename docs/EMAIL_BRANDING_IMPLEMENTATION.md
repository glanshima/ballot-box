# Email Branding and Sender Identity Implementation

**Branch:** `development`  
**Scope:** Election email branding, shared HTML email presentation, and sender identity  
**Status:** Code changes committed; local build, type-check, automated test run, and live-provider verification remain outstanding.

## 1. Agreed presentation requirements

The implementation supports the four approved election email branding presentations:

1. **No election branding** — the email uses the standard Ballot Box message layout without election logo, banner, or organisation identity.
2. **Banner** — a responsive banner image appears above the email content.
3. **Logo branding** — the selected left, right, or both-logo arrangement is respected. A missing selected logo is not silently replaced with a different logo.
4. **Letterhead** — one logo is centered at the top, followed by the organisation name, address, phone, email, and website (when provided), all centered, and a divider below the identity block.

The email body uses a shared table-based layout with consistent spacing, typography, background, and an automated-message footer. Invitation and public-results messages use clear call-to-action links styled as email-safe buttons. Plain-text message bodies retain the actual URLs.

## 2. Branding renderer changes

File: `lib/email-branding.ts`

- `brandingMode: 'none'` is authoritative. Saved logo, banner, or organisation fields no longer cause branding to appear when the mode is disabled.
- The `logos` mode respects the configured `left`, `right`, or `both` layout. It does not fall back to an unselected logo.
- The `letterhead` mode renders a centered logo above centered organisation details.
- Logo dimensions are constrained using maximum width and height while preserving intrinsic proportions.
- Banner images are responsive and constrained in height.
- Organisation details are escaped before HTML rendering.
- Only HTTP and HTTPS URLs are accepted for image sources, websites, and CTA destinations.
- Shared helpers provide a consistent email shell and accessible CTA markup.

## 3. Sender identity (From)

Files:
- `lib/messaging/email-sender.ts`
- `lib/messaging/types.ts`
- `lib/messaging/providers/resend.ts`
- `lib/messaging/providers/brevo.ts`
- `lib/messaging/outbox.ts`
- `lib/email.ts`
- `lib/env.ts`
- `.env.example`

The sender mailbox remains the configured, provider-verified `EMAIL_FROM` address. The display name is now normalized consistently for both Resend and Brevo.

Configuration:

- `EMAIL_FROM` accepts either `no-reply@example.com` or `Ballot Box <no-reply@example.com>`.
- Optional `EMAIL_FROM_NAME` overrides the display name embedded in `EMAIL_FROM`.
- If no display name is configured, the embedded name is used; otherwise the fallback is `Ballot Box`.
- Election notification messages use the election organisation name as the display name, followed by `via Ballot Box`, when election branding is enabled and an organisation name exists.
- The sender mailbox itself is never replaced by an organisation-supplied email address. This avoids using an unverified sender address and keeps domain authentication aligned with the configured provider account.
- Password-reset email remains a platform/account email and does not inherit election branding or an election-specific sender name.

Example:

```env
EMAIL_PROVIDER=resend
RESEND_API_KEY=your_provider_key
EMAIL_FROM="Ballot Box <no-reply@your-verified-domain.example>"
# Optional platform-wide override:
EMAIL_FROM_NAME=
```

The organisation-specific display name is selected at send time for election emails. It does not require a separate provider account or a separate verified sender mailbox per organisation.

## 4. Email templates updated

- Shared outbox templates now use the common email shell.
- Invitation and reminder emails use a clear voting-link CTA.
- Public results notifications use a results CTA only when results are public.
- Private results notifications do not expose a results CTA.
- Direct invitation, nomination consent, and nomination OTP emails use the shared shell and CTA where appropriate.
- Password reset remains intentionally unbranded and keeps its existing account-level identity.

SMS and WhatsApp message content and delivery behavior are not changed by the HTML email presentation work.

## 5. Regression tests added

File: `tests/email-branding.test.ts`

Coverage includes:

- Branding mode `none` suppresses stale branding fields.
- Right-only logo selection does not fall back to the left logo.
- Letterhead logo, organisation name, address, and contact details render in the expected centered order.
- Unsafe image and CTA URLs are rejected.
- The shared shell has a responsive table layout and standard footer.
- Sender mailbox/display-name parsing, override behavior, and invalid input rejection.
- Invitation CTA and plain-text URL preservation.
- Public versus private results CTA behavior.

## 6. Deployment configuration and rollout

1. Review the configured `EMAIL_FROM` value and confirm its mailbox/domain is verified with the selected provider.
2. Set `EMAIL_FROM_NAME` only if a platform-wide display-name override is desired. Leave it blank to use the display name already embedded in `EMAIL_FROM`, or the Ballot Box fallback.
3. Deploy the `development` branch to a preview environment.
4. Send test emails through the configured provider and inspect the actual inbox sender display name and Reply-To behavior.
5. Verify all four branding modes using test elections with one logo, two logos, incomplete optional details, and long organisation names.
6. Inspect rendering in Gmail web/mobile and Outlook. Confirm images-disabled and plain-text fallbacks remain readable.
7. Only promote the branch after the repository checks and provider smoke tests pass.


## 8. Direct administrator setup email and branded sharing

The administrator creation flows now send the one-time setup link directly to the email address entered for the new account:

- System Admin creation on the Super Admin Admins page.
- Election Manager and Assistant Election Manager provisioning through the organisation account action.

The setup email uses the shared Ballot Box HTML shell and a clear **Set up my account** button. The one-time link remains single-use and expires after 30 minutes. Account creation is not rolled back if email delivery fails; the creator receives an explicit delivery-failure message and the generated link remains available for copy/share fallback. Audit metadata records whether the direct email was sent. The setup link is not placed in logs.

The Admins page primary action now reads **Create admin & send setup link**. Existing copy/share/WhatsApp/SMS/email fallback actions remain available after the link is created.

For public election sharing, the share-links API now builds share text from the election's saved branding configuration:

- When branding is enabled, it includes the organisation name and available address, phone, email, and website.
- When branding mode is `none`, it does not inject stale organisation details and uses the Ballot Box identity.
- Election title, description, share category label, and destination URL remain included.
- Runoff invitation share text also uses the election's organisation identity and available contact details.
- The same text is passed to the native Share sheet and WhatsApp. Email/SMS fallback content can include the organisation sign-off.

**Important platform limitation:** the browser's native Share sheet accepts text and URLs; it does not reliably accept a fully designed HTML email or a set of logo/banner assets. Therefore, this implementation brands native shares through their message text. The full logo/banner/letterhead visual is applied to email HTML. If the product should share a branded visual card in WhatsApp/social apps, that should be a separate generated PNG/share-card feature, not an assumption about native share support.

## 9. Verification status and limitations

The repository files and changes were committed to `development`. Regression tests were added, but this implementation session did not execute the local npm scripts or send live email through Resend/Brevo. Do not treat the changes as build-verified or provider-verified until the following pass in a local checkout or CI:

```bash
npm run typecheck
npm run lint
npm run test:unit
npm run build
```

Then run `npm run email:test -- recipient@example.com` with a verified sender configuration and inspect the received email headers and rendering.

No database migration is required. No election, voter, ballot, voting, or results behavior is intentionally changed.
