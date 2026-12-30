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
import { sendOrganisationApplicationVerificationEmail, sendOrganisationApplicationEmailCorrectionAuthorisation } from '@/lib/email';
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


const correctionRequestSchema = z.object({
  reference: z.string().trim().toUpperCase().regex(/^BB-ORG-\d{4}-\d{6}$/),
  correctedEmail: z.string().trim().toLowerCase().email().max(254),
}).strict();

export async function requestOrganisationApplicationEmailCorrection(_prev: ActionState, fd: FormData): Promise<ActionState> {
  let diagnosticStage = 'request_started';
  try {
    diagnosticStage = 'read_request_headers';
    const ip = getClientIp(await headers());
    diagnosticStage = 'check_ip_rate_limit';
    if (!await checkLimitClosed('organisationApplicationCorrectionIp', ip)) return { ok: false, error: 'We cannot process another request from this connection right now. Please try again later.' };
    diagnosticStage = 'validate_request';
    const raw = Object.fromEntries(Array.from(fd.entries()).filter(([key]) => !key.startsWith('$ACTION_')));
    const parsed = correctionRequestSchema.safeParse(raw);
    if (!parsed.success) return { ok: false, error: 'Enter a valid application reference and corrected email address.' };
    const { reference: ref, correctedEmail } = parsed.data;
    diagnosticStage = 'check_reference_rate_limit';
    if (!await checkLimitClosed('organisationApplicationCorrectionRef', hashToken(ref))) return { ok: false, error: 'A correction request was recently made for this reference. Please check the applicant contact inbox or contact BallotBox support.' };
    diagnosticStage = 'initialise_database';
    const token = generateToken(), now = new Date(), expires = new Date(now.getTime() + 30 * 60 * 1000), db = getDb();
    diagnosticStage = 'execute_correction_request_sql';
    const result = await db.execute(sql`
      WITH requested AS (
        UPDATE organisation_applications
        SET pending_official_email = ${correctedEmail}, email_correction_token_hash = ${hashToken(token)},
            email_correction_expires_at = ${expires}, updated_at = ${now}
        WHERE reference = ${ref} AND email_verified_at IS NULL AND status = 'pending_review'
          AND lower(applicant_email) <> lower(official_email)
          AND lower(applicant_email) <> ${correctedEmail}
          AND lower(official_email) <> ${correctedEmail}
        RETURNING id, applicant_email, organisation_name, official_email AS previous_official_email
      ), recorded AS (
        INSERT INTO organisation_application_events (application_id, event_type, actor_type, details)
        SELECT id, 'official_email_correction_requested', 'applicant',
          jsonb_build_object('previousOfficialEmail', previous_official_email, 'requestedEmail', ${correctedEmail}::text, 'authorisationSentToApplicantContact', true) FROM requested
        RETURNING application_id
      )
      SELECT r.id, r.applicant_email, r.organisation_name FROM requested r JOIN recorded e ON e.application_id = r.id
    `);
    diagnosticStage = 'read_correction_request_result';
    const [row] = rowsOf<{ id: string; applicant_email: string; organisation_name: string }>(result);
    if (row) {
      diagnosticStage = 'send_applicant_authorisation_email';
      try {
        await sendOrganisationApplicationEmailCorrectionAuthorisation({ to: row.applicant_email, organisationName: row.organisation_name, link: `${appUrl()}/apply/correct-email/confirm?token=${encodeURIComponent(token)}` });
        diagnosticStage = 'record_authorisation_email_sent';
        await db.insert(organisationApplicationEvents).values({ applicationId: row.id, eventType: 'official_email_correction_authorisation_sent', actorType: 'system', details: {} });
      } catch (emailError) {
        console.error('[organisation-application] correction authorisation email failed', {
          stage: diagnosticStage,
          errorName: emailError instanceof Error ? emailError.name : 'UnknownError',
        });
        diagnosticStage = 'record_authorisation_email_failed';
        await db.insert(organisationApplicationEvents).values({ applicationId: row.id, eventType: 'official_email_correction_authorisation_failed', actorType: 'system', details: {} });
      }
    }
    return { ok: true, message: 'If the application is eligible, an authorisation link has been sent to the applicant contact email already recorded on the application. Check that inbox, including spam. If you cannot access it, contact BallotBox support.' };
  } catch (error) {
    const outer = error && typeof error === 'object' ? error as Record<string, unknown> : {};
    const cause = outer.cause && typeof outer.cause === 'object' ? outer.cause as Record<string, unknown> : {};
    const safeString = (value: unknown) => typeof value === 'string' && /^[A-Za-z0-9_.-]{1,120}$/.test(value) ? value : undefined;
    console.error('[organisation-application] email correction request failed', {
      stage: diagnosticStage,
      errorName: error instanceof Error ? error.name : 'UnknownError',
      errorCode: safeString(outer.code) ?? safeString(cause.code),
      causeName: safeString(cause.name),
      severity: safeString(cause.severity),
      constraint: safeString(cause.constraint),
      table: safeString(cause.table),
      column: safeString(cause.column),
      schema: safeString(cause.schema),
    });
    return { ok: false, error: 'We could not process this request right now. Please try again later.' };
  }
}

