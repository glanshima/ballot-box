'use server';

import { revalidatePath } from 'next/cache';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { getDb, rowsOf } from '@/lib/db/client';
import { requireSuperAction } from '@/lib/authz';
import { generateToken, hashToken } from '@/lib/tokens';
import { sendOrganisationApplicationVerificationEmail } from '@/lib/email';
import type { ActionState } from '@/lib/action-utils';

const idSchema = z.string().uuid();
const noteSchema = z.string().trim().min(5, 'Enter a review note of at least 5 characters.').max(2000);

export async function reviewOrganisationApplication(
  applicationId: string,
  nextStatus: 'clarification_requested' | 'rejected',
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const actor = await requireSuperAction();
    if (!idSchema.safeParse(applicationId).success || !['clarification_requested', 'rejected'].includes(nextStatus)) {
      return { ok: false, error: 'Invalid application review request.' };
    }
    const parsed = noteSchema.safeParse(String(formData.get('reviewNote') ?? ''));
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Enter a review note.' };
    const now = new Date();
    const result = await getDb().execute(sql`
      WITH changed AS (
        UPDATE organisation_applications
        SET status = ${nextStatus}, decision_reason = ${parsed.data},
            reviewed_at = ${now}, reviewed_by_admin_id = ${actor.id}::uuid, updated_at = ${now}
        WHERE id = ${applicationId}::uuid
          AND status IN ('pending_review', 'clarification_requested')
          AND provisioned_organisation_id IS NULL
        RETURNING id, reference
      ), recorded AS (
        INSERT INTO organisation_application_events (application_id, event_type, actor_type, actor_email, details)
        SELECT id, ${nextStatus}, 'administrator', ${actor.email},
          jsonb_build_object('note', ${parsed.data}::text)
        FROM changed
        RETURNING application_id
      )
      SELECT changed.reference FROM changed JOIN recorded ON recorded.application_id = changed.id
    `);
    const [row] = rowsOf<{ reference: string }>(result);
    if (!row) return { ok: false, error: 'The application was not found or is no longer eligible for this review action. Refresh the page and check its current status.' };
    revalidatePath('/admin/organisation-applications');
    return { ok: true, message: nextStatus === 'rejected' ? 'Application rejected and the decision recorded.' : 'Clarification requested and the review history updated.' };
  } catch (error) {
    console.error('[organisation-application] administrator review failed', error);
    return { ok: false, error: 'We could not save this review decision. Please try again.' };
  }
}

/** Reissues the official-email verification link. A new token invalidates the previous unused link. */
export async function resendOrganisationApplicationVerification(
  applicationId: string,
  _previous: ActionState,
  _formData: FormData,
): Promise<ActionState> {
  try {
    const actor = await requireSuperAction();
    if (!idSchema.safeParse(applicationId).success) return { ok: false, error: 'Invalid application.' };
    const token = generateToken();
    const now = new Date();
    const expires = new Date(now.getTime() + 30 * 60 * 1000);
    const result = await getDb().execute(sql`
      WITH changed AS (
        UPDATE organisation_applications
        SET verification_token_hash = ${hashToken(token)},
            verification_expires_at = ${expires}, updated_at = ${now}
        WHERE id = ${applicationId}::uuid
          AND email_verified_at IS NULL
          AND status IN ('pending_review', 'clarification_requested')
        RETURNING id, reference, official_email, organisation_name
      ), recorded AS (
        INSERT INTO organisation_application_events (application_id, event_type, actor_type, actor_email, details)
        SELECT id, 'verification_email_resent', 'administrator', ${actor.email},
          jsonb_build_object('expiresAt', ${expires.toISOString()}::text)
        FROM changed
        RETURNING application_id
      )
      SELECT c.reference, c.official_email, c.organisation_name
      FROM changed c JOIN recorded e ON e.application_id = c.id
    `);
    const [row] = rowsOf<{ reference: string; official_email: string; organisation_name: string }>(result);
    if (!row) return { ok: false, error: 'This application is already verified or is not eligible for another verification email.' };
    try {
      const { appUrl } = await import('@/lib/env');
      await sendOrganisationApplicationVerificationEmail({
        to: row.official_email,
        organisationName: row.organisation_name,
        link: `${appUrl()}/apply/verify?token=${encodeURIComponent(token)}`,
      });
      await getDb().insert((await import('@/lib/db/schema')).organisationApplicationEvents).values({
        applicationId, eventType: 'verification_email_sent', actorType: 'system',
        details: { reason: 'administrator_resend' },
      });
      revalidatePath('/admin/organisation-applications');
      return { ok: true, message: `A fresh verification email was sent to ${row.official_email}. The new link expires in 30 minutes; earlier unused links are invalidated.` };
    } catch (error) {
      await getDb().insert((await import('@/lib/db/schema')).organisationApplicationEvents).values({
        applicationId, eventType: 'verification_email_failed', actorType: 'system',
        details: { reason: 'administrator_resend' },
      });
      console.error('[organisation-application] verification resend failed', error);
      revalidatePath('/admin/organisation-applications');
      return { ok: false, error: 'A new link was created, but email delivery failed. The previous unused verification link is no longer valid.' };
    }
  } catch (error) {
    console.error('[organisation-application] verification resend action failed', error);
    return { ok: false, error: 'We could not resend the verification email. Please try again.' };
  }
}
