'use server';

import { and, count, eq, gt, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { AppError, getBool, getStr, run, type ActionState } from '@/lib/action-utils';
import { logAudit } from '@/lib/audit';
import { getOrganisationAdminRole, requireElectionAction, requireOrganisationAction, requireSuperAction } from '@/lib/authz';
import { deleteBlobsByUrl } from '@/lib/blob';
import { getDb, rowsOf } from '@/lib/db/client';
import { getElection, getOptions, isUuid } from '@/lib/db/queries';
import { adminOrganisationAssignments, admins, departments, electionAdmins, electionPersonnelEvents, elections, nominations, options, organisations, voters } from '@/lib/db/schema';
import { assertDraft, launchProblems } from '@/lib/election-rules';
import { candidateEmails, revokeCodeGrants } from '@/lib/grants';
import { dateSchema, electionSchema } from '@/lib/validators';
import { DEFAULT_ELECTION_TIMEZONE, isValidTimeZone, localDateTimeInZone } from '@/lib/timezone';
import { parseElectionCloneSections, validateElectionCloneDependencies, validateElectionCloneSchedule } from '@/lib/election-clone';
import { drainOutbox, queueLifecycleEmailNotice, queueMessages, type ElectionLifecycleNotice } from '@/lib/messaging/outbox';
import { z } from 'zod';
import { resolveOrganisationBranding } from '@/lib/organisation-branding';

function electionInput(fd: FormData) {
  const positions = (getStr(fd, 'nominationPositions') ?? '')
    .split(/[\n,]/)
    .map((s) => s.trim())
    .filter(Boolean);
  const type = getStr(fd, 'type');
  const candidate = type === 'candidate';
  const timezone = getStr(fd, 'timezone') || DEFAULT_ELECTION_TIMEZONE;
  const formDate = (key: string) => {
    const value = getStr(fd, key);
    if (!value) return value;
    try {
      return /(?:Z|[+-]\d{2}:\d{2})$/i.test(value)
        ? dateSchema.parse(value).toISOString()
        : localDateTimeInZone(value, timezone).toISOString();
    } catch (error) {
      throw new AppError(error instanceof Error ? error.message : 'Enter a valid schedule date and time.');
    }
  };
  const int = (key: string, fallback: number) => {
    const n = Number.parseInt(getStr(fd, key) ?? '', 10);
    return Number.isFinite(n) ? n : fallback;
  };
  return {
    title: getStr(fd, 'title'),
    description: getStr(fd, 'description'),
    type,
    requireImages: candidate && getBool(fd, 'requireImages'),
    opensAt: formDate('opensAt'),
    closesAt: formDate('closesAt'),
    timezone,
    nominationsEnabled: getBool(fd, 'nominationsEnabled'),
    nominationsCloseAt: formDate('nominationsCloseAt'),
    nomineeContactRequirement: getStr(fd, 'nomineeContactRequirement') ?? 'either',
    nominationPositions: candidate ? [...new Set(positions)] : [],
    positionSeats: (() => { try { return JSON.parse(getStr(fd, 'positionSeats') ?? '{}') as Record<string, number>; } catch { return {}; } })(),
    requirePurchaseEvidence: candidate && getBool(fd, 'requirePurchaseEvidence'),
    nominationInstructions: getStr(fd, 'nominationInstructions'),
    nominationMode: getStr(fd, 'nominationMode') === 'member' ? ('member' as const) : ('self' as const),
    minNominators: int('minNominators', 2),
    maxNominators: int('maxNominators', 3),
    consentHours: int('consentHours', 72),
    maxOptionSuggestions: int('maxOptionSuggestions', 10),
    liveResults: getBool(fd, 'liveResults'),
  };
}

async function notifyVotersByEmail(electionId: string, type: ElectionLifecycleNotice, resultsPublic = false): Promise<number | null> {
  try {
    const election = await getElection(electionId);
    if (!election) return 0;
    const queued = await queueLifecycleEmailNotice(election, type, resultsPublic);
    if (queued > 0) {
      try {
        await drainOutbox({ electionId, batch: 20 });
      } catch (error) {
        console.error(`[election] ${type} email delivery will continue from the outbox:`, error instanceof Error ? error.message : 'unknown error');
      }
    }
    return queued;
  } catch (error) {
    console.error(`[election] ${type} email notice could not be queued:`, error instanceof Error ? error.message : 'unknown error');
    return null;
  }
}

function lifecycleNoticeSummary(queued: number | null): string {
  if (queued === null) return ' Email notice queueing failed; please check the messaging setup.';
  if (queued === 0) return ' No email notice was needed because no voter has received a voting link by email.';
  return ` Queued ${queued} email notice(s) for voters previously sent a voting link by email.`;
}

function electionDate(value: string | undefined, timezone: string): Date {
  if (!value) throw new AppError('Enter a date and time.');
  try {
    return /(?:Z|[+-]\d{2}:\d{2})$/i.test(value) ? dateSchema.parse(value) : localDateTimeInZone(value, timezone);
  } catch (error) {
    throw new AppError(error instanceof Error ? error.message : 'Enter a valid schedule date and time.');
  }
}

const refresh = (id: string) => {
  revalidatePath('/admin');
  revalidatePath(`/admin/elections/${id}`, 'layout');
};

async function deleteBrandBlobsIfUnreferenced(urls: (string | null | undefined)[]) {
  const candidates = [...new Set(urls.filter((url): url is string => !!url))];
  if (!candidates.length) return;
  const references = await getDb().select({ id: elections.id }).from(elections).where(or(
    inArray(elections.brandingBannerUrl, candidates),
    inArray(elections.brandingLeftLogoUrl, candidates),
    inArray(elections.brandingRightLogoUrl, candidates),
  ));
  if (!references.length) await deleteBlobsByUrl(candidates);
}

async function resolvedOrganisationBranding(organisationId: string, departmentId: string | null, allowArchivedDepartment = false) {
  const db = getDb();
  const [organisation] = await db.select().from(organisations).where(eq(organisations.id, organisationId)).limit(1);
  if (!organisation) throw new AppError('Organisation not found.');
  const [department] = departmentId
    ? await db.select().from(departments).where(and(eq(departments.id, departmentId), eq(departments.organisationId, organisationId), ...(allowArchivedDepartment ? [] : [isNull(departments.archivedAt)]))).limit(1)
    : [null];
  if (departmentId && !department) throw new AppError('Department does not belong to this organisation.');
  return resolveOrganisationBranding(organisation, department, departmentId);
}

export async function refreshElectionBranding(electionId: string, _p: ActionState, _fd: FormData) {
  return run(async () => {
    const { user, election } = await requireElectionAction(electionId, 'election.view');
    if (election.status !== 'draft') throw new AppError('Only draft elections can refresh their branding snapshot.');
    if (!election.organisationId) throw new AppError('This election has no organisation assigned.');
    await requireOrganisationAction(election.organisationId, 'organisation.branding.manage');
    const branding = await resolvedOrganisationBranding(election.organisationId, election.departmentId, true);
    await getDb().update(elections).set(branding).where(eq(elections.id, electionId));
    await logAudit({ actor: user.email, actorId: user.id, action: 'election.branding.refresh', electionId, organisationId: election.organisationId, targetType: 'election', targetId: electionId });
    refresh(electionId);
    return 'Draft election branding refreshed from the current organisation and department settings.';
  });
}

/** Super admin only. */
export async function createElection(_p: ActionState, fd: FormData) {
  return run(async () => {
    const organisationId = getStr(fd, 'organisationId') ?? '';
    if (!isUuid(organisationId)) throw new AppError('Choose an organisation for this election.');
    const db = getDb();
    const [organisation] = await db.select({ id: organisations.id, status: organisations.status }).from(organisations).where(eq(organisations.id, organisationId)).limit(1);
    if (!organisation || organisation.status !== 'active') throw new AppError('Choose an active organisation.');
    const departmentId = getStr(fd, 'departmentId') || null;
    const user = await requireOrganisationAction(organisationId, 'organisation.elections.create');
    const v = electionSchema.parse(electionInput(fd));
    const branding = await resolvedOrganisationBranding(organisationId, departmentId);

    // Claim one credit, create the election and record its assignment atomically.
    const result = await db.execute(sql`
      WITH candidate AS MATERIALIZED (
        SELECT credit.id
        FROM election_entitlements credit
        WHERE credit.organisation_id = ${organisationId}::uuid
          AND credit.source <> 'demo'
          AND credit.status = 'available'
          AND (credit.expires_at IS NULL OR credit.expires_at > now())
          AND NOT EXISTS (
            SELECT 1 FROM elections active
            WHERE active.organisation_id = ${organisationId}::uuid
              AND active.election_kind = 'real'
              AND active.status IN ('draft', 'open', 'closed')
          )
        ORDER BY credit.issued_at, credit.id
        FOR UPDATE SKIP LOCKED
        LIMIT 1
      ), claimed AS (
        UPDATE election_entitlements credit
        SET status = 'reserved', updated_at = now()
        FROM candidate
        WHERE credit.id = candidate.id
        RETURNING credit.id, credit.organisation_id
      ), inserted AS (
        INSERT INTO elections (
          organisation_id, department_id, election_kind,
          branding_mode, branding_logo_layout, branding_banner_url, branding_banner_path,
          branding_left_logo_url, branding_left_logo_path, branding_right_logo_url, branding_right_logo_path,
          branding_org_name, branding_org_address, branding_org_phone, branding_org_email, branding_org_website,
          title, description, type, require_images, opens_at, closes_at, timezone, live_results,
          nominations_enabled, nominations_close_at, nominee_contact_requirement, nomination_positions,
          position_seats, require_purchase_evidence, nomination_instructions, nomination_mode,
          min_nominators, max_nominators, consent_hours, max_option_suggestions
        )
        SELECT
          claimed.organisation_id, ${departmentId}::uuid, 'real',
          ${branding.brandingMode}, ${branding.brandingLogoLayout}, ${branding.brandingBannerUrl}, ${branding.brandingBannerPath},
          ${branding.brandingLeftLogoUrl}, ${branding.brandingLeftLogoPath}, ${branding.brandingRightLogoUrl}, ${branding.brandingRightLogoPath},
          ${branding.brandingOrgName}, ${branding.brandingOrgAddress}, ${branding.brandingOrgPhone}, ${branding.brandingOrgEmail}, ${branding.brandingOrgWebsite},
          ${v.title}, ${v.description ?? null}, ${v.type}, ${v.requireImages}, ${v.opensAt}, ${v.closesAt},
          ${v.timezone}, ${v.liveResults ?? false}, ${v.nominationsEnabled}, ${v.nominationsCloseAt ?? null},
          ${v.nomineeContactRequirement}, ${v.nominationPositions}, ${JSON.stringify(v.positionSeats)}::jsonb,
          ${v.requirePurchaseEvidence}, ${v.nominationInstructions ?? null}, ${v.nominationMode},
          ${v.minNominators}, ${v.maxNominators}, ${v.consentHours}, ${v.maxOptionSuggestions}
        FROM claimed
        RETURNING id, organisation_id
      ), assigned AS (
        INSERT INTO election_entitlement_assignments (entitlement_id, organisation_id, election_id, election_id_snapshot, election_title_snapshot, status)
        SELECT claimed.id, inserted.organisation_id, inserted.id, inserted.id, ${v.title}, 'reserved'
        FROM claimed CROSS JOIN inserted
        RETURNING election_id
      )
      SELECT inserted.id FROM inserted JOIN assigned ON assigned.election_id = inserted.id
    `);
    const row = rowsOf<{ id: string }>(result)[0];
    if (!row) throw new AppError('No paid election entitlement is available, or this organisation already has an active real election. Purchase an entitlement or finish the current election first.', { code: 'ELC_ENTITLEMENT_REQUIRED' });

    const organisationRole = await getOrganisationAdminRole(user, organisationId);
    if (organisationRole === 'election_manager') {
      await db.insert(electionAdmins).values({ electionId: row.id, adminId: user.id, assignedRole: 'election_manager', assignedBy: user.id });
    }

    await logAudit({ actor: user.email, actorId: user.id, action: 'election.create', electionId: row.id, organisationId, meta: { title: v.title, entitlementReserved: true } });
    revalidatePath('/admin');
    redirect(`/admin/elections/${row.id}`);
  });
}

/**
 * Admins and the super admin may edit setup details while the election is a DRAFT.
 * Once OPEN, the only permitted change is extending closes_at (audit-logged).
 * Neither role can touch ballots; admins also cannot change live-results visibility.
 */
export async function updateElection(electionId: string, _p: ActionState, fd: FormData) {
  return run(async () => {
    const { user, election } = await requireElectionAction(electionId);
    const db = getDb();
    const input = electionInput(fd);

    if (election.status === 'open') {
      const v = dateSchema.parse(input.closesAt);
      if (v <= election.closesAt) throw new AppError('While voting is open you can only extend the closing time.');
      await db.batch([
        db.update(elections).set({ closesAt: v }).where(eq(elections.id, electionId)),
        // keep already-issued links valid until the new close time
        db
          .update(voters)
          .set({ tokenExpiresAt: v })
          .where(and(eq(voters.electionId, electionId), eq(voters.hasVoted, false))),
      ]);
      await logAudit({ actor: user.email, action: 'election.extend_close', electionId, meta: { from: election.closesAt.toISOString(), to: v.toISOString() } });
      refresh(electionId);
      return 'Closing time extended.';
    }

    assertDraft(election);
    const v = electionSchema.parse(input);
    if (v.type !== election.type) {
      const existing = await getOptions(electionId);
      if (existing.length > 0) throw new AppError('Remove all options before changing the election type.');
    }
    const liveResults = user.role === 'super_admin' ? (v.liveResults ?? false) : election.liveResults;
    await db.batch([
      db
        .update(elections)
        .set({
          title: v.title,
          description: v.description ?? null,
          type: v.type,
          requireImages: v.requireImages,
          opensAt: v.opensAt,
          closesAt: v.closesAt,
          timezone: v.timezone,
          liveResults,
          nominationsEnabled: v.nominationsEnabled,
          nominationsCloseAt: v.nominationsCloseAt ?? null,
          nomineeContactRequirement: v.nomineeContactRequirement,
          nominationPositions: v.nominationPositions,
          positionSeats: v.positionSeats,
          requirePurchaseEvidence: v.requirePurchaseEvidence,
          nominationInstructions: v.nominationInstructions ?? null,
          nominationMode: v.nominationMode,
          minNominators: v.minNominators,
          maxNominators: v.maxNominators,
          consentHours: v.consentHours,
          maxOptionSuggestions: v.maxOptionSuggestions,
        })
        .where(eq(elections.id, electionId)),
      db
        .update(voters)
        .set({ tokenExpiresAt: v.closesAt })
        .where(and(eq(voters.electionId, electionId), eq(voters.hasVoted, false))),
    ]);
    await logAudit({ actor: user.email, action: 'election.update', electionId, meta: { title: v.title } });
    refresh(electionId);
    return 'Saved.';
  });
}

/** Independent saves for the Details sections; each section validates and writes only its own fields. */
export async function saveElectionSection(electionId: string, section: 'basics' | 'schedule' | 'nominations', _p: ActionState, fd: FormData) {
  return run(async () => {
    const { user, election } = await requireElectionAction(electionId);
    const db = getDb();
    if (section === 'schedule' && election.status === 'open') {
      const closesAt = electionDate(getStr(fd, 'closesAt'), election.timezone);
      if (closesAt <= election.closesAt) throw new AppError('While voting is open you can only extend the closing time.');
      await db.batch([
        db.update(elections).set({ closesAt }).where(eq(elections.id, electionId)),
        db.update(voters).set({ tokenExpiresAt: closesAt }).where(and(eq(voters.electionId, electionId), eq(voters.hasVoted, false))),
      ]);
      await logAudit({ actor: user.email, action: 'election.extend_close', electionId, meta: { from: election.closesAt.toISOString(), to: closesAt.toISOString() } });
      refresh(electionId);
      return 'Closing time extended.';
    }
    assertDraft(election);

    if (section === 'basics') {
      const data = z.object({
        title: z.string().trim().min(3, 'Title must be at least 3 characters.').max(200),
        description: z.string().trim().max(5000).optional(),
        type: z.enum(['candidate', 'poll']),
        requireImages: z.boolean(),
        liveResults: z.boolean().optional(),
      }).strict().parse({
        title: getStr(fd, 'title'), description: getStr(fd, 'description'), type: getStr(fd, 'type'),
        requireImages: getBool(fd, 'requireImages'), liveResults: getBool(fd, 'liveResults'),
      });
      const positions = [...new Set((getStr(fd, 'nominationPositions') ?? '').split(/[\n,]/).map((x) => x.trim()).filter(Boolean))];
      const seats = z.record(z.string().min(1).max(100), z.number().int().min(1).max(100)).parse(JSON.parse(getStr(fd, 'positionSeats') ?? '{}'));
      if (positions.length > 30 || Object.keys(seats).some((position) => !positions.includes(position))) throw new AppError('Seat counts must match the selected positions.');
      if (data.type !== election.type && (await getOptions(electionId)).length > 0) throw new AppError('Remove all options before changing the election type.');
      await db.update(elections).set({ title: data.title, description: data.description || null, type: data.type, requireImages: data.type === 'candidate' && data.requireImages, nominationPositions: data.type === 'candidate' ? positions : [], positionSeats: data.type === 'candidate' ? seats : {}, ...(user.role === 'super_admin' ? { liveResults: data.liveResults ?? false } : {}) }).where(eq(elections.id, electionId));
      await logAudit({ actor: user.email, action: 'election.update_basics', electionId, meta: { title: data.title, type: data.type } });
    } else if (section === 'schedule') {
      const timezone = getStr(fd, 'timezone') ?? election.timezone;
      const opensAt = electionDate(getStr(fd, 'opensAt'), timezone);
      const closesAt = electionDate(getStr(fd, 'closesAt'), timezone);
      if (closesAt <= opensAt) throw new AppError('Closing time must be after the opening time.');
      await db.batch([
        db.update(elections).set({ opensAt, closesAt, timezone }).where(eq(elections.id, electionId)),
        db.update(voters).set({ tokenExpiresAt: closesAt }).where(and(eq(voters.electionId, electionId), eq(voters.hasVoted, false))),
      ]);
      await logAudit({ actor: user.email, action: 'election.update_schedule', electionId, meta: { opensAt: opensAt.toISOString(), closesAt: closesAt.toISOString() } });
    } else {
      const timezone = getStr(fd, 'timezone') ?? election.timezone;
      const parseDate = (value: string | undefined) => value ? electionDate(value, timezone) : undefined;
      const data = z.object({
        nominationsEnabled: z.boolean(), nominationsCloseAt: z.date().optional(),
        nomineeContactRequirement: z.enum(['email', 'phone', 'either']),
        requirePurchaseEvidence: z.boolean(), nominationInstructions: z.string().trim().max(2000).optional(),
        nominationMode: z.enum(['self', 'member']), minNominators: z.number().int().min(1).max(10), maxNominators: z.number().int().min(1).max(10),
        consentHours: z.number().int().min(1).max(720), maxOptionSuggestions: z.number().int().min(1).max(50),
      }).refine((v) => v.minNominators <= v.maxNominators, { message: 'Minimum nominators cannot exceed the maximum.' }).parse({
        nominationsEnabled: getBool(fd, 'nominationsEnabled'), nominationsCloseAt: parseDate(getStr(fd, 'nominationsCloseAt')),
        nomineeContactRequirement: getStr(fd, 'nomineeContactRequirement') ?? election.nomineeContactRequirement,
        requirePurchaseEvidence: election.type === 'candidate' && getBool(fd, 'requirePurchaseEvidence'),
        nominationInstructions: getStr(fd, 'nominationInstructions'), nominationMode: getStr(fd, 'nominationMode') === 'member' ? 'member' : 'self',
        minNominators: Number(getStr(fd, 'minNominators') ?? 2), maxNominators: Number(getStr(fd, 'maxNominators') ?? 3),
        consentHours: Number(getStr(fd, 'consentHours') ?? 72), maxOptionSuggestions: Number(getStr(fd, 'maxOptionSuggestions') ?? 10),
      });
      if (data.nominationsEnabled && data.nominationsCloseAt && data.nominationsCloseAt >= election.opensAt) throw new AppError('Nominations must close before voting opens.');
      await db.update(elections).set({ ...data, nominationInstructions: data.nominationInstructions || null }).where(eq(elections.id, electionId));
      await logAudit({ actor: user.email, action: 'election.update_nominations', electionId, meta: { enabled: data.nominationsEnabled } });
    }
    refresh(electionId);
    return 'Section saved.';
  });
}

/** draft -> open. Available to assigned admins and the super admin. */
export async function launchElection(electionId: string, _p: ActionState, _fd: FormData) {
  return run(async () => {
    const { user, election } = await requireElectionAction(electionId);
    assertDraft(election);
    const db = getDb();
    const opts = await getOptions(electionId);
    const [vc] = await db.select({ n: count() }).from(voters).where(eq(voters.electionId, electionId));
    const [pn] = await db
      .select({ n: count() })
      .from(nominations)
      .where(and(eq(nominations.electionId, electionId), eq(nominations.status, 'pending')));
    const problems = launchProblems({ election, options: opts, voterCount: Number(vc?.n ?? 0), pendingNominations: Number(pn?.n ?? 0), now: new Date() });
    if (problems.length > 0) throw new AppError(problems.join(' '), { code: 'ELC_LAUNCH_BLOCKED' });
    const launched = await db.update(elections)
      .set({ status: 'open' })
      .where(and(eq(elections.id, electionId), eq(elections.status, 'draft')))
      .returning({ id: elections.id });
    if (launched.length === 0) throw new AppError('This election is no longer a draft and could not be launched. Refresh the page to see its current status.');
    const emailNoticesQueued = await notifyVotersByEmail(electionId, 'election_launched');
    await logAudit({ actor: user.email, action: 'election.launch', electionId, meta: { emailNoticesQueued } });
    refresh(electionId);
    return `Election launched. Voting follows the opening and closing times.${lifecycleNoticeSummary(emailNoticesQueued)}`;
  });
}

/** open -> closed. Super admin only (admins cannot influence when results appear). */
export async function closeElection(electionId: string, _p: ActionState, _fd: FormData) {
  return run(async () => {
    const user = await requireSuperAction();
    const res = await getDb()
      .update(elections)
      .set({ status: 'closed' })
      .where(and(eq(elections.id, electionId), eq(elections.status, 'open')))
      .returning({ id: elections.id });
    if (res.length === 0) throw new AppError('Only an open election can be closed.');
    await revokeCodeGrants(electionId); // 4.1: auto-revoked when the election closes
    const emailNoticesQueued = await notifyVotersByEmail(electionId, 'voting_closed');
    await logAudit({ actor: user.email, action: 'election.close', electionId, meta: { emailNoticesQueued } });
    refresh(electionId);
    return `Election closed.${lifecycleNoticeSummary(emailNoticesQueued)}`;
  });
}

/** closed -> published. Super admin only. Irreversible: results become immutable. */
export async function publishElection(electionId: string, _p: ActionState, fd: FormData) {
  return run(async () => {
    const user = await requireSuperAction();
    const resultsPublic = getBool(fd, 'resultsPublic');
    const election = await getElection(electionId);
    if (!election || election.status !== 'closed') throw new AppError('Only a closed election can be published.');
    if (election.electionKind === 'demo') throw new AppError('Demonstration elections cannot be published as official election results.');
    if (election.organisationId) {
      const { publishElectionWithEntitlement } = await import('@/lib/entitlements');
      const published = await publishElectionWithEntitlement(electionId, resultsPublic);
      if (!published) throw new AppError('This election has no valid reserved entitlement and cannot be published.');
    } else {
      // Preserve the existing Super Admin-only flow for legacy, unassigned elections.
      const res = await getDb().update(elections)
        .set({ status: 'published', resultsPublic })
        .where(and(eq(elections.id, electionId), eq(elections.status, 'closed'), isNull(elections.organisationId)))
        .returning({ id: elections.id });
      if (res.length === 0) throw new AppError('Only a closed legacy election can be published.');
    }
    await revokeCodeGrants(electionId);
    const emailNoticesQueued = await notifyVotersByEmail(electionId, 'results_published', resultsPublic);
    await logAudit({ actor: user.email, action: 'election.publish', electionId, meta: { resultsPublic, emailNoticesQueued, entitlementConsumed: !!election.organisationId } });
    revalidatePath(`/results/${electionId}`);
    refresh(electionId);
    return `${resultsPublic ? 'Results published and publicly visible.' : 'Results published (admins only).'}${lifecycleNoticeSummary(emailNoticesQueued)}`;
  });
}

/** Super admin only. Return a not-yet-open election to draft when no ballot was submitted. */
export async function returnElectionToDraft(electionId: string, _p: ActionState, fd: FormData) {
  return run(async () => {
    const user = await requireSuperAction();
    await requireElectionAction(electionId);
    const reason = getStr(fd, 'reason')?.trim() ?? '';
    if (reason.length < 10 || reason.length > 500) throw new AppError('Enter a reason between 10 and 500 characters.');
    const db = getDb();
    const result = await db.execute(sql`
      WITH changed AS (
        UPDATE elections e
        SET status = 'draft', public_vote_token_hash = NULL, public_vote_token_enc = NULL,
            public_token_version = public_token_version + 1
        WHERE e.id = ${electionId}::uuid AND e.status = 'open' AND e.opens_at > now()
          AND NOT EXISTS (SELECT 1 FROM ballots b WHERE b.election_id = e.id AND b.runoff_round_id IS NULL)
          AND NOT EXISTS (SELECT 1 FROM voters v WHERE v.election_id = e.id AND v.has_voted = true)
        RETURNING e.id
      ), links AS (
        UPDATE voters v SET token_hash = NULL, token_expires_at = NULL, invite_status = 'pending'
        FROM changed c WHERE v.election_id = c.id RETURNING v.id
      ), recorded AS (
        INSERT INTO audit_log (actor, action, election_id, meta)
        SELECT ${user.email}, 'election.return_to_draft', c.id,
          jsonb_build_object('reason', ${reason}, 'invalidatedVoterLinks', (SELECT count(*) FROM links))
        FROM changed c RETURNING id
      )
      SELECT c.id FROM changed c CROSS JOIN (SELECT count(*) FROM recorded) audit
    `);
    if (rowsOf<{ id: string }>(result).length === 0) throw new AppError('Only an election that has not opened and has no submitted ballots can return to draft.');
    refresh(electionId);
    return 'Election returned to draft. Existing voting links were invalidated; voter PINs and register entries were retained.';
  });
}

/** Election Manager or super admin may reschedule a closed election only when nobody submitted a ballot. */
export async function rescheduleNoVoteElection(electionId: string, _p: ActionState, fd: FormData) {
  return run(async () => {
    const { user, election } = await requireElectionAction(electionId);
    const reason = getStr(fd, 'reason')?.trim() ?? '';
    if (reason.length < 10 || reason.length > 500) throw new AppError('Enter a reason between 10 and 500 characters.');
    const opensAt = electionDate(getStr(fd, 'opensAt'), election.timezone);
    const closesAt = electionDate(getStr(fd, 'closesAt'), election.timezone);
    if (opensAt <= new Date() || closesAt <= opensAt) throw new AppError('Choose a future opening time and a closing time after it.');
    const result = await getDb().execute(sql`
      WITH changed AS (
        UPDATE elections e
        SET status = 'open', opens_at = ${opensAt}, closes_at = ${closesAt}
        WHERE e.id = ${electionId}::uuid AND e.status = 'closed'
          AND NOT EXISTS (SELECT 1 FROM ballots b WHERE b.election_id = e.id AND b.runoff_round_id IS NULL)
          AND NOT EXISTS (SELECT 1 FROM voters v WHERE v.election_id = e.id AND v.has_voted = true)
        RETURNING e.id, e.opens_at, e.closes_at
      ), links AS (
        UPDATE voters v SET token_expires_at = c.closes_at
        FROM changed c WHERE v.election_id = c.id AND v.has_voted = false RETURNING v.id
      ), recorded AS (
        INSERT INTO audit_log (actor, action, election_id, meta)
        SELECT ${user.email}, 'election.reschedule_no_votes', c.id,
          jsonb_build_object('reason', ${reason}, 'previousOpensAt', ${election.opensAt.toISOString()}, 'previousClosesAt', ${election.closesAt.toISOString()}, 'opensAt', c.opens_at, 'closesAt', c.closes_at, 'timezone', ${election.timezone}, 'eligibleVoters', (SELECT count(*) FROM voters v WHERE v.election_id = c.id), 'updatedLinks', (SELECT count(*) FROM links))
        FROM changed c RETURNING id
      )
      SELECT c.id FROM changed c CROSS JOIN (SELECT count(*) FROM recorded) audit
    `);
    if (rowsOf<{ id: string }>(result).length === 0) throw new AppError('This election cannot be rescheduled: it must be closed and have no submitted ballot or recorded voter participation.');
    let notice = '';
    try {
      const recipients = await getDb().select({ id: voters.id, email: voters.email, phone: voters.phone, name: voters.name, hasVoted: voters.hasVoted })
        .from(voters).where(and(eq(voters.electionId, electionId), eq(voters.hasVoted, false)));
      const queued = await queueMessages({ ...election, opensAt, closesAt }, recipients, 'schedule_update', Date.now());
      notice = ` ${queued.queued} schedule update(s) queued through the election's configured delivery channels.`;
      if (queued.unreachable.length) notice += ` ${queued.unreachable.length} voter(s) have no configured contact route.`;
    } catch (error) {
      console.error('[election] schedule update messages could not be queued:', error instanceof Error ? error.message : 'unknown error');
      notice = ' Schedule update messages could not be queued; use the Invitations page to contact eligible voters.';
    }
    refresh(electionId);
    return `Election rescheduled. Existing eligible voters can use their voting links during the new window.${notice}`;
  });
}

/** Assigned Election Managers may move a launched election's window before it opens, provided no vote exists. */
export async function rescheduleBeforeOpenElection(electionId: string, _p: ActionState, fd: FormData) {
  return run(async () => {
    const { user, election } = await requireElectionAction(electionId);
    const reason = getStr(fd, 'reason')?.trim() ?? '';
    if (reason.length < 10 || reason.length > 500) throw new AppError('Enter a reason between 10 and 500 characters.');
    const opensAt = electionDate(getStr(fd, 'opensAt'), election.timezone);
    const closesAt = electionDate(getStr(fd, 'closesAt'), election.timezone);
    if (opensAt <= new Date() || closesAt <= opensAt) throw new AppError('Choose a future opening time and a closing time after it.');
    const result = await getDb().execute(sql`
      WITH changed AS (
        UPDATE elections e SET opens_at = ${opensAt}, closes_at = ${closesAt}
        WHERE e.id = ${electionId}::uuid AND e.status = 'open' AND e.opens_at > now()
          AND NOT EXISTS (SELECT 1 FROM ballots b WHERE b.election_id = e.id AND b.runoff_round_id IS NULL)
          AND NOT EXISTS (SELECT 1 FROM voters v WHERE v.election_id = e.id AND v.has_voted = true)
        RETURNING e.id, e.opens_at, e.closes_at
      ), links AS (
        UPDATE voters v SET token_expires_at = c.closes_at
        FROM changed c WHERE v.election_id = c.id AND v.has_voted = false RETURNING v.id
      ), recorded AS (
        INSERT INTO audit_log (actor, action, election_id, meta)
        SELECT ${user.email}, 'election.reschedule_before_open', c.id,
          jsonb_build_object('reason', ${reason}, 'previousOpensAt', ${election.opensAt.toISOString()}, 'previousClosesAt', ${election.closesAt.toISOString()}, 'opensAt', c.opens_at, 'closesAt', c.closes_at, 'timezone', ${election.timezone}, 'updatedLinks', (SELECT count(*) FROM links))
        FROM changed c RETURNING id
      )
      SELECT c.id FROM changed c CROSS JOIN (SELECT count(*) FROM recorded) audit
    `);
    if (rowsOf<{ id: string }>(result).length === 0) throw new AppError('This schedule can only be changed before voting opens and before any ballot or participation is recorded.');
    let notice = '';
    try {
      const recipients = await getDb().select({ id: voters.id, email: voters.email, phone: voters.phone, name: voters.name, hasVoted: voters.hasVoted })
        .from(voters).where(and(eq(voters.electionId, electionId), eq(voters.hasVoted, false)));
      const queued = await queueMessages({ ...election, opensAt, closesAt }, recipients, 'schedule_update', Date.now());
      notice = ` ${queued.queued} schedule update(s) queued.`;
      if (queued.unreachable.length) notice += ` ${queued.unreachable.length} voter(s) have no configured contact route.`;
    } catch (error) {
      console.error('[election] schedule update messages could not be queued:', error instanceof Error ? error.message : 'unknown error');
      notice = ' Schedule update messages could not be queued; use the Invitations page to contact eligible voters.';
    }
    refresh(electionId);
    return `Election schedule updated. Voting remains locked until the new opening time.${notice}`;
  });
}

/** Create a clean draft from a finished election's selected reusable setup. */
export async function cloneElectionTemplate(electionId: string, _p: ActionState, fd: FormData) {
  return run(async () => {
    const { user, election: sourceElection } = await requireElectionAction(electionId);
    if (sourceElection.status !== 'closed' && sourceElection.status !== 'published') {
      throw new AppError('Only a closed or published election can be used as a template.', { code: 'TPL_SOURCE_INVALID' });
    }
    if (sourceElection.electionKind !== 'real' || !sourceElection.organisationId) {
      throw new AppError('Only an organisation-owned real election can be cloned into a new paid election.');
    }
    const title = z.string().trim().min(3).max(200).parse(getStr(fd, 'title'));
    const sections = parseElectionCloneSections(fd.getAll('sections'));
    const selected = new Set(sections);
    const timezone = z.string().trim().min(1).max(100).refine(isValidTimeZone, 'Choose a valid timezone.').parse(getStr(fd, 'timezone'));
    const opensAt = electionDate(getStr(fd, 'opensAt'), timezone);
    const closesAt = electionDate(getStr(fd, 'closesAt'), timezone);
    const nominationsEnabled = selected.has('nomination') && sourceElection.nominationsEnabled;
    const nominationsCloseAt = nominationsEnabled ? electionDate(getStr(fd, 'nominationsCloseAt'), timezone) : null;
    const scheduleError = validateElectionCloneSchedule({ opensAt, closesAt, nominationsEnabled, nominationsCloseAt });
    if (scheduleError) throw new AppError(scheduleError);
    const dependencyError = validateElectionCloneDependencies({
      sections,
      voterVerificationMethod: sourceElection.voterVerificationMethod,
      nominatorVerificationMethod: sourceElection.nominatorVerificationMethod,
      contestantVerificationMethod: sourceElection.contestantVerificationMethod,
      contestantEligibility: sourceElection.contestantEligibility,
      sourceNominationsEnabled: sourceElection.nominationsEnabled,
      sourceSharedMembershipIdsEnabled: sourceElection.sharedMembershipIdsEnabled,
    });
    if (dependencyError) throw new AppError(dependencyError);

    const result = await getDb().execute(sql`
      WITH source AS MATERIALIZED (
        SELECT * FROM elections WHERE id = ${electionId}::uuid AND status IN ('closed', 'published')
          AND election_kind = 'real' AND organisation_id IS NOT NULL
      ), candidate AS MATERIALIZED (
        SELECT credit.id, credit.organisation_id
        FROM election_entitlements credit
        JOIN source ON source.organisation_id = credit.organisation_id
        WHERE credit.source <> 'demo' AND credit.status = 'available'
          AND (credit.expires_at IS NULL OR credit.expires_at > now())
          AND NOT EXISTS (
            SELECT 1 FROM elections active
            WHERE active.organisation_id = source.organisation_id
              AND active.election_kind = 'real' AND active.status IN ('draft','open','closed')
          )
        ORDER BY credit.issued_at, credit.id
        FOR UPDATE OF credit SKIP LOCKED LIMIT 1
      ), claimed AS (
        UPDATE election_entitlements credit SET status = 'reserved', updated_at = now()
        FROM candidate WHERE credit.id = candidate.id
        RETURNING credit.id, credit.organisation_id
      ), copied AS (
        INSERT INTO elections (
          organisation_id, election_kind, title, description, type, require_images, opens_at, closes_at, timezone, live_results,
          nominations_enabled, nominations_close_at, nominee_contact_requirement, nomination_positions,
          position_seats, require_purchase_evidence, nomination_instructions, nomination_mode,
          min_nominators, max_nominators, max_candidates_per_nominator, consent_hours, max_option_suggestions,
          voter_verification_method, nominator_verification_method, contestant_verification_method,
          membership_phone_check, membership_number_format, membership_number_max_length,
          shared_membership_ids_enabled, shared_membership_verification_mode, contestant_eligibility,
          branding_mode, branding_logo_layout, branding_banner_url, branding_banner_path,
          branding_left_logo_url, branding_left_logo_path, branding_right_logo_url, branding_right_logo_path,
          branding_org_name, branding_org_address, branding_org_phone, branding_org_email, branding_org_website,
          voter_pin_pattern, voter_pin_length, pin_setup_before_open, allow_otp, delivery_channels, blind_code_delivery,
          sharing_categories, shared_voting_enabled, voting_location, venue_name, venue_lat, venue_lng,
          venue_radius_m, require_geofence, venue_secret_enc
        )
        SELECT
          claimed.organisation_id, 'real', ${title},
          CASE WHEN ${selected.has('information')} THEN source.description ELSE NULL END,
          CASE WHEN ${selected.has('structure')} THEN source.type ELSE 'candidate' END,
          CASE WHEN ${selected.has('structure')} THEN source.require_images ELSE false END,
          ${opensAt}, ${closesAt}, ${timezone},
          CASE WHEN ${selected.has('voting')} THEN source.live_results ELSE false END,
          CASE WHEN ${nominationsEnabled} THEN true ELSE false END,
          ${nominationsCloseAt},
          CASE WHEN ${selected.has('nomination')} THEN source.nominee_contact_requirement ELSE 'email' END,
          CASE WHEN ${selected.has('structure')} THEN source.nomination_positions ELSE ARRAY[]::text[] END,
          CASE WHEN ${selected.has('structure')} THEN source.position_seats ELSE '{}'::jsonb END,
          CASE WHEN ${selected.has('nomination')} THEN source.require_purchase_evidence ELSE false END,
          CASE WHEN ${selected.has('nomination')} THEN source.nomination_instructions ELSE NULL END,
          CASE WHEN ${selected.has('nomination')} THEN source.nomination_mode ELSE 'self' END,
          CASE WHEN ${selected.has('nomination')} THEN source.min_nominators ELSE 2 END,
          CASE WHEN ${selected.has('nomination')} THEN source.max_nominators ELSE 3 END,
          CASE WHEN ${selected.has('nomination')} THEN source.max_candidates_per_nominator ELSE NULL END,
          CASE WHEN ${selected.has('nomination')} THEN source.consent_hours ELSE 72 END,
          CASE WHEN ${selected.has('nomination')} THEN source.max_option_suggestions ELSE 10 END,
          CASE WHEN ${selected.has('voterVerification')} THEN source.voter_verification_method ELSE 'legacy' END,
          CASE WHEN ${selected.has('contestantVerification')} THEN source.nominator_verification_method ELSE 'legacy' END,
          CASE WHEN ${selected.has('contestantVerification')} THEN source.contestant_verification_method ELSE 'legacy' END,
          CASE WHEN ${selected.has('membershipVerification')} THEN source.membership_phone_check ELSE 'otp' END,
          CASE WHEN ${selected.has('membershipVerification')} THEN source.membership_number_format ELSE 'alphanumeric' END,
          CASE WHEN ${selected.has('membershipVerification')} THEN source.membership_number_max_length ELSE 32 END,
          CASE WHEN ${selected.has('membershipVerification')} THEN source.shared_membership_ids_enabled ELSE false END,
          CASE WHEN ${selected.has('membershipVerification')} THEN source.shared_membership_verification_mode ELSE 'strict' END,
          CASE WHEN ${selected.has('contestantVerification')} THEN source.contestant_eligibility ELSE 'legacy' END,
          CASE WHEN ${selected.has('branding')} THEN source.branding_mode ELSE 'none' END,
          CASE WHEN ${selected.has('branding')} THEN source.branding_logo_layout ELSE 'left' END,
          CASE WHEN ${selected.has('branding')} THEN source.branding_banner_url ELSE NULL END,
          CASE WHEN ${selected.has('branding')} THEN source.branding_banner_path ELSE NULL END,
          CASE WHEN ${selected.has('branding')} THEN source.branding_left_logo_url ELSE NULL END,
          CASE WHEN ${selected.has('branding')} THEN source.branding_left_logo_path ELSE NULL END,
          CASE WHEN ${selected.has('branding')} THEN source.branding_right_logo_url ELSE NULL END,
          CASE WHEN ${selected.has('branding')} THEN source.branding_right_logo_path ELSE NULL END,
          CASE WHEN ${selected.has('branding')} THEN source.branding_org_name ELSE NULL END,
          CASE WHEN ${selected.has('branding')} THEN source.branding_org_address ELSE NULL END,
          CASE WHEN ${selected.has('branding')} THEN source.branding_org_phone ELSE NULL END,
          CASE WHEN ${selected.has('branding')} THEN source.branding_org_email ELSE NULL END,
          CASE WHEN ${selected.has('branding')} THEN source.branding_org_website ELSE NULL END,
          CASE WHEN ${selected.has('pin')} THEN source.voter_pin_pattern ELSE 'numeric' END,
          CASE WHEN ${selected.has('pin')} THEN source.voter_pin_length ELSE 6 END,
          CASE WHEN ${selected.has('pin')} THEN source.pin_setup_before_open ELSE false END,
          CASE WHEN ${selected.has('pin')} THEN source.allow_otp ELSE true END,
          CASE WHEN ${selected.has('pin')} THEN source.delivery_channels ELSE ARRAY['email']::text[] END,
          CASE WHEN ${selected.has('pin')} THEN source.blind_code_delivery ELSE false END,
          CASE WHEN ${selected.has('sharing')} THEN source.sharing_categories ELSE '{}'::jsonb END,
          false, 'anywhere', NULL, NULL, NULL, NULL, false, NULL
        FROM source CROSS JOIN claimed
        RETURNING id, organisation_id
      ), assigned AS (
        INSERT INTO election_entitlement_assignments (entitlement_id, organisation_id, election_id, election_id_snapshot, election_title_snapshot, status)
        SELECT claimed.id, copied.organisation_id, copied.id, copied.id, ${title}, 'reserved'
        FROM claimed CROSS JOIN copied
        RETURNING election_id
      ), recorded AS (
        INSERT INTO audit_log (actor, action, election_id, meta)
        SELECT ${user.email}, 'election.clone_template', copied.id,
          jsonb_build_object(
            'sourceElectionId', source.id,
            'sourceElectionTitle', source.title,
            'newElectionId', copied.id,
            'newElectionTitle', ${title},
            'selectedSections', ${JSON.stringify(sections)}::jsonb,
            'newSchedule', jsonb_build_object(
              'opensAt', ${opensAt},
              'closesAt', ${closesAt},
              'timezone', ${timezone},
              'nominationsCloseAt', ${nominationsCloseAt}
            ),
            'copiedData', 'selected setup only'
          )
        FROM copied CROSS JOIN source JOIN assigned ON assigned.election_id = copied.id
        RETURNING id
      )
      SELECT copied.id FROM copied CROSS JOIN recorded JOIN assigned ON assigned.election_id = copied.id
    `);
    const created = rowsOf<{ id: string }>(result)[0];
    if (!created) throw new AppError('No paid election entitlement is available, or this organisation already has an active real election. The source must also be an organisation-owned real election.', { code: 'ELC_ENTITLEMENT_REQUIRED' });
    revalidatePath('/admin');
    redirect(`/admin/elections/${created.id}`);
  });
}

/** Draft elections only. Removes the election and every stored image. */
export async function deleteElection(electionId: string, _p: ActionState, fd: FormData) {
  return run(async () => {
    const user = await requireSuperAction();
    const { election } = await requireElectionAction(electionId);
    assertDraft(election);
    if (getStr(fd, 'confirmTitle') !== election.title) throw new AppError('Type the election title exactly to confirm.');
    const db = getDb();
    const opts = await db.select({ u: options.imageUrl }).from(options).where(eq(options.electionId, electionId));
    const noms = await db
      .select({ p: nominations.photoUrl, r: nominations.receiptUrl })
      .from(nominations)
      .where(eq(nominations.electionId, electionId));
    const deletion = await db.execute(sql`
      WITH target AS MATERIALIZED (
        SELECT id FROM elections
        WHERE id = ${electionId}::uuid AND status = 'draft'
        FOR UPDATE
      ), released AS (
        UPDATE election_entitlement_assignments a
        SET status = 'released', election_id = NULL, released_at = now(),
            release_reason = 'Draft election deleted by Super Admin', updated_at = now()
        FROM target t
        WHERE a.election_id = t.id AND a.status = 'reserved'
        RETURNING a.entitlement_id
      ), restored AS (
        UPDATE election_entitlements e
        SET status = 'available', updated_at = now()
        FROM released r
        WHERE e.id = r.entitlement_id AND e.status = 'reserved'
        RETURNING e.id
      ), deleted AS (
        DELETE FROM elections e
        USING target t
        WHERE e.id = t.id
          AND (
            NOT EXISTS (SELECT 1 FROM election_entitlement_assignments a WHERE a.election_id_snapshot = e.id AND a.status = 'reserved')
            OR EXISTS (SELECT 1 FROM restored)
          )
        RETURNING e.id
      )
      SELECT id FROM deleted
    `);
    if (rowsOf<{ id: string }>(deletion).length !== 1) {
      throw new AppError('The draft election could not be deleted safely. Its entitlement has not been released.');
    }
    await deleteBlobsByUrl([
      ...opts.map((o) => o.u),
      ...noms.flatMap((n) => [n.p, n.r]),
    ]);
    await deleteBrandBlobsIfUnreferenced([
      election.brandingBannerUrl,
      election.brandingLeftLogoUrl,
      election.brandingRightLogoUrl,
    ]);
    await logAudit({ actor: user.email, action: 'election.delete', electionId, meta: { title: election.title } });
    revalidatePath('/admin');
    redirect('/admin');
  });
}

/** Replace the set of delegated admins assigned to an election. Super admin only. */
export async function setElectionAdmins(electionId: string, _p: ActionState, fd: FormData) {
  return run(async () => {
    const { user, election } = await requireElectionAction(electionId, 'election.personnel.manage');
    const ids = fd.getAll('adminIds').filter((x): x is string => typeof x === 'string' && isUuid(x));
    const db = getDb();
    const valid = ids.length > 0 && election.organisationId ? await db.select({ id: admins.id, email: admins.email, name: admins.name, role: adminOrganisationAssignments.role }).from(admins)
      .innerJoin(adminOrganisationAssignments, and(eq(adminOrganisationAssignments.adminId, admins.id), eq(adminOrganisationAssignments.organisationId, election.organisationId), eq(adminOrganisationAssignments.status, 'active')))
       .where(and(inArray(admins.id, ids), inArray(adminOrganisationAssignments.role, ['election_manager', 'assistant_election_manager']), lte(adminOrganisationAssignments.effectiveAt, new Date()), or(isNull(adminOrganisationAssignments.expiresAt), gt(adminOrganisationAssignments.expiresAt, new Date())), eq(admins.isActive, true), eq(admins.accountStatus, 'active'))) : [];
    // Conflict of interest (4.2): a candidate cannot manage their own election.
    const candidates = await candidateEmails(election.id);
    const clash = valid.find((a) => candidates.has(a.email.toLowerCase()));
    if (clash) throw new AppError('A candidate in this election cannot be assigned as its manager.');
    // Keep existing rows (and their code-distribution grants); add new ones; remove the rest.
    const keep = new Set(valid.map((a) => a.id));
    const current = await db.select({ adminId: electionAdmins.adminId, assignedRole: electionAdmins.assignedRole }).from(electionAdmins).where(eq(electionAdmins.electionId, election.id));
    const currentById = new Map(current.map((row) => [row.adminId, row.assignedRole]));
    const drop = current.map((c) => c.adminId).filter((id) => !keep.has(id));
    const removed = drop.length ? await db.select({ id: admins.id, email: admins.email, name: admins.name, role: admins.role }).from(admins).where(inArray(admins.id, drop)) : [];
    const history = [
      ...valid.filter((account) => currentById.get(account.id) !== account.role).map((account) => ({
        electionId: election.id, organisationId: election.organisationId, subjectAdminId: account.id,
        subjectEmail: account.email, subjectName: account.name, assignedRole: account.role as 'election_manager' | 'assistant_election_manager',
        actorAdminId: user.id, actorEmail: user.email, eventType: 'assignment_activated', details: { assignedRole: account.role },
      })),
      ...removed.map((account) => ({
        electionId: election.id, organisationId: election.organisationId, subjectAdminId: account.id,
        subjectEmail: account.email, subjectName: account.name, assignedRole: currentById.get(account.id),
        actorAdminId: user.id, actorEmail: user.email, eventType: 'assignment_revoked', details: { previousRole: currentById.get(account.id) },
      })),
    ];
    if (history.length) await db.insert(electionPersonnelEvents).values(history);
    if (drop.length) await db.delete(electionAdmins).where(and(eq(electionAdmins.electionId, election.id), inArray(electionAdmins.adminId, drop)));
    if (valid.length) await db.insert(electionAdmins).values(valid.map((a) => ({ electionId: election.id, adminId: a.id, assignedRole: a.role as 'election_manager' | 'assistant_election_manager', assignedBy: user.id, status: 'active' as const, effectiveAt: new Date() })))
      .onConflictDoUpdate({ target: [electionAdmins.electionId, electionAdmins.adminId], set: { assignedRole: sql`excluded.assigned_role`, assignedBy: user.id, status: 'active', effectiveAt: new Date() } });
    await logAudit({ actor: user.email, actorId: user.id, action: 'election.set_admins', electionId, organisationId: election.organisationId, meta: { managerIds: valid.map((a) => a.id), removedManagerIds: drop } });
    refresh(electionId);
    return 'Admin assignments saved.';
  });
}
