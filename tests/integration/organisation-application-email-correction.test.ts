/**
 * PostgreSQL integration coverage for the organisation application email-correction
 * state transition. Runs only against CI's disposable TEST_DATABASE_URL.
 */
import { randomInt } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { getDb, rowsOf } from '@/lib/db/client';
import { generateToken, hashToken } from '@/lib/tokens';

const enabled = process.env.TEST_DATABASE_URL ? describe : describe.skip;

enabled('organisation application email correction (integration)', () => {
  it('allows distinct applicant contact emails, keeps the current email until confirmation, then consumes the token once', async () => {
    process.env.DATABASE_URL = process.env.TEST_DATABASE_URL!;
    const db = getDb();
    const suffix = String(randomInt(100000, 1000000));
    const reference = `BB-ORG-2099-${suffix}`;
    const originalEmail = `wrong-${suffix}@example.invalid`;
    const correctedEmail = `correct-${suffix}@example.invalid`;
    const applicantEmail = `applicant-${suffix}@example.invalid`;
    const originalVerificationToken = generateToken();
    const correctionToken = generateToken();
    const replacementVerificationToken = generateToken();
    const now = new Date();

    await db.execute(sql`
      INSERT INTO organisation_applications (
        reference, organisation_name, organisation_type, country, state, address,
        official_email, official_phone, applicant_name, applicant_title, applicant_email,
        applicant_phone, designated_admin_name, designated_admin_email, intended_use,
        authority_confirmed, verification_token_hash, verification_expires_at
      ) VALUES (
        ${reference}, 'Correction integration test', 'association', 'Nigeria', 'Kano', 'Test address',
        ${originalEmail}, '+2348000000000', 'Test Applicant', 'Secretary', ${applicantEmail},
        '+2348000000001', 'Test Administrator', ${applicantEmail}, 'Integration test only',
        true, ${hashToken(originalVerificationToken)}, ${new Date(now.getTime() + 30 * 60 * 1000)}
      )
    `);

    const request = await db.execute(sql`
      WITH requested AS (
        UPDATE organisation_applications
        SET pending_official_email = ${correctedEmail},
            email_correction_token_hash = ${hashToken(correctionToken)},
            email_correction_expires_at = ${new Date(now.getTime() + 30 * 60 * 1000)}
        WHERE reference = ${reference}
          AND email_verified_at IS NULL
          AND status = 'pending_review'
          AND lower(official_email) <> ${correctedEmail}
        RETURNING id, official_email, verification_token_hash
      ), recorded AS (
        INSERT INTO organisation_application_events (application_id, event_type, actor_type, details)
        SELECT id, 'official_email_correction_requested', 'applicant',
          jsonb_build_object(
            'previousOfficialEmail', official_email,
            'requestedEmail', ${correctedEmail}::text,
            'authorisationSentToApplicantContact', true
          )
        FROM requested
        RETURNING application_id
      )
      SELECT r.official_email, r.verification_token_hash
      FROM requested r JOIN recorded e ON e.application_id = r.id
    `);
    const [requested] = rowsOf<{ official_email: string; verification_token_hash: string }>(request);
    expect(requested?.official_email).toBe(originalEmail);
    expect(requested?.verification_token_hash).toBe(hashToken(originalVerificationToken));

    const audit = await db.execute(sql`
      SELECT details->>'previousOfficialEmail' AS previous_email,
             details->>'requestedEmail' AS requested_email,
             details->>'authorisationSentToApplicantContact' AS contact_authorisation
      FROM organisation_application_events
      WHERE application_id = (
        SELECT id FROM organisation_applications WHERE reference = ${reference}
      )
        AND event_type = 'official_email_correction_requested'
    `);
    const [auditEvent] = rowsOf<{ previous_email: string; requested_email: string; contact_authorisation: string }>(audit);
    expect(auditEvent?.previous_email).toBe(originalEmail);
    expect(auditEvent?.requested_email).toBe(correctedEmail);
    expect(auditEvent?.contact_authorisation).toBe('true');

    const independentContact = await db.execute(sql`
      SELECT lower(applicant_email) <> lower(${correctedEmail}) AS is_independent
      FROM organisation_applications WHERE reference = ${reference}
    `);
    expect(rowsOf<{ is_independent: boolean }>(independentContact)[0]?.is_independent).toBe(true);

    const confirmed = await db.execute(sql`
      WITH corrected AS (
        UPDATE organisation_applications
        SET official_email = pending_official_email,
            pending_official_email = NULL,
            email_correction_token_hash = NULL,
            email_correction_expires_at = NULL,
            verification_token_hash = ${hashToken(replacementVerificationToken)},
            verification_expires_at = ${new Date(now.getTime() + 30 * 60 * 1000)},
            email_verified_at = NULL,
            updated_at = ${now}
        WHERE email_correction_token_hash = ${hashToken(correctionToken)}
          AND email_correction_expires_at > ${now}
          AND pending_official_email IS NOT NULL
          AND email_verified_at IS NULL
          AND status = 'pending_review'
        RETURNING official_email, verification_token_hash
      )
      SELECT * FROM corrected
    `);
    const [result] = rowsOf<{ official_email: string; verification_token_hash: string }>(confirmed);
    expect(result?.official_email).toBe(correctedEmail);
    expect(result?.verification_token_hash).toBe(hashToken(replacementVerificationToken));

    const replay = await db.execute(sql`
      UPDATE organisation_applications
      SET official_email = pending_official_email
      WHERE email_correction_token_hash = ${hashToken(correctionToken)}
      RETURNING id
    `);
    expect(rowsOf(replay)).toHaveLength(0);

    const verifiedGuard = await db.execute(sql`
      UPDATE organisation_applications
      SET pending_official_email = ${originalEmail},
          email_correction_token_hash = ${hashToken(generateToken())},
          email_correction_expires_at = ${new Date(now.getTime() + 30 * 60 * 1000)}
      WHERE reference = ${reference} AND email_verified_at IS NULL
      RETURNING id
    `);
    expect(rowsOf(verifiedGuard)).toHaveLength(1);
    await db.execute(sql`UPDATE organisation_applications SET email_verified_at = ${now} WHERE reference = ${reference}`);
    const afterVerification = await db.execute(sql`
      UPDATE organisation_applications
      SET official_email = pending_official_email
      WHERE reference = ${reference} AND email_verified_at IS NULL
      RETURNING id
    `);
    expect(rowsOf(afterVerification)).toHaveLength(0);
  });

  it('allows the applicant contact and corrected official email to be the same address', async () => {
    process.env.DATABASE_URL = process.env.TEST_DATABASE_URL!;
    const db = getDb();
    const suffix = String(randomInt(100000, 1000000));
    const reference = `BB-ORG-2099-${suffix}`;
    const originalEmail = `mistyped-${suffix}@example.invalid`;
    const sharedEmail = `contact-${suffix}@example.invalid`;
    const correctionToken = generateToken();
    const now = new Date();

    await db.execute(sql`
      INSERT INTO organisation_applications (
        reference, organisation_name, organisation_type, country, state, address,
        official_email, official_phone, applicant_name, applicant_title, applicant_email,
        applicant_phone, designated_admin_name, designated_admin_email, intended_use,
        authority_confirmed
      ) VALUES (
        ${reference}, 'Shared email correction test', 'association', 'Nigeria', 'Kano', 'Test address',
        ${originalEmail}, '+2348000000000', 'Test Applicant', 'Secretary', ${sharedEmail},
        '+2348000000001', 'Test Administrator', ${sharedEmail}, 'Integration test only', true
      )
    `);

    const requested = await db.execute(sql`
      WITH changed AS (
        UPDATE organisation_applications
        SET pending_official_email = ${sharedEmail},
            email_correction_token_hash = ${hashToken(correctionToken)},
            email_correction_expires_at = ${new Date(now.getTime() + 30 * 60 * 1000)}
        WHERE reference = ${reference}
          AND email_verified_at IS NULL
          AND status = 'pending_review'
          AND lower(official_email) <> ${sharedEmail}
        RETURNING id, applicant_email, pending_official_email
      ), recorded AS (
        INSERT INTO organisation_application_events (application_id, event_type, actor_type, details)
        SELECT id, 'official_email_correction_requested', 'applicant',
          jsonb_build_object(
            'authorisationSentToApplicantContact', true,
            'applicantContactMatchesRequestedEmail', lower(applicant_email) = ${sharedEmail}
          )
        FROM changed
        RETURNING application_id
      )
      SELECT c.applicant_email, c.pending_official_email
      FROM changed c JOIN recorded e ON e.application_id = c.id
    `);
    const [row] = rowsOf<{ applicant_email: string; pending_official_email: string }>(requested);
    expect(row?.applicant_email).toBe(sharedEmail);
    expect(row?.pending_official_email).toBe(sharedEmail);

    const audit = await db.execute(sql`
      SELECT details->>'applicantContactMatchesRequestedEmail' AS same_address
      FROM organisation_application_events
      WHERE application_id = (SELECT id FROM organisation_applications WHERE reference = ${reference})
        AND event_type = 'official_email_correction_requested'
    `);
    expect(rowsOf<{ same_address: string }>(audit)[0]?.same_address).toBe('true');
  });
});
