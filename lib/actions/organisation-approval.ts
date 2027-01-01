'use server';

import bcrypt from 'bcryptjs';
import { eq, or, sql } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { requireSuperAction } from '@/lib/authz';
import { getDb, rowsOf } from '@/lib/db/client';
import { admins, adminOrganisationAssignments, organisationApplications, organisationApplicationEvents, organisations } from '@/lib/db/schema';
import { appUrl } from '@/lib/env';
import { EmailDeliveryError, sendAdminSetupEmail } from '@/lib/email';
import { issuePasswordToken } from '@/lib/password-tokens';
import { generateToken } from '@/lib/tokens';

const stageLabels = [
  'Validating application and approval authority',
  'Checking official email verification',
  'Checking for duplicate organisations and administrators',
  'Creating the organisation record',
  'Creating the designated System Admin account',
  'Linking the administrator and applying pre-payment restrictions',
  'Recording approval and audit history',
  'Generating and sending the setup invitation',
] as const;

type StageResult = { ok: true; completedStages: number[]; message: string } | { ok: false; completedStages: number[]; error: string; duplicateReviewRequired?: boolean };

export async function runOrganisationApprovalStage(applicationId: string, stage: number): Promise<StageResult> {
  const completed = new Set<number>();
  try {
    const actor = await requireSuperAction();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(applicationId) || !Number.isInteger(stage) || stage < 1 || stage > 8) {
      return { ok: false, completedStages: [], error: 'Invalid approval request.' };
    }
    const db = getDb();
    const events = await db.select({ eventType: organisationApplicationEvents.eventType, details: organisationApplicationEvents.details })
      .from(organisationApplicationEvents).where(eq(organisationApplicationEvents.applicationId, applicationId));
    for (const event of events) {
      const n = Number(event.details?.approvalStage);
      if (event.eventType === 'approval_stage_completed' && n >= 1 && n <= 8) completed.add(n);
      if (event.eventType === 'approval_invitation_sent') completed.add(8);
    }
    if (completed.has(stage)) return { ok: true, completedStages: [...completed].sort((a,b)=>a-b), message: 'This stage was already completed.' };

    const [application] = await db.select().from(organisationApplications)
      .where(eq(organisationApplications.id, applicationId)).limit(1);
    if (!application) return { ok: false, completedStages: [...completed], error: 'Application not found.' };
    if (stage > 1) {
      const missing = Array.from({ length: stage - 1 }, (_, index) => index + 1).filter((n) => !completed.has(n));
      if (missing.length) return { ok: false, completedStages: [...completed].sort((x,y)=>x-y), error: `Complete the earlier approval stages first: ${missing.join(', ')}.` };
    }

    const record = async (n: number, details: Record<string, unknown> = {}) => {
      // Serialize this one stage write with a statement-scoped advisory lock.
      // Neon HTTP has no interactive transaction callback.
      await db.execute(sql`
        WITH stage_lock AS MATERIALIZED (
          SELECT pg_advisory_xact_lock(hashtext(${applicationId + ':approval-stage:' + n})) AS locked
        ), existing AS MATERIALIZED (
          SELECT id FROM organisation_application_events, stage_lock
          WHERE application_id = ${applicationId}::uuid
            AND event_type = 'approval_stage_completed'
            AND details->>'approvalStage' = ${String(n)}
          LIMIT 1
        )
        INSERT INTO organisation_application_events (application_id,event_type,actor_type,actor_email,details)
        SELECT ${applicationId}::uuid,'approval_stage_completed','administrator',${actor.email},
          ${JSON.stringify({ approvalStage: n, ...details })}::jsonb
        FROM stage_lock
        WHERE NOT EXISTS (SELECT 1 FROM existing)
      `);
      completed.add(n);
    };

    if (stage === 1) {
      if (!application.authorityConfirmed || !['pending_review', 'clarification_requested', 'approved'].includes(application.status)) {
        return { ok: false, completedStages: [...completed], error: 'The application is not eligible for approval.' };
      }
      await record(1);
    } else if (stage === 2) {
      if (!application.emailVerifiedAt) return { ok: false, completedStages: [...completed], error: 'The official organisation email has not been verified.' };
      await record(2);
    } else if (stage === 3) {
      if (application.potentialDuplicate) return { ok: false, completedStages: [...completed], error: 'A potential duplicate has been flagged. Resolve it before approval.' };
      if (!application.provisionedOrganisationId) {
        const websiteDomain = application.website
          ? new URL(application.website).hostname.replace(/^www\\./, '').toLowerCase()
          : null;
        const phoneDigits = application.officialPhone.replace(/\\D/g, '');
        const matches = await db.select({
          name: organisations.name,
          contactEmail: organisations.contactEmail,
          contactPhone: organisations.contactPhone,
          website: organisations.brandingWebsite,
        }).from(organisations).where(or(
          sql`lower(trim(${organisations.name})) = lower(trim(${application.organisationName}))`,
          sql`lower(trim(coalesce(${organisations.contactEmail}, ''))) = lower(trim(${application.officialEmail}))`,
          sql`regexp_replace(coalesce(${organisations.contactPhone}, ''), '[^0-9]', '', 'g') = ${phoneDigits}`,
          ...(websiteDomain ? [sql`regexp_replace(split_part(regexp_replace(lower(coalesce(${organisations.brandingWebsite}, '')), '^https?://', ''), '/', 1), '^www\\.', '') = ${websiteDomain}`] : []),
        )).limit(3);
        const [resolvedAdmin] = await db.select({ adminId: admins.id }).from(organisationApplicationEvents)
          .innerJoin(admins, sql`lower(${admins.email})=lower(${application.designatedAdminEmail})`)
          .where(sql`${organisationApplicationEvents.applicationId}=${applicationId}::uuid
            AND ${organisationApplicationEvents.eventType}='duplicate_review_resolved'
            AND ${organisationApplicationEvents.details}->>'decision'='reuse_existing_system_admin'
            AND (${organisationApplicationEvents.details}->>'adminId')=${admins.id}::text`).limit(1);
        const adminsWithEmail = resolvedAdmin ? [] : await db.select({ name: admins.name, email: admins.email }).from(admins)
          .where(sql`lower(${admins.email}) = lower(${application.designatedAdminEmail})`).limit(3);
        if (matches.length || adminsWithEmail.length) {
          const matchDetails = [
            ...matches.map((match) => `Existing organisation: ${match.name}${match.contactEmail ? ` (official email: ${match.contactEmail})` : ''}${match.contactPhone ? ` (phone: ${match.contactPhone})` : ''}${match.website ? ` (website: ${match.website})` : ''}`),
            ...adminsWithEmail.map((match) => `Existing administrator: ${match.name} (${match.email})`),
          ];
          return {
            ok: false,
            completedStages: [...completed],
            duplicateReviewRequired: adminsWithEmail.length > 0,
            error: `A possible duplicate was found. ${matchDetails.join('; ')}. Compare these records with the application and resolve the duplicate before continuing.`,
          };
        }
      }
      await record(3, { duplicateChecks: 'passed' });
    } else if (stage === 4) {
      if (!application.provisionedOrganisationId) {
        if (!completed.has(1) || !completed.has(2) || !completed.has(3)) return { ok: false, completedStages: [...completed], error: 'Complete the validation and duplicate-check stages first.' };
        const organisationId = crypto.randomUUID();
        const adminId = crypto.randomUUID();
        const slugBase = application.organisationName.toLowerCase().normalize('NFKD').replace(/[\\u0300-\\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 65) || 'organisation';
        const slug = `${slugBase}-${application.id.slice(0, 8)}`;
        const passwordHash = await bcrypt.hash(generateToken(), 12);
        const now = new Date();
        const [, result] = await db.batch([
          db.execute(sql`
            SELECT
              pg_advisory_xact_lock(hashtext('org-name:' || lower(trim(a.organisation_name)))),
              pg_advisory_xact_lock(hashtext('org-email:' || lower(trim(a.official_email)))),
              pg_advisory_xact_lock(hashtext('org-phone:' || regexp_replace(coalesce(a.official_phone, ''), '[^0-9]', '', 'g'))),
              pg_advisory_xact_lock(hashtext('org-website:' || regexp_replace(split_part(regexp_replace(lower(coalesce(a.website, '')), '^https?://', ''), '/', 1), '^www\\.', ''))),
              pg_advisory_xact_lock(hashtext('admin-email:' || lower(trim(a.designated_admin_email))))
            FROM organisation_applications a
            WHERE a.id = ${applicationId}::uuid
          `),
          db.execute(sql`
          WITH target AS MATERIALIZED (
            SELECT * FROM organisation_applications WHERE id = ${applicationId}::uuid FOR UPDATE
          ), duplicate_locks AS MATERIALIZED (
            SELECT
              pg_advisory_xact_lock(hashtext('org-name:' || lower(trim(a.organisation_name)))),
              pg_advisory_xact_lock(hashtext('org-email:' || lower(trim(a.official_email)))),
              pg_advisory_xact_lock(hashtext('org-phone:' || regexp_replace(coalesce(a.official_phone, ''), '[^0-9]', '', 'g'))),
              pg_advisory_xact_lock(hashtext('org-website:' || regexp_replace(split_part(regexp_replace(lower(coalesce(a.website, '')), '^https?://', ''), '/', 1), '^www\\.', ''))),
              pg_advisory_xact_lock(hashtext('admin-email:' || lower(trim(a.designated_admin_email))))
            FROM target a
          ), new_org AS (
            INSERT INTO organisations
              (id, name, slug, status, contact_email, contact_phone, address, branding_website, created_by, settings, created_at, updated_at)
            SELECT ${organisationId}::uuid, a.organisation_name, ${slug}, 'active',
              a.official_email, a.official_phone,
              concat_ws(', ', a.address, a.state, a.country), a.website, ${actor.id}::uuid,
              jsonb_build_object('onboarding', jsonb_build_object('stage','pre_payment','fullAccessEnabled',false,'applicationReference',a.reference)),
              ${now}, ${now}
            FROM target a CROSS JOIN duplicate_locks
            WHERE a.status IN ('pending_review','clarification_requested')
              AND a.email_verified_at IS NOT NULL AND a.authority_confirmed = true
              AND a.potential_duplicate = false AND a.provisioned_organisation_id IS NULL
              AND NOT EXISTS (
                SELECT 1 FROM organisations o
                WHERE lower(trim(o.name))=lower(trim(a.organisation_name))
                  OR lower(trim(coalesce(o.contact_email,'')))=lower(trim(a.official_email))
                  OR regexp_replace(coalesce(o.contact_phone, ''), '[^0-9]', '', 'g') =
                     regexp_replace(coalesce(a.official_phone, ''), '[^0-9]', '', 'g')
                  OR (
                    nullif(regexp_replace(split_part(regexp_replace(lower(coalesce(a.website, '')), '^https?://', ''), '/', 1), '^www\\.', ''), '') IS NOT NULL
                    AND regexp_replace(split_part(regexp_replace(lower(coalesce(o.branding_website, '')), '^https?://', ''), '/', 1), '^www\\.', '') =
                        regexp_replace(split_part(regexp_replace(lower(coalesce(a.website, '')), '^https?://', ''), '/', 1), '^www\\.', '')
                  )
              )
              AND (
                NOT EXISTS (SELECT 1 FROM admins u WHERE lower(u.email)=lower(a.designated_admin_email))
                OR EXISTS (
                  SELECT 1 FROM organisation_application_events e
                  JOIN admins u ON u.id=(e.details->>'adminId')::uuid
                  WHERE e.application_id=a.id AND e.event_type='duplicate_review_resolved'
                    AND e.details->>'decision'='reuse_existing_system_admin'
                    AND lower(u.email)=lower(a.designated_admin_email)
                    AND u.role <> 'super_admin' AND u.is_active=true
                )
              )
            RETURNING id
          ), reused_admin AS (
            SELECT u.id FROM target a JOIN admins u ON lower(u.email)=lower(a.designated_admin_email)
            WHERE u.role <> 'super_admin' AND u.is_active=true
              AND EXISTS (SELECT 1 FROM organisation_application_events e
                WHERE e.application_id=a.id AND e.event_type='duplicate_review_resolved'
                  AND e.details->>'decision'='reuse_existing_system_admin'
                  AND e.details->>'adminId'=u.id::text)
          ), new_admin AS (
            INSERT INTO admins (id,name,email,password_hash,role,account_status,is_active)
            SELECT ${adminId}::uuid,a.designated_admin_name,a.designated_admin_email,${passwordHash},'system_admin','invitation_pending',true
            FROM target a CROSS JOIN new_org
            WHERE NOT EXISTS (SELECT 1 FROM reused_admin)
            RETURNING id
          ), selected_admin AS (
            SELECT id FROM new_admin UNION ALL SELECT id FROM reused_admin
          ), assignment AS (
            INSERT INTO admin_organisation_assignments (admin_id,organisation_id,role,assigned_by,status)
            SELECT u.id,o.id,'system_admin',${actor.id}::uuid,'active' FROM selected_admin u CROSS JOIN new_org o
            RETURNING admin_id,organisation_id
          ), approved AS (
            UPDATE organisation_applications a SET status='approved',
              provisioned_organisation_id=x.organisation_id, reviewed_at=${now},
              reviewed_by_admin_id=${actor.id}::uuid,
              decision_reason='Approved by Super Admin. Workspace access remains restricted pending payment approval.',
              updated_at=${now}
            FROM assignment x WHERE a.id=${applicationId}::uuid AND a.provisioned_organisation_id IS NULL
            RETURNING a.id,x.organisation_id,x.admin_id
          ), history AS (
            INSERT INTO organisation_application_events (application_id,event_type,actor_type,actor_email,details)
            SELECT a.id,'approval_stage_completed','administrator',${actor.email},
              jsonb_build_object('approvalStage',4,'organisationId',a.organisation_id,'adminId',a.admin_id)
            FROM approved a RETURNING application_id
          )
          SELECT a.organisation_id,a.admin_id FROM approved a
          WHERE (SELECT count(*) FROM history)=1
          `)
        ]);
        const [created] = rowsOf<{ organisation_id: string; admin_id: string }>(result);
        if (!created) {
          const [latest] = await db.select({ id: organisationApplications.provisionedOrganisationId })
            .from(organisationApplications).where(eq(organisationApplications.id, applicationId)).limit(1);
          if (!latest?.id) return { ok: false, completedStages: [...completed], error: 'Provisioning was not completed. No approval was recorded. Refresh and review the application before retrying.' };
        }
        completed.add(4);
        revalidatePath('/admin/organisation-applications');
        revalidatePath('/admin/organisations');
      } else {
        const [recovered] = await db.select({ organisationId: organisations.id, adminId: admins.id, role: adminOrganisationAssignments.role, accountStatus: admins.accountStatus, assignmentStatus: adminOrganisationAssignments.status })
          .from(organisationApplications)
          .innerJoin(organisations, eq(organisations.id, organisationApplications.provisionedOrganisationId!))
          .innerJoin(adminOrganisationAssignments, eq(adminOrganisationAssignments.organisationId, organisations.id))
          .innerJoin(admins, eq(admins.id, adminOrganisationAssignments.adminId))
          .where(sql`${organisationApplications.id}=${applicationId}::uuid
            AND ${organisationApplications.status}='approved'
            AND lower(${admins.email})=lower(${organisationApplications.designatedAdminEmail})`).limit(1);
        if (!recovered || recovered.role !== 'system_admin' || recovered.accountStatus !== 'invitation_pending' || recovered.assignmentStatus !== 'active') {
          return { ok: false, completedStages: [...completed], error: 'The saved provisioning record is inconsistent. The organisation, designated System Admin and assignment must be reconciled by a Super Admin before approval can continue.' };
        }
        completed.add(4);
      }
    } else if (stage === 5) {
      const [provisioned] = await db.select({
        adminId: admins.id, accountStatus: admins.accountStatus, role: adminOrganisationAssignments.role,
        assignmentStatus: adminOrganisationAssignments.status,
      }).from(organisationApplications)
        .innerJoin(adminOrganisationAssignments, eq(adminOrganisationAssignments.organisationId, organisationApplications.provisionedOrganisationId!))
        .innerJoin(admins, eq(admins.id, adminOrganisationAssignments.adminId))
        .where(sql`${organisationApplications.id}=${applicationId}::uuid
          AND ${adminOrganisationAssignments.organisationId}=${organisationApplications.provisionedOrganisationId}
          AND lower(${admins.email})=lower(${organisationApplications.designatedAdminEmail})`).limit(1);
      if (!provisioned || provisioned.role !== 'system_admin' || !['invitation_pending', 'active'].includes(provisioned.accountStatus) || provisioned.assignmentStatus !== 'active') {
        return { ok: false, completedStages: [...completed], error: 'The designated System Admin must be invitation-pending with an active organisation assignment.' };
      }
      await record(5, { verified: true, accountStatus: provisioned.accountStatus });
    } else if (stage === 6) {
      const [provisioned] = await db.select({
        organisationId: organisations.id, settings: organisations.settings,
      }).from(organisationApplications)
        .innerJoin(organisations, eq(organisations.id, organisationApplications.provisionedOrganisationId!))
        .where(eq(organisationApplications.id, applicationId)).limit(1);
      const onboarding = (provisioned?.settings as Record<string, unknown> | undefined)?.onboarding as Record<string, unknown> | undefined;
      if (!provisioned?.organisationId || onboarding?.stage !== 'pre_payment' || onboarding.fullAccessEnabled !== false) {
        return { ok: false, completedStages: [...completed], error: 'The organisation is not confirmed as restricted pending payment approval.' };
      }
      await record(6, { verified: true, access: 'restricted_pending_payment' });
    } else if (stage === 7) {
      const [latest] = await db.select({ status: organisationApplications.status, organisationId: organisationApplications.provisionedOrganisationId })
        .from(organisationApplications).where(eq(organisationApplications.id, applicationId)).limit(1);
      if (latest?.status !== 'approved' || !latest.organisationId) return { ok: false, completedStages: [...completed], error: 'The organisation provisioning step has not completed.' };
      await record(7, { organisationId: latest.organisationId, decision: 'approved' });
    } else if (stage === 8) {
      const [latest] = await db.select({
        applicationStatus: organisationApplications.status,
        organisationId: organisationApplications.provisionedOrganisationId,
        adminId: admins.id, adminName: admins.name, adminEmail: admins.email,
        adminRole: admins.role, adminAccountStatus: admins.accountStatus,
        assignmentStatus: adminOrganisationAssignments.status,
        orgSettings: organisations.settings,
        orgName: organisations.name, orgAddress: organisations.address, orgPhone: organisations.contactPhone,
        orgEmail: organisations.contactEmail, orgWebsite: organisations.brandingWebsite,
        logoUrl: organisations.logoUrl, secondaryLogoUrl: organisations.secondaryLogoUrl,
        brandingMode: organisations.brandingMode, brandingLogoLayout: organisations.brandingLogoLayout,
        brandingBannerUrl: organisations.brandingBannerUrl,
      }).from(organisationApplications)
        .innerJoin(adminOrganisationAssignments, eq(adminOrganisationAssignments.organisationId, organisationApplications.provisionedOrganisationId!))
        .innerJoin(admins, eq(admins.id, adminOrganisationAssignments.adminId))
        .innerJoin(organisations, eq(organisations.id, organisationApplications.provisionedOrganisationId!))
        .where(sql`${organisationApplications.id}=${applicationId}::uuid
          AND ${organisationApplications.status}='approved'
          AND ${organisationApplications.provisionedOrganisationId} IS NOT NULL
          AND ${adminOrganisationAssignments.organisationId}=${organisationApplications.provisionedOrganisationId}
          AND lower(${admins.email})=lower(${organisationApplications.designatedAdminEmail})`).limit(1);
      const onboarding = (latest?.orgSettings as Record<string, unknown> | undefined)?.onboarding as Record<string, unknown> | undefined;
      if (latest?.applicationStatus !== 'approved' || !latest.organisationId || !latest.adminId || latest.adminRole !== 'system_admin' || !['invitation_pending', 'active'].includes(latest.adminAccountStatus) || latest.assignmentStatus !== 'active') {
        return { ok: false, completedStages: [...completed], error: 'The designated System Admin must be invitation-pending with an active organisation assignment. Reconcile the account before sending an invitation.' };
      }
      if (onboarding?.stage !== 'pre_payment' || onboarding.fullAccessEnabled !== false) {
        return { ok: false, completedStages: [...completed], error: 'The organisation is not confirmed as restricted pending payment approval. Restore the pre-payment restriction before sending an invitation.' };
      }
      if (latest.adminAccountStatus === 'active') {
        await record(8, { reusedExistingAdmin: true, invitationSkipped: true });
        return { ok: true, completedStages: [...completed].sort((a,b)=>a-b), message: 'Existing active System Admin linked. No new setup invitation was sent.' };
      }
      const [deliveryState] = rowsOf<{ status: string }>(await db.execute(sql`
        SELECT status FROM organisation_application_invitation_deliveries WHERE application_id = ${applicationId}::uuid
      `));
      if (deliveryState?.status === 'sent') {
        completed.add(8);
        return { ok: true, completedStages: [...completed].sort((a,b)=>a-b), message: 'The setup invitation was already sent.' };
      }
      const [sent] = await db.select({ id: organisationApplicationEvents.id }).from(organisationApplicationEvents)
        .where(sql`${organisationApplicationEvents.applicationId}=${applicationId}::uuid AND ${organisationApplicationEvents.eventType}='approval_invitation_sent'`).limit(1);
      if (sent) {
        completed.add(8);
        return { ok: true, completedStages: [...completed].sort((a,b)=>a-b), message: 'The setup invitation was already sent.' };
      }

      // The primary-key upsert is the concurrency guard. Only a first attempt or
      // a previously confirmed-safe failure can claim the application. Sending
      // and unknown states are deliberately not reclaimable.
      const attemptId = crypto.randomUUID();
      const claim = rowsOf<{ application_id: string }>(await db.execute(sql`
        WITH eligible AS MATERIALIZED (
          SELECT a.id, u.email
          FROM organisation_applications a
          INNER JOIN admins u ON lower(u.email)=lower(a.designated_admin_email)
          INNER JOIN admin_organisation_assignments aoa
            ON aoa.admin_id=u.id AND aoa.organisation_id=a.provisioned_organisation_id
          INNER JOIN organisations o ON o.id=a.provisioned_organisation_id
          WHERE a.id=${applicationId}::uuid AND a.status='approved'
            AND a.provisioned_organisation_id IS NOT NULL
            AND u.account_status='invitation_pending' AND u.is_active=true
            AND aoa.role='system_admin' AND aoa.status='active' AND o.status='active'
            AND o.settings->'onboarding'->>'stage'='pre_payment'
            AND o.settings->'onboarding'->>'fullAccessEnabled'='false'
          FOR UPDATE OF a,u,aoa,o
        )
        INSERT INTO organisation_application_invitation_deliveries
          (application_id,status,attempt_id,recipient_email,started_at,updated_at)
        SELECT eligible.id,'sending',${attemptId}::uuid,eligible.email,now(),now()
        FROM eligible
        ON CONFLICT (application_id) DO UPDATE SET
          status='sending', attempt_id=EXCLUDED.attempt_id, recipient_email=EXCLUDED.recipient_email,
          provider=NULL, provider_message_id=NULL, last_error=NULL, started_at=now(), sent_at=NULL, updated_at=now()
        WHERE organisation_application_invitation_deliveries.status='failed'
        RETURNING application_id
      `));
      if (!claim.length) {
        const [current] = rowsOf<{ status: string }>(await db.execute(sql`
          SELECT status FROM organisation_application_invitation_deliveries WHERE application_id = ${applicationId}::uuid
        `));
        const message = current?.status === 'unknown'
          ? 'The previous invitation delivery outcome is unknown. Check the email provider logs before attempting another send.'
          : 'An invitation attempt is already in progress or has already been sent. Check its delivery status before retrying.';
        return { ok: false, completedStages: [...completed], error: message };
      }
      await db.insert(organisationApplicationEvents).values({
        applicationId, eventType: 'approval_invitation_claimed', actorType: 'system',
        details: { attemptId, recipient: latest.adminEmail },
      });
      let providerAccepted = false;
      try {
        const raw = await issuePasswordToken(latest.adminId, 'invite', attemptId);
        const link = `${appUrl()}/admin/reset?token=${encodeURIComponent(raw)}`;
        const delivery = await sendAdminSetupEmail({
          to: latest.adminEmail, name: latest.adminName, roleLabel: 'System Admin', link, idempotencyKey: attemptId,
          branding: {
            brandingMode: latest.brandingMode, brandingLogoLayout: latest.brandingLogoLayout,
            brandingBannerUrl: latest.brandingBannerUrl,
            brandingLeftLogoUrl: latest.brandingLogoLayout === 'right' ? null : latest.logoUrl,
            brandingRightLogoUrl: latest.brandingLogoLayout === 'left' ? null : latest.secondaryLogoUrl,
            brandingOrgName: latest.orgName, brandingOrgAddress: latest.orgAddress,
            brandingOrgPhone: latest.orgPhone, brandingOrgEmail: latest.orgEmail,
            brandingOrgWebsite: latest.orgWebsite,
          },
        });
        providerAccepted = true;
        const markedSent = rowsOf<{ application_id: string }>(await db.execute(sql`
          UPDATE organisation_application_invitation_deliveries
          SET status='sent', provider=${delivery.provider ?? null}, provider_message_id=${delivery.providerId ?? null},
              sent_at=now(), updated_at=now(), last_error=NULL
          WHERE application_id=${applicationId}::uuid AND attempt_id=${attemptId}::uuid AND status='sending'
          RETURNING application_id
        `));
        if (!markedSent.length) throw new Error('Invitation was accepted but its delivery state could not be finalised.');
        await db.insert(organisationApplicationEvents).values({
          applicationId, eventType: 'approval_invitation_sent', actorType: 'system',
          details: { recipient: latest.adminEmail, expiresInMinutes: 30, attemptId, provider: delivery.provider, providerMessageId: delivery.providerId },
        });
        completed.add(8);
        revalidatePath('/admin/organisation-applications');
        return { ok: true, completedStages: [...completed].sort((a,b)=>a-b), message: `Setup invitation sent to ${latest.adminEmail}. The link expires in 30 minutes.` };
      } catch (error) {
        console.error('[organisation-application] setup invitation failed', error);
        const safeToRetry = !providerAccepted && (!(error instanceof EmailDeliveryError) || error.safeToRetry);
        await db.execute(sql`
          UPDATE organisation_application_invitation_deliveries
          SET status=${safeToRetry ? 'failed' : 'unknown'}, last_error=${error instanceof EmailDeliveryError ? error.reason : 'pre_send_or_unexpected_error'},
              updated_at=now()
          WHERE application_id=${applicationId}::uuid AND attempt_id=${attemptId}::uuid AND status='sending'
        `);
        await db.insert(organisationApplicationEvents).values({
          applicationId, eventType: safeToRetry ? 'approval_invitation_failed' : 'approval_invitation_unknown', actorType: 'system',
          details: { recipient: latest.adminEmail, attemptId, reason: error instanceof EmailDeliveryError ? error.reason : 'pre_send_or_unexpected_error' },
        });
        return {
          ok: false, completedStages: [...completed],
          error: providerAccepted
            ? 'The email provider accepted the invitation, but BallotBox could not finish recording the result. Refresh the page and do not resend this invitation.'
            : safeToRetry
              ? 'The invitation was not accepted by the email provider. You can safely retry this stage after correcting the email configuration.'
              : 'The email provider outcome could not be confirmed. Check the provider logs before retrying; this prevents duplicate setup invitations.',
        };
      }
    }
    return { ok: true, completedStages: [...completed].sort((a,b)=>a-b), message: `Stage ${stage} completed: ${stageLabels[stage - 1]}.` };
  } catch (error) {
    console.error('[organisation-application] approval stage failed', error);
    return { ok: false, completedStages: [...completed].sort((a,b)=>a-b), error: 'This stage could not be completed. Refresh and review its event history before retrying. Do not resend an invitation while its delivery outcome is uncertain.' };
  }
}


