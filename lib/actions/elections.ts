'use server';

import { and, count, eq, inArray } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { AppError, getBool, getStr, run, type ActionState } from '@/lib/action-utils';
import { logAudit } from '@/lib/audit';
import { requireElectionAction, requireSuperAction } from '@/lib/authz';
import { deleteBlobsByUrl } from '@/lib/blob';
import { isOwnUpload } from '@/lib/upload-policy';
import { imageDimensions } from '@/lib/image-dimensions';
import { getDb } from '@/lib/db/client';
import { getOptions, isUuid } from '@/lib/db/queries';
import { admins, electionAdmins, elections, nominations, options, voters } from '@/lib/db/schema';
import { assertDraft, launchProblems } from '@/lib/election-rules';
import { candidateEmails, revokeCodeGrants } from '@/lib/grants';
import { dateSchema, electionSchema } from '@/lib/validators';
import { z } from 'zod';

function electionInput(fd: FormData) {
  const positions = (getStr(fd, 'nominationPositions') ?? '')
    .split(/[\n,]/)
    .map((s) => s.trim())
    .filter(Boolean);
  const type = getStr(fd, 'type');
  const candidate = type === 'candidate';
  const int = (key: string, fallback: number) => {
    const n = Number.parseInt(getStr(fd, key) ?? '', 10);
    return Number.isFinite(n) ? n : fallback;
  };
  return {
    title: getStr(fd, 'title'),
    description: getStr(fd, 'description'),
    type,
    requireImages: candidate && getBool(fd, 'requireImages'),
    opensAt: getStr(fd, 'opensAt'),
    closesAt: getStr(fd, 'closesAt'),
    nominationsEnabled: getBool(fd, 'nominationsEnabled'),
    nominationsCloseAt: getStr(fd, 'nominationsCloseAt'),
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

const refresh = (id: string) => {
  revalidatePath('/admin');
  revalidatePath(`/admin/elections/${id}`, 'layout');
};

async function validateBrandAsset(electionId: string, url: string | undefined, path: string | undefined, minWidth: number, minHeight: number) {
  if (!url && !path) return null;
  if (!url || !path || !isOwnUpload('branding', electionId, url, path)) {
    throw new AppError('Please upload the image again; this file is not a valid election branding upload.');
  }
  const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new AppError('Could not verify the uploaded image. Please upload it again.');
  const type = response.headers.get('content-type')?.split(';')[0];
  if (type !== 'image/jpeg' && type !== 'image/png') throw new AppError('Branding images must be JPEG or PNG.');
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length > 2 * 1024 * 1024) throw new AppError('Branding images must be no larger than 2 MB.');
  const size = imageDimensions(bytes);
  if (!size || size.width < minWidth || size.height < minHeight) {
    throw new AppError(`Image must be at least ${minWidth} × ${minHeight} pixels.`);
  }
  return { url, path };
}

/** Election managers can update report and nomination-form branding at any stage. */
export async function saveElectionBranding(electionId: string, _p: ActionState, fd: FormData) {
  return run(async () => {
    const { user, election } = await requireElectionAction(electionId);
    const mode = getStr(fd, 'brandingMode') ?? 'none';
    const layout = getStr(fd, 'brandingLogoLayout') ?? 'left';
      if (!['none', 'banner', 'logos', 'letterhead'].includes(mode) || !['left', 'right', 'both'].includes(layout)) {
      throw new AppError('Choose a valid branding layout.');
    }
      const orgName = getStr(fd, 'brandingOrgName')?.trim() || null;
      const orgAddress = getStr(fd, 'brandingOrgAddress')?.trim() || null;
      const orgPhone = getStr(fd, 'brandingOrgPhone')?.trim() || null;
      const orgEmail = getStr(fd, 'brandingOrgEmail')?.trim() || null;
      const orgWebsite = getStr(fd, 'brandingOrgWebsite')?.trim() || null;
      if ((orgName?.length ?? 0) > 160 || (orgAddress?.length ?? 0) > 300 || (orgPhone?.length ?? 0) > 40 || (orgEmail?.length ?? 0) > 254 || (orgWebsite?.length ?? 0) > 200) throw new AppError('Organization branding details exceed the allowed length.');
      if (orgEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(orgEmail)) throw new AppError('Enter a valid organization email address.');
      if (orgWebsite && !/^https?:\/\//i.test(orgWebsite)) throw new AppError('Website must begin with http:// or https://.');
      if (mode === 'letterhead' && !orgName) throw new AppError('Enter the organization name for the letterhead.');
    const bannerUrl = getStr(fd, 'brandingBannerUrl');
    const bannerPath = getStr(fd, 'brandingBannerPath');
    const leftUrl = getStr(fd, 'brandingLeftLogoUrl');
    const leftPath = getStr(fd, 'brandingLeftLogoPath');
    const rightUrl = getStr(fd, 'brandingRightLogoUrl');
    const rightPath = getStr(fd, 'brandingRightLogoPath');
    const banner = await validateBrandAsset(electionId, bannerUrl, bannerPath, 1600, 400);
    const left = await validateBrandAsset(electionId, leftUrl, leftPath, 120, 60);
    const right = await validateBrandAsset(electionId, rightUrl, rightPath, 120, 60);
    if (mode === 'banner' && !banner) throw new AppError('Upload a banner before saving this layout.');
    if (mode === 'logos' && layout !== 'right' && !left) throw new AppError('Upload the left logo before saving this layout.');
    if (mode === 'logos' && layout !== 'left' && !right) throw new AppError('Upload the right logo before saving this layout.');

    await getDb().update(elections).set({
        brandingMode: mode as 'none' | 'banner' | 'logos' | 'letterhead',
      brandingLogoLayout: layout as 'left' | 'right' | 'both',
      brandingBannerUrl: banner?.url ?? null,
      brandingBannerPath: banner?.path ?? null,
      brandingLeftLogoUrl: left?.url ?? null,
      brandingLeftLogoPath: left?.path ?? null,
      brandingRightLogoUrl: right?.url ?? null,
      brandingRightLogoPath: right?.path ?? null,
        brandingOrgName: orgName,
        brandingOrgAddress: orgAddress,
        brandingOrgPhone: orgPhone,
        brandingOrgEmail: orgEmail,
        brandingOrgWebsite: orgWebsite,
    }).where(eq(elections.id, electionId));

    const retained = new Set([banner?.url, left?.url, right?.url].filter(Boolean));
    await deleteBlobsByUrl([
      election.brandingBannerUrl,
      election.brandingLeftLogoUrl,
      election.brandingRightLogoUrl,
    ].filter((url) => !!url && !retained.has(url)));
    await logAudit({ actor: user.email, action: 'election.branding.update', electionId, meta: { mode, layout } });
    revalidatePath(`/admin/elections/${electionId}`);
    revalidatePath(`/nominate/${electionId}`);
    return 'Election branding saved.';
  });
}

/** Super admin only. */
export async function createElection(_p: ActionState, fd: FormData) {
  return run(async () => {
    const user = await requireSuperAction();
    const v = electionSchema.parse(electionInput(fd));
    const db = getDb();
    const [row] = await db
      .insert(elections)
      .values({
        title: v.title,
        description: v.description ?? null,
        type: v.type,
        requireImages: v.requireImages,
        opensAt: v.opensAt,
        closesAt: v.closesAt,
        liveResults: v.liveResults ?? false,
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
      .returning({ id: elections.id });
    if (!row) throw new AppError('Could not create the election.');

    const adminIds = fd.getAll('adminIds').filter((x): x is string => typeof x === 'string' && isUuid(x));
    if (adminIds.length > 0) {
      const valid = await db.select({ id: admins.id }).from(admins).where(inArray(admins.id, adminIds));
      if (valid.length > 0) {
        await db.insert(electionAdmins).values(valid.map((a) => ({ electionId: row.id, adminId: a.id })));
      }
    }
    await logAudit({ actor: user.email, action: 'election.create', electionId: row.id, meta: { title: v.title, assignedAdmins: adminIds.length } });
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
      const closesAt = dateSchema.parse(getStr(fd, 'closesAt'));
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
      const opensAt = dateSchema.parse(getStr(fd, 'opensAt'));
      const closesAt = dateSchema.parse(getStr(fd, 'closesAt'));
      if (closesAt <= opensAt) throw new AppError('Closing time must be after the opening time.');
      await db.batch([
        db.update(elections).set({ opensAt, closesAt }).where(eq(elections.id, electionId)),
        db.update(voters).set({ tokenExpiresAt: closesAt }).where(and(eq(voters.electionId, electionId), eq(voters.hasVoted, false))),
      ]);
      await logAudit({ actor: user.email, action: 'election.update_schedule', electionId, meta: { opensAt: opensAt.toISOString(), closesAt: closesAt.toISOString() } });
    } else {
      const parseDate = (value: string | undefined) => value ? dateSchema.parse(value) : undefined;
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
    if (problems.length > 0) throw new AppError(problems.join(' '));
    await db.update(elections).set({ status: 'open' }).where(and(eq(elections.id, electionId), eq(elections.status, 'draft')));
    await logAudit({ actor: user.email, action: 'election.launch', electionId });
    refresh(electionId);
    return 'Election launched. Voting follows the opening and closing times.';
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
    await logAudit({ actor: user.email, action: 'election.close', electionId });
    refresh(electionId);
    return 'Election closed.';
  });
}

/** closed -> published. Super admin only. Irreversible: results become immutable. */
export async function publishElection(electionId: string, _p: ActionState, fd: FormData) {
  return run(async () => {
    const user = await requireSuperAction();
    const resultsPublic = getBool(fd, 'resultsPublic');
    const res = await getDb()
      .update(elections)
      .set({ status: 'published', resultsPublic })
      .where(and(eq(elections.id, electionId), eq(elections.status, 'closed')))
      .returning({ id: elections.id });
    if (res.length === 0) throw new AppError('Only a closed election can be published.');
    await revokeCodeGrants(electionId);
    await logAudit({ actor: user.email, action: 'election.publish', electionId, meta: { resultsPublic } });
    revalidatePath(`/results/${electionId}`); // drop any cached "not available" page
    refresh(electionId);
    return resultsPublic ? 'Results published and publicly visible.' : 'Results published (admins only).';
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
    await db.delete(elections).where(eq(elections.id, electionId));
    await deleteBlobsByUrl([
      ...opts.map((o) => o.u),
      ...noms.flatMap((n) => [n.p, n.r]),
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
    const user = await requireSuperAction();
    const { election } = await requireElectionAction(electionId);
    const ids = fd.getAll('adminIds').filter((x): x is string => typeof x === 'string' && isUuid(x));
    const db = getDb();
    const valid = ids.length > 0 ? await db.select({ id: admins.id, email: admins.email }).from(admins).where(inArray(admins.id, ids)) : [];
    // Conflict of interest (4.2): a candidate cannot manage their own election.
    const candidates = await candidateEmails(election.id);
    const clash = valid.find((a) => candidates.has(a.email.toLowerCase()));
    if (clash) throw new AppError('A candidate in this election cannot be assigned as its manager.');
    // Keep existing rows (and their code-distribution grants); add new ones; remove the rest.
    const keep = new Set(valid.map((a) => a.id));
    const current = await db.select({ a: electionAdmins.adminId }).from(electionAdmins).where(eq(electionAdmins.electionId, election.id));
    const drop = current.map((c) => c.a).filter((id) => !keep.has(id));
    if (drop.length) await db.delete(electionAdmins).where(and(eq(electionAdmins.electionId, election.id), inArray(electionAdmins.adminId, drop)));
    if (valid.length) await db.insert(electionAdmins).values(valid.map((a) => ({ electionId: election.id, adminId: a.id }))).onConflictDoNothing();
    await logAudit({ actor: user.email, action: 'election.set_admins', electionId, meta: { count: valid.length } });
    refresh(electionId);
    return 'Admin assignments saved.';
  });
}