export async function confirmOrganisationApplicationEmailCorrection(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const token = String(fd.get('token') ?? '');
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return { ok: false, error: 'This authorisation link is invalid.' };
    const ip = getClientIp(await headers());
    if (!await checkLimitClosed('organisationApplicationCorrectionConfirmIp', ip)) return { ok: false, error: 'Too many confirmation attempts. Please try again later.' };
    const now = new Date(), verificationToken = generateToken(), db = getDb();
    const result = await db.execute(sql`
      WITH corrected AS (
        UPDATE organisation_applications
        SET official_email = pending_official_email, pending_official_email = NULL,
            email_correction_token_hash = NULL, email_correction_expires_at = NULL,
            verification_token_hash = ${hashToken(verificationToken)},
            verification_expires_at = ${new Date(now.getTime() + 30 * 60 * 1000)},
            email_verified_at = NULL, updated_at = ${now}
        WHERE email_correction_token_hash = ${hashToken(token)} AND email_correction_expires_at > ${now}
          AND pending_official_email IS NOT NULL AND email_verified_at IS NULL AND status = 'pending_review'
        RETURNING id, official_email, organisation_name
      ), recorded AS (
        INSERT INTO organisation_application_events (application_id, event_type, actor_type, details)
        SELECT id, 'official_email_correction_confirmed', 'applicant',
          jsonb_build_object('correctedEmail', official_email, 'verificationEmailRequired', true) FROM corrected
        RETURNING application_id
      )
      SELECT c.id, c.official_email, c.organisation_name FROM corrected c JOIN recorded e ON e.application_id = c.id
    `);
    const [row] = rowsOf<{ id: string; official_email: string; organisation_name: string }>(result);
    if (!row) return { ok: false, error: 'This authorisation link has expired, has already been used, or the application is no longer eligible. Request a new link or contact BallotBox support.' };
    try {
      await sendOrganisationApplicationVerificationEmail({ to: row.official_email, organisationName: row.organisation_name, link: `${appUrl()}/apply/verify?token=${encodeURIComponent(verificationToken)}` });
      await db.insert(organisationApplicationEvents).values({ applicationId: row.id, eventType: 'verification_email_sent', actorType: 'system', details: { reason: 'official_email_corrected' } });
      return { ok: true, message: 'The official email address has been corrected. A fresh verification link has been sent to the corrected address. The link expires in 30 minutes.' };
    } catch {
      await db.insert(organisationApplicationEvents).values({ applicationId: row.id, eventType: 'verification_email_failed', actorType: 'system', details: { reason: 'official_email_corrected' } });
      return { ok: true, message: 'The official email address has been corrected, but we could not send the new verification email. Please contact BallotBox support and quote your application reference.' };
    }
  } catch (error) {
    console.error('[organisation-application] email correction confirmation failed', error);
    return { ok: false, error: 'We could not complete the correction right now. Please try again later.' };
  }
}