export type DuplicateReviewData = {
  application: { id: string; reference: string; organisationName: string; officialEmail: string; officialPhone: string; designatedAdminName: string; designatedAdminEmail: string };
  administrator: null | { id: string; name: string; email: string; role: string; accountStatus: string; isActive: boolean; assignments: Array<{ organisationName: string; status: string }> };
};

export async function getOrganisationDuplicateReview(applicationId: string): Promise<
  { ok: true; data: DuplicateReviewData } | { ok: false; error: string }
> {
  try {
    await requireSuperAction();
    if (!/^[0-9a-f-]{36}$/i.test(applicationId)) return { ok: false, error: 'Invalid application reference.' };
    const db = getDb();
    const [application] = await db.select({
      id: organisationApplications.id, reference: organisationApplications.reference,
      organisationName: organisationApplications.organisationName, officialEmail: organisationApplications.officialEmail,
      officialPhone: organisationApplications.officialPhone, designatedAdminName: organisationApplications.designatedAdminName,
      designatedAdminEmail: organisationApplications.designatedAdminEmail,
    }).from(organisationApplications).where(eq(organisationApplications.id, applicationId)).limit(1);
    if (!application) return { ok: false, error: 'Application not found.' };
    const [admin] = await db.select({
      id: admins.id, name: admins.name, email: admins.email, role: admins.role,
      accountStatus: admins.accountStatus, isActive: admins.isActive,
    }).from(admins).where(sql`lower(${admins.email})=lower(${application.designatedAdminEmail})`).limit(1);
    const assignments = admin ? await db.select({
      organisationName: organisations.name, status: adminOrganisationAssignments.status,
    }).from(adminOrganisationAssignments).innerJoin(organisations, eq(organisations.id, adminOrganisationAssignments.organisationId))
      .where(eq(adminOrganisationAssignments.adminId, admin.id)) : [];
    return { ok: true, data: { application, administrator: admin ? { ...admin, assignments } : null } };
  } catch {
    return { ok: false, error: 'Could not load duplicate review details. Refresh and try again.' };
  }
}

