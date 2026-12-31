/**
 * Verifies that concurrent invitation claims are serialized by the database
 * primary key and that only a confirmed-safe failure can be reclaimed.
 * Uses only the disposable TEST_DATABASE_URL configured by CI.
 */
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getDb, rowsOf } from '@/lib/db/client';
import { organisationApplications } from '@/lib/db/schema';

const enabled = process.env.TEST_DATABASE_URL ? describe : describe.skip;
let applicationId: string;
const db = (() => {
  if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  return getDb();
})();

enabled('organisation invitation delivery claims (integration)', () => {
  beforeAll(async () => {
    const [application] = await db.insert(organisationApplications).values({
      reference: `TEST-INVITE-${crypto.randomUUID()}`,
      organisationName: 'Invitation delivery integration test',
      organisationType: 'test',
      country: 'Nigeria',
      state: 'Kano',
      address: 'Test address',
      officialEmail: `official-${crypto.randomUUID()}@example.test`,
      officialPhone: '+2348000000000',
      applicantName: 'Test Applicant',
      applicantTitle: 'Secretary',
      applicantEmail: `applicant-${crypto.randomUUID()}@example.test`,
      applicantPhone: '+2348000000001',
      designatedAdminName: 'Test System Admin',
      designatedAdminEmail: `admin-${crypto.randomUUID()}@example.test`,
      intendedUse: 'Integration test only',
      authorityConfirmed: true,
    }).returning({ id: organisationApplications.id });
    applicationId = application!.id;
  });

  afterAll(async () => {
    if (applicationId) {
      await db.execute(sql`DELETE FROM organisation_application_invitation_deliveries WHERE application_id = ${applicationId}::uuid`);
      await db.delete(organisationApplications).where(sql`id = ${applicationId}::uuid`);
    }
  });

  it('allows only one concurrent claim and reclaims only a safe failure', async () => {
    const firstAttempt = crypto.randomUUID();
    const secondAttempt = crypto.randomUUID();
    const claim = (attemptId: string) => db.execute(sql`
      INSERT INTO organisation_application_invitation_deliveries
        (application_id,status,attempt_id,recipient_email,started_at,updated_at)
      VALUES (${applicationId}::uuid,'sending',${attemptId}::uuid,'admin@example.test',now(),now())
      ON CONFLICT (application_id) DO UPDATE SET
        status='sending', attempt_id=EXCLUDED.attempt_id, recipient_email=EXCLUDED.recipient_email,
        provider=NULL, provider_message_id=NULL, last_error=NULL, started_at=now(), sent_at=NULL, updated_at=now()
      WHERE organisation_application_invitation_deliveries.status='failed'
      RETURNING application_id
    `);

    const concurrent = await Promise.all([claim(firstAttempt), claim(secondAttempt)]);
    const claimedCount = concurrent.reduce((sum, result) => sum + rowsOf(result).length, 0);
    expect(claimedCount).toBe(1);

    await db.execute(sql`
      UPDATE organisation_application_invitation_deliveries SET status='failed'
      WHERE application_id = ${applicationId}::uuid
    `);
    expect(rowsOf(await claim(crypto.randomUUID())).length).toBe(1);

    await db.execute(sql`
      UPDATE organisation_application_invitation_deliveries SET status='unknown'
      WHERE application_id = ${applicationId}::uuid
    `);
    expect(rowsOf(await claim(crypto.randomUUID())).length).toBe(0);

    await db.execute(sql`
      UPDATE organisation_application_invitation_deliveries SET status='sent'
      WHERE application_id = ${applicationId}::uuid
    `);
    expect(rowsOf(await claim(crypto.randomUUID())).length).toBe(0);
  });
});
