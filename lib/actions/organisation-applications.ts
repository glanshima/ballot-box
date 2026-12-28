'use server';

import { randomInt, randomUUID } from 'node:crypto';
import { headers } from 'next/headers';
import { redirect, unstable_rethrow } from 'next/navigation';
import { eq, ilike, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { getDb, rowsOf } from '@/lib/db/client';
import { organisationApplications, organisationApplicationEvents, organisations } from '@/lib/db/schema';
import { generateToken, hashToken } from '@/lib/tokens';
import { checkLimitClosed, getClientIp } from '@/lib/ratelimit';
import { appUrl } from '@/lib/env';
import { sendOrganisationApplicationVerificationEmail } from '@/lib/email';
import type { ActionState } from '@/lib/action-utils';

const schema = z.object({
  organisationName: z.string().trim().min(2).max(160),
  organisationType: z.string().trim().min(2).max(100),
  country: z.string().trim().min(2).max(100),
  state: z.string().trim().min(2).max(100),
  address: z.string().trim().min(5).max(300),
  officialEmail: z.string().trim().toLowerCase().email().max(254),
  officialPhone: z.string().trim().min(7).max(40),
  website: z.preprocess(v => v === '' ? undefined : v, z.string().trim().url().max(200).optional()),
  applicantName: z.string().trim().min(2).max(120),
  applicantTitle: z.string().trim().min(2).max(100),
  applicantEmail: z.string().trim().toLowerCase().email().max(254),
  applicantPhone: z.string().trim().min(7).max(40),
  designatedAdminName: z.string().trim().min(2).max(120),
  designatedAdminEmail: z.string().trim().toLowerCase().email().max(254),
  intendedUse: z.string().trim().min(20).max(2000),
  authorityConfirmed: z.literal('on'),
  websiteTrap: z.string().max(0).optional(),
}).strict();

const normalise = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
const reference = () => `BB-ORG-${new Date().getUTCFullYear()}-${randomInt(100000, 1000000)}`;
const websiteHost = (value: string | null | undefined) => { try { return value ? new URL(value).hostname.replace(/^www\./, '').toLowerCase() : null; } catch { return null; } };

export async function submitOrganisationApplication(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const h = await headers();
    const ip = getClientIp(h);
    if (!await checkLimitClosed('organisationApplicationIp', ip)) {
      return { ok: false, error: 'We cannot accept another application from this connection right now. Please try again later.' };
    }
    const raw = Object.fromEntries(Array.from(fd.entries()).filter(([key]) => !key.startsWith('$ACTION_')));
    const parsed = schema.safeParse(raw);
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Check the application details and try again.' };
    const v = parsed.data;
    if (v.websiteTrap) return { ok: false, error: 'The application could not be accepted. Please review the form and try again.' };
    if (!await checkLimitClosed('organisationApplicationEmail', hashToken(v.officialEmail))) {
      return { ok: false, error: 'An application was recently submitted using this official email. Please check that inbox or contact BallotBox support.' };
    }
    const db = getDb();
    const phoneDigits = v.officialPhone.replace(/\D/g, '');
    const websiteDomain = v.website ? new URL(v.website).hostname.replace(/^www\./, '').toLowerCase() : null;
    const possible = await db.select({ id: organisationApplications.id, organisationName: organisationApplications.organisationName, officialEmail: organisationApplications.officialEmail, officialPhone: organisationApplications.officialPhone, website: organisationApplications.website })
      .from(organisationApplications)
      .where(or(
        ilike(organisationApplications.organisationName, normalise(v.organisationName)),
        eq(organisationApplications.officialEmail, v.officialEmail),
        sql`regexp_replace(coalesce(${organisationApplications.officialPhone}, ''), '[^0-9]', '', 'g') = ${phoneDigits}`,
        ...(websiteDomain ? [ilike(organisationApplications.website, `%${websiteDomain}%`)] : []),
      )).limit(10);
    const matches = possible.filter(x => normalise(x.organisationName) === normalise(v.organisationName) || x.officialEmail.toLowerCase() === v.officialEmail || x.officialPhone.replace(/\D/g, '') === v.officialPhone.replace(/\D/g, '') || (!!websiteDomain && websiteHost(x.website) === websiteDomain));
    const existingOrganisations = await db.select({
      name: organisations.name, email: organisations.contactEmail, phone: organisations.contactPhone, website: organisations.brandingWebsite,
    }).from(organisations).where(or(
      ilike(organisations.name, normalise(v.organisationName)),
      eq(organisations.contactEmail, v.officialEmail),
      sql`regexp_replace(coalesce(${organisations.contactPhone}, ''), '[^0-9]', '', 'g') = ${phoneDigits}`,
      ...(websiteDomain ? [ilike(organisations.brandingWebsite, `%${websiteDomain}%`)] : []),
    )).limit(10);
    const duplicateFields = matches.flatMap(x => [
      normalise(x.organisationName) === normalise(v.organisationName) ? 'organisation name' : null,
      x.officialEmail.toLowerCase() === v.officialEmail ? 'official email' : null,
      x.officialPhone.replace(/\D/g, '') === v.officialPhone.replace(/\D/g, '') ? 'contact phone' : null,
      (!!websiteDomain && websiteHost(x.website) === websiteDomain) ? 'website domain' : null,
    ].filter((x): x is string => !!x));
    const existingDuplicateFields = existingOrganisations.flatMap(x => [
      normalise(x.name) === normalise(v.organisationName) ? 'existing organisation name' : null,
      !!x.email && x.email.toLowerCase() === v.officialEmail ? 'existing official email' : null,
      !!x.phone && x.phone.replace(/\D/g, '') === v.officialPhone.replace(/\D/g, '') ? 'existing contact phone' : null,
      !!websiteDomain && websiteHost(x.website) === websiteDomain ? 'existing website domain' : null,
    ].filter((x): x is string => !!x));
    const id = randomUUID();
    const ref = reference();
    const token = generateToken();
    const expires = new Date(Date.now() + 30 * 60 * 1000);
    await db.batch([
      db.insert(organisationApplications).values({
        id, reference: ref, organisationName: v.organisationName, organisationType: v.organisationType,
        country: v.country, state: v.state, address: v.address, officialEmail: v.officialEmail,
        officialPhone: v.officialPhone, website: v.website ?? null, applicantName: v.applicantName,
        applicantTitle: v.applicantTitle, applicantEmail: v.applicantEmail, applicantPhone: v.applicantPhone,
        designatedAdminName: v.designatedAdminName, designatedAdminEmail: v.designatedAdminEmail,
        intendedUse: v.intendedUse, authorityConfirmed: true, verificationTokenHash: hashToken(token),
        verificationExpiresAt: expires, potentialDuplicate: matches.length > 0 || existingOrganisations.length > 0,
        duplicateMatchSummary: Array.from(new Set([...duplicateFields, ...existingDuplicateFields])),
      }),
      db.insert(organisationApplicationEvents).values({
        applicationId: id, eventType: 'application_submitted', actorType: 'applicant',
        actorEmail: v.applicantEmail, details: { reference: ref, emailVerificationRequired: true, potentialDuplicate: matches.length > 0 || existingOrganisations.length > 0 },
      }),
    ]);
    const link = `${appUrl()}/apply/verify?token=${encodeURIComponent(token)}`;
    try {
      await sendOrganisationApplicationVerificationEmail({ to: v.officialEmail, organisationName: v.organisationName, link });
      await db.insert(organisationApplicationEvents).values({ applicationId: id, eventType: 'verification_email_sent', actorType: 'system', details: {} });
    } catch {
      await db.insert(organisationApplicationEvents).values({ applicationId: id, eventType: 'verification_email_failed', actorType: 'system', details: {} });
      return { ok: true, message: `Your application has been received. Reference: ${ref}. We could not send the verification email just now. Please contact BallotBox support and quote this reference; do not submit another application.` };
    }
    return { ok: true, message: `Application received. Your reference is ${ref}. Please check the organisation's official email inbox and verify it within 30 minutes. No organisation or administrator account has been created.` };
  } catch (error) {
    console.error('[organisation-application] submission failed', error);
    return { ok: false, error: 'We could not submit the application. Please try again later or contact BallotBox support.' };
  }
}