export async function correctOrganisationDesignatedAdminEmail(applicationId: string, correctedEmail: string): Promise<
  { ok: true; message: string } | { ok: false; error: string }
> {
  try {
    const actor = await requireSuperAction();
    const email = correctedEmail.trim().toLowerCase();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(applicationId)) {
      return { ok: false, error: 'Invalid application reference.' };
    }
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return { ok: false, error: 'Enter a valid email address for the newly designated System Admin.' };
    }
    const result = await getDb().execute(sql`
      WITH email_lock AS MATERIALIZED (
        SELECT pg_advisory_xact_lock(hashtext('admin-email:' || ${email}))
      ), target AS MATERIALIZED (
        SELECT id, designated_admin_email
        FROM organisation_applications
        WHERE id=${applicationId}::uuid AND provisioned_organisation_id IS NULL
        FOR UPDATE
      ), changed AS (
        UPDATE organisation_applications a
        SET designated_admin_email=${email}, updated_at=now()
        FROM target t, email_lock
        WHERE a.id=t.id
          AND lower(trim(t.designated_admin_email)) <> ${email}
          AND NOT EXISTS (SELECT 1 FROM admins u WHERE lower(trim(u.email))=${email})
        RETURNING a.id, t.designated_admin_email AS previous_email, a.designated_admin_email AS corrected_email
      ), recorded AS (
        INSERT INTO organisation_application_events(application_id,event_type,actor_type,actor_email,details)
        SELECT id,'duplicate_review_resolved','administrator',${actor.email},
          jsonb_build_object('decision','replace_designated_admin_email','previousEmail',previous_email,'correctedEmail',corrected_email,'existingAccountReused',false)
        FROM changed
        RETURNING application_id
      )
      SELECT changed.id FROM changed JOIN recorded ON recorded.application_id=changed.id
    `);
    if (!rowsOf<{ id: string }>(result).length) {
      return { ok: false, error: 'The email was not changed. It may already belong to another account, match the current address, or this application may already have been provisioned. Refresh the application and review its history.' };
    }
    revalidatePath('/admin/organisation-applications');
    return { ok: true, message: 'The designated administrator email was corrected and the duplicate decision was recorded. The existing account was not changed. Resume approval to rerun the duplicate check.' };
  } catch (error) {
    console.error('[organisation-application] duplicate email correction failed', error);
    return { ok: false, error: 'Could not save the corrected administrator email. Refresh and check the application history before retrying.' };
  }
}

