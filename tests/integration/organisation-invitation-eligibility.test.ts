/**
 * Exercises the exact Stage 8 eligibility predicate against disposable Neon.
 * No email provider is called. All fixtures are created and removed in TEST_DATABASE_URL.
 */
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getDb, rowsOf } from '@/lib/db/client';
import { issuePasswordToken } from '@/lib/password-tokens';

const enabled = process.env.TEST_DATABASE_URL ? describe : describe.skip;
let db: ReturnType<typeof getDb>;
let applicationId = '';
let adminId = '';
let organisationId = '';

enabled('organisation setup invitation eligibility (integration)', () => {
  beforeAll(async () => {
    process.env.DATABASE_URL = process.env.TEST_DATABASE_URL!;
    db = getDb();
    const email = `stage8-${crypto.randomUUID()}@example.test`;
    const admin = rowsOf<{ id: string }>(await db.execute(sql`
      INSERT INTO admins (email,name,password_hash,role,account_status,is_active)
      VALUES (${email},'Stage 8 Test Admin','test-only-hash','system_admin','invitation_pending',true)
      RETURNING id
    `));
    adminId = admin[0]!.id;
    const org = rowsOf<{ id: string }>(await db.execute(sql`
      INSERT INTO organisations (name,slug,status,settings)
      VALUES ('Stage 8 integration fixture',${`stage8-${crypto.randomUUID()}`},'active',
        '{"onboarding":{"stage":"pre_payment","fullAccessEnabled":false}}'::jsonb)
      RETURNING id
    `));
    organisationId = org[0]!.id;
    await db.execute(sql`
      INSERT INTO admin_organisation_assignments (admin_id,organisation_id,status)
      VALUES (${adminId}::uuid,${organisationId}::uuid,'active')
    `);
    const app = rowsOf<{ id: string }>(await db.execute(sql`
      INSERT INTO organisation_applications (
        reference,organisation_name,organisation_type,country,state,address,official_email,official_phone,
        applicant_name,applicant_title,applicant_email,applicant_phone,designated_admin_name,
        designated_admin_email,intended_use,authority_confirmed,status,provisioned_organisation_id
      ) VALUES (
        ${`TEST-STAGE8-${crypto.randomUUID()}`},'Stage 8 integration fixture','test','Nigeria','Kano',
        'Test address',${email},'+2348000000000','Applicant','Secretary',${`applicant-${crypto.randomUUID()}@example.test`},
        '+2348000000001','Stage 8 Test Admin',${email},'Integration only',true,'approved',${organisationId}::uuid
      ) RETURNING id
    `));
    applicationId = app[0]!.id;
  });

  afterAll(async () => {
    if (!db) return;
    if (applicationId) {
      await db.execute(sql`DELETE FROM organisation_application_invitation_deliveries WHERE application_id=${applicationId}::uuid`);
      // These immutable event rows belong only to this disposable test fixture.
      // Remove them before the parent application because their FK is RESTRICT.
      await db.execute(sql`DELETE FROM organisation_application_events WHERE application_id=${applicationId}::uuid`);
      await db.execute(sql`DELETE FROM organisation_applications WHERE id=${applicationId}::uuid`);
    }
    if (adminId && organisationId) {
      await db.execute(sql`DELETE FROM admin_organisation_assignments WHERE admin_id=${adminId}::uuid AND organisation_id=${organisationId}::uuid`);
    }
    if (organisationId) {
      // The organisation-insert trigger may create a default entitlement.
      // Remove only this disposable fixture's entitlement before its parent row.
      await db.execute(sql`DELETE FROM election_entitlements WHERE organisation_id=${organisationId}::uuid`);
      await db.execute(sql`DELETE FROM organisations WHERE id=${organisationId}::uuid`);
    }
    if (adminId) await db.execute(sql`DELETE FROM admins WHERE id=${adminId}::uuid`);
  });

  it('permits a valid pre-payment setup and rejects every invalid eligibility dimension', async () => {
    const claim = async () => {
      const attemptId = crypto.randomUUID();
      const rows = rowsOf<{ application_id: string; attempt_id: string }>(await db.execute(sql`
        WITH eligible AS MATERIALIZED (
          SELECT a.id, u.email
          FROM organisation_applications a
          INNER JOIN admins u ON lower(u.email)=lower(a.designated_admin_email)
          INNER JOIN admin_organisation_assignments aoa
            ON aoa.admin_id=u.id AND aoa.organisation_id=a.provisioned_organisation_id
          INNER JOIN organisations o ON o.id=a.provisioned_organisation_id
          WHERE a.id=${applicationId}::uuid AND a.status='approved'
            AND a.provisioned_organisation_id IS NOT NULL
            AND u.role='system_admin' AND u.account_status='invitation_pending' AND u.is_active=true
            AND aoa.status='active' AND o.status='active'
            AND o.settings->'onboarding'->>'stage'='pre_payment'
            AND o.settings->'onboarding'->>'fullAccessEnabled'='false'
          FOR UPDATE OF a,u,aoa,o
        )
        INSERT INTO organisation_application_invitation_deliveries
          (application_id,status,attempt_id,recipient_email,started_at,updated_at)
        SELECT eligible.id,'sending',${attemptId}::uuid,eligible.email,now(),now()
        FROM eligible
        ON CONFLICT (application_id) DO UPDATE SET
          status='sending',attempt_id=EXCLUDED.attempt_id,recipient_email=EXCLUDED.recipient_email,
          provider=NULL,provider_message_id=NULL,last_error=NULL,started_at=now(),sent_at=NULL,updated_at=now()
        WHERE organisation_application_invitation_deliveries.status='failed'
        RETURNING application_id,attempt_id
      `));
      return { attemptId, rows };
    };
    const makeRetryable = () => db.execute(sql`
      UPDATE organisation_application_invitation_deliveries SET status='failed'
      WHERE application_id=${applicationId}::uuid
    `);
    const expectBlocked = async () => {
      await makeRetryable();
      expect((await claim()).rows).toHaveLength(0);
    };

    const firstClaim = await claim();
    expect(firstClaim.rows).toHaveLength(1);
    expect(firstClaim.rows[0]!.attempt_id).toBe(firstClaim.attemptId);

    // Two workers racing to claim the same application must produce exactly
    // one winner. The unique application key and conditional upsert provide
    // the cross-worker serialization boundary.
    await makeRetryable();
    const concurrentClaims = await Promise.all([claim(), claim()]);
    expect(concurrentClaims.reduce((total, result) => total + result.rows.length, 0)).toBe(1);
    const winningClaim = concurrentClaims.find((result) => result.rows.length === 1)!;
    expect(winningClaim.rows[0]!.attempt_id).toBe(winningClaim.attemptId);

    // Finalisation is fenced by the current attempt ID: a delayed worker from
    // an earlier attempt cannot overwrite the state of a newer claim.
    const staleFinalisation = rowsOf(await db.execute(sql`
      UPDATE organisation_application_invitation_deliveries
      SET status='sent',sent_at=now(),updated_at=now()
      WHERE application_id=${applicationId}::uuid
        AND attempt_id=${firstClaim.attemptId}::uuid AND status='sending'
      RETURNING application_id
    `));
    expect(staleFinalisation).toHaveLength(0);
    const acceptedFinalisation = rowsOf(await db.execute(sql`
      UPDATE organisation_application_invitation_deliveries
      SET status='sent',sent_at=now(),updated_at=now()
      WHERE application_id=${applicationId}::uuid
        AND attempt_id=${winningClaim.attemptId}::uuid AND status='sending'
      RETURNING application_id
    `));
    expect(acceptedFinalisation).toHaveLength(1);
    expect((await claim()).rows).toHaveLength(0);
    await makeRetryable();
    const retryClaim = await claim();
    expect(retryClaim.rows).toHaveLength(1);
    expect(retryClaim.attemptId).not.toBe(winningClaim.attemptId);

    // An ambiguous or still-running attempt must never be reclaimed by a
    // second worker. Only a confirmed-safe failed attempt is retryable.
    await db.execute(sql`UPDATE organisation_application_invitation_deliveries SET status='unknown' WHERE application_id=${applicationId}::uuid`);
    expect((await claim()).rows).toHaveLength(0);
    await db.execute(sql`UPDATE organisation_application_invitation_deliveries SET status='sending' WHERE application_id=${applicationId}::uuid`);
    expect((await claim()).rows).toHaveLength(0);
    await makeRetryable();

    await db.execute(sql`UPDATE organisation_applications SET status='pending_review' WHERE id=${applicationId}::uuid`);
    await expectBlocked();
    await db.execute(sql`UPDATE organisation_applications SET status='approved' WHERE id=${applicationId}::uuid`);

    await db.execute(sql`UPDATE admins SET account_status='active' WHERE id=${adminId}::uuid`);
    await expectBlocked();
    await db.execute(sql`UPDATE admins SET account_status='invitation_pending' WHERE id=${adminId}::uuid`);

    await db.execute(sql`UPDATE admins SET is_active=false WHERE id=${adminId}::uuid`);
    await expectBlocked();
    await db.execute(sql`UPDATE admins SET is_active=true WHERE id=${adminId}::uuid`);

    await db.execute(sql`UPDATE admin_organisation_assignments SET status='suspended' WHERE admin_id=${adminId}::uuid AND organisation_id=${organisationId}::uuid`);
    await expectBlocked();
    await db.execute(sql`UPDATE admin_organisation_assignments SET status='active' WHERE admin_id=${adminId}::uuid AND organisation_id=${organisationId}::uuid`);

    await db.execute(sql`UPDATE organisations SET status='suspended' WHERE id=${organisationId}::uuid`);
    await expectBlocked();
    await db.execute(sql`UPDATE organisations SET status='active' WHERE id=${organisationId}::uuid`);

    await db.execute(sql`UPDATE organisations SET settings='{"onboarding":{"stage":"paid","fullAccessEnabled":true}}'::jsonb WHERE id=${organisationId}::uuid`);
    await expectBlocked();
  });

  it('reconciles only unknown or stale sending attempts and records the decision atomically', async () => {
    await db.execute(sql`UPDATE organisation_applications SET status='approved' WHERE id=${applicationId}::uuid`);
    await db.execute(sql`UPDATE admins SET account_status='invitation_pending',is_active=true WHERE id=${adminId}::uuid`);
    await db.execute(sql`UPDATE admin_organisation_assignments SET status='active' WHERE admin_id=${adminId}::uuid AND organisation_id=${organisationId}::uuid`);
    await db.execute(sql`UPDATE organisations SET status='active',settings='{"onboarding":{"stage":"pre_payment","fullAccessEnabled":false}}'::jsonb WHERE id=${organisationId}::uuid`);

    const reconcile = async () => rowsOf<{ attempt_id: string }>(await db.execute(sql`
      WITH changed AS (
        UPDATE organisation_application_invitation_deliveries
        SET status='failed',last_error='administrator_confirmed_no_delivery',updated_at=now()
        WHERE application_id=${applicationId}::uuid
          AND (status='unknown' OR (status='sending' AND started_at < now() - interval '10 minutes'))
        RETURNING attempt_id,recipient_email
      ), recorded AS (
        INSERT INTO organisation_application_events (application_id,event_type,actor_type,actor_email,details)
        SELECT ${applicationId}::uuid,'approval_invitation_reconciled_not_sent','administrator','test-admin@example.test',
          jsonb_build_object('attemptId',changed.attempt_id,'recipient',changed.recipient_email,
            'confirmation','provider_logs_checked_no_delivery')
        FROM changed RETURNING application_id
      )
      SELECT changed.attempt_id FROM changed
      JOIN recorded ON recorded.application_id=${applicationId}::uuid
    `));

    const unknownAttempt = crypto.randomUUID();
    await db.execute(sql`
      INSERT INTO organisation_application_invitation_deliveries
        (application_id,status,attempt_id,recipient_email,started_at,updated_at)
      VALUES (${applicationId}::uuid,'unknown',${unknownAttempt}::uuid,'stage8@example.test',now(),now())
      ON CONFLICT (application_id) DO UPDATE SET
        status='unknown',attempt_id=EXCLUDED.attempt_id,recipient_email=EXCLUDED.recipient_email,
        started_at=now(),updated_at=now()
    `);
    const reconciledUnknown = await reconcile();
    expect(reconciledUnknown).toHaveLength(1);
    expect(reconciledUnknown[0]!.attempt_id).toBe(unknownAttempt);

    await db.execute(sql`
      UPDATE organisation_application_invitation_deliveries
      SET status='sending',started_at=now()
      WHERE application_id=${applicationId}::uuid
    `);
    expect(await reconcile()).toHaveLength(0);

    await db.execute(sql`
      UPDATE organisation_application_invitation_deliveries
      SET status='sending',started_at=now() - interval '11 minutes'
      WHERE application_id=${applicationId}::uuid
    `);
    const reconciledStale = await reconcile();
    expect(reconciledStale).toHaveLength(1);

    const events = rowsOf<{ count: number }>(await db.execute(sql`
      SELECT count(*)::int AS count FROM organisation_application_events
      WHERE application_id=${applicationId}::uuid
        AND event_type='approval_invitation_reconciled_not_sent'
    `));
    expect(events[0]!.count).toBe(2);
  });

  it('blocks unrelated password-token issuance while a setup invitation is unresolved', async () => {
    const attemptId = crypto.randomUUID();
    await db.execute(sql`
      UPDATE organisation_application_invitation_deliveries
      SET status='sending',attempt_id=${attemptId}::uuid,started_at=now(),updated_at=now()
      WHERE application_id=${applicationId}::uuid
    `);

    await expect(issuePasswordToken(adminId, 'invite')).rejects.toThrow(/invitation.*sending|unresolved/i);
    const stageEightToken = await issuePasswordToken(adminId, 'invite', attemptId);
    expect(stageEightToken).toMatch(/^[A-Za-z0-9_-]+$/);

    await db.execute(sql`
      UPDATE organisation_application_invitation_deliveries
      SET status='unknown',updated_at=now()
      WHERE application_id=${applicationId}::uuid
    `);
    await expect(issuePasswordToken(adminId, 'invite', attemptId)).rejects.toThrow(/invitation.*sending|unresolved/i);
  });
});