/** Explicit confirmation prevents email security scanners from consuming verification links on GET. */
export async function confirmOrganisationApplicationEmail(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const token = String(fd.get('token') ?? '');
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return { ok: false, error: 'This verification link is invalid.' };
    const ip = getClientIp(await headers());
    if (!await checkLimitClosed('organisationApplicationVerifyIp', ip)) {
      return { ok: false, error: 'Too many verification attempts. Please try again later.' };
    }
    const now = new Date();
    const accessToken = generateToken();
    const db = getDb();
    // Keep token consumption and its audit event in one PostgreSQL statement.
    // If the event insert fails, the verification update is rolled back as well.
    const result = await db.execute(sql`
      WITH verified AS (
        UPDATE organisation_applications
        SET email_verified_at = ${now},
            verification_token_hash = NULL,
            verification_expires_at = NULL,
            applicant_access_token_hash = ${hashToken(accessToken)},
            applicant_access_expires_at = ${new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000)}
        WHERE verification_token_hash = ${hashToken(token)}
          AND verification_expires_at > ${now}
          AND email_verified_at IS NULL
        RETURNING id
      ),
      recorded AS (
        INSERT INTO organisation_application_events (application_id, event_type, actor_type, details)
        SELECT id, 'official_email_verified', 'applicant', '{}'::jsonb
        FROM verified
        RETURNING application_id
      )
      SELECT application_id FROM recorded
    `);
    const [application] = rowsOf<{ application_id: string }>(result);
    if (!application) return { ok: false, error: 'This verification link has expired or has already been used. If you have already verified, check your application status link.' };
    redirect(`/apply/status?access=${encodeURIComponent(accessToken)}`);
  } catch (error) {
    // Preserve Next.js redirect and other framework control-flow exceptions.
    unstable_rethrow(error);
    console.error('[organisation-application] email verification failed', error);
    return { ok: false, error: 'We could not verify this email right now. Please try again later.' };
  }
}