export async function resolveOrganisationDuplicateReview(applicationId: string, adminId: string): Promise<
  { ok: true; message: string } | { ok: false; error: string }
> {
  try {
    const actor = await requireSuperAction();
    if (!/^[0-9a-f-]{36}$/i.test(applicationId) || !/^[0-9a-f-]{36}$/i.test(adminId)) return { ok: false, error: 'Invalid review reference.' };
    const db = getDb();
    const result = await db.execute(sql`
      WITH target AS MATERIALIZED (
        SELECT a.id, a.designated_admin_email, u.id AS admin_id, u.role, u.is_active
        FROM organisation_applications a
        JOIN admins u ON lower(u.email)=lower(a.designated_admin_email)
        WHERE a.id=${applicationId}::uuid AND u.id=${adminId}::uuid
        FOR UPDATE OF a,u
      ), eligible AS (
        SELECT * FROM target WHERE role <> 'super_admin' AND is_active=true
      ), recorded AS (
        INSERT INTO organisation_application_events(application_id,event_type,actor_type,actor_email,details)
        SELECT id,'duplicate_review_resolved','administrator',${actor.email},
          jsonb_build_object('decision','reuse_existing_system_admin','adminId',admin_id,'reviewedEmail',designated_admin_email)
        FROM eligible
        RETURNING application_id
      )
      SELECT application_id FROM recorded
    `);
    if (!rowsOf<{ application_id: string }>(result).length) return { ok: false, error: 'The matching account is not an active administrator identity eligible for organisation assignment. Do not reuse it; correct the application details or escalate the conflict.' };
    revalidatePath('/admin/organisation-applications');
    return { ok: true, message: "The existing active administrator identity has been approved for this organisation's System Admin assignment. Resume the original approval; BallotBox will link the existing account rather than create a duplicate." };
  } catch {
    return { ok: false, error: 'The duplicate decision could not be recorded. Refresh and verify the application history before retrying.' };
  }
}

/**
 * A Super Admin may unlock a new invitation attempt only after checking the
 * provider logs and explicitly confirming that no message was accepted.
 * A stuck "sending" claim must be at least 10 minutes old.
 */
export async function confirmOrganisationInvitationNotSent(applicationId: string): Promise<
  { ok: true; message: string } | { ok: false; error: string }
> {
  try {
    const actor = await requireSuperAction();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(applicationId)) {
      return { ok: false, error: 'Invalid organisation application reference.' };
    }
    const result = await getDb().execute(sql`
      WITH changed AS (
        UPDATE organisation_application_invitation_deliveries
        SET status='failed', last_error='administrator_confirmed_no_delivery', updated_at=now()
        WHERE application_id=${applicationId}::uuid
          AND (
            status='unknown'
            OR (status='sending' AND started_at < now() - interval '10 minutes')
          )
        RETURNING attempt_id, recipient_email
      ), recorded AS (
        INSERT INTO organisation_application_events (application_id,event_type,actor_type,actor_email,details)
        SELECT ${applicationId}::uuid,'approval_invitation_reconciled_not_sent','administrator',${actor.email},
          jsonb_build_object(
            'attemptId', changed.attempt_id,
            'recipient', changed.recipient_email,
            'confirmation', 'provider_logs_checked_no_delivery'
          )
        FROM changed
        RETURNING application_id
      )
      SELECT changed.attempt_id
      FROM changed
      JOIN recorded ON recorded.application_id=${applicationId}::uuid
    `);
    const [row] = rowsOf<{ attempt_id: string }>(result);
    if (!row) {
      return {
        ok: false,
        error: 'No invitation attempt is eligible for reconciliation. If it is still sending, wait 10 minutes and refresh. If it was accepted, do not unlock another send.',
      };
    }
    revalidatePath('/admin/organisation-applications');
    return {
      ok: true,
      message: 'The attempt is recorded as not sent. You can now retry the setup invitation; the organisation and administrator will not be recreated.',
    };
  } catch (error) {
    console.error('[organisation-application] invitation reconciliation failed', error);
    return { ok: false, error: 'We could not record the reconciliation. Refresh the page and check the invitation status before trying again.' };
  }
}
