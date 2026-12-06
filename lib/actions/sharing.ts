'use server';

import { and, count, eq, isNotNull, sql } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { AppError, getBool, getStr, run, type ActionState } from '@/lib/action-utils';
import { logAudit } from '@/lib/audit';
import { requireElectionAction, requireSuperAction } from '@/lib/authz';
import { encrypt } from '@/lib/crypto';
import { getDb, rowsOf } from '@/lib/db/client';
import { isUuid } from '@/lib/db/queries';
import { admins, electionAdmins, elections, voters } from '@/lib/db/schema';
import { assertDraft } from '@/lib/election-rules';
import { candidateEmails, requireCodeDistributor } from '@/lib/grants';
import { availableChannels, validateDeliveryChannels } from '@/lib/messaging/channels';
import { drainOutbox, queueMessages } from '@/lib/messaging/outbox';
import { generateToken, hashToken } from '@/lib/tokens';
import { newVenueSecret } from '@/lib/venue';

export const SHARE_CATEGORIES = ['announcement', 'voting', 'nomination', 'contestants', 'results', 'outcome'] as const;
export type ShareCategory = typeof SHARE_CATEGORIES[number];

/** Sharing configuration can be changed at any lifecycle stage. Managers may share; super admins configure categories. */
export async function saveSharingCategories(electionId: string, _p: ActionState, fd: FormData) {
  return run(async () => {
    const user = await requireSuperAction();
    const { election } = await requireElectionAction(electionId);
    const next = Object.fromEntries(SHARE_CATEGORIES.map((category) => [category, fd.get(category) === 'on']));
    const previous = election.sharingCategories ?? {};
    await getDb().update(elections).set({ sharingCategories: next }).where(eq(elections.id, electionId));
    for (const category of SHARE_CATEGORIES) {
      const was = previous[category] === true;
      const now = next[category] === true;
      if (was !== now) await logAudit({ actor: user.email, action: now ? 'sharing.category.enable' : 'sharing.category.disable', electionId, meta: { category, previous: was, next: now } });
    }
    refresh(electionId);
    return 'Sharing settings saved.';
  });
}

export async function requireShareCategory(electionId: string, category: ShareCategory) {
  const { user, election } = await requireElectionAction(electionId);
  if (election.sharingCategories?.[category] !== true) throw new AppError('Sharing is not enabled for this category.');
  return { user, election };
}

const refresh = (id: string) => revalidatePath(`/admin/elections/${id}`, 'layout');

// ---------------- Shared link (super admin only) ----------------

/** Toggle shared voting. Enabling after the election opened is blocked; disabling is always allowed. */
export async function setSharedVoting(electionId: string, enabled: boolean, _p: ActionState, _fd: FormData) {
  return run(async () => {
    const user = await requireSuperAction();
    const { election } = await requireElectionAction(electionId);
    const db = getDb();
    if (enabled) {
      assertDraft(election); // blocked once open
      const set: Partial<typeof elections.$inferInsert> = { sharedVotingEnabled: true };
      if (!election.publicVoteTokenHash) {
        const raw = generateToken();
        set.publicVoteTokenHash = hashToken(raw);
        set.publicVoteTokenEnc = encrypt(raw);
      }
      await db.update(elections).set(set).where(eq(elections.id, electionId));
    } else {
      // Bump the version too: every outstanding claim session dies immediately.
      await db.update(elections).set({ sharedVotingEnabled: false, publicTokenVersion: sql`${elections.publicTokenVersion} + 1` }).where(eq(elections.id, electionId));
    }
    await logAudit({ actor: user.email, action: enabled ? 'shared.enable' : 'shared.disable', electionId });
    refresh(electionId);
    return enabled ? 'Shared voting enabled.' : 'Shared voting disabled; active sessions ended.';
  });
}

/** Rotate: new token + hash + ciphertext, version+1 (invalidates every claim session). */
export async function rotateSharedLink(electionId: string, _p: ActionState, _fd: FormData) {
  return run(async () => {
    const user = await requireSuperAction();
    await requireElectionAction(electionId);
    const raw = generateToken();
    const res = await getDb()
      .update(elections)
      .set({ publicVoteTokenHash: hashToken(raw), publicVoteTokenEnc: encrypt(raw), publicTokenVersion: sql`${elections.publicTokenVersion} + 1` })
      .where(and(eq(elections.id, electionId), eq(elections.sharedVotingEnabled, true)))
      .returning({ id: elections.id });
    if (res.length === 0) throw new AppError('Enable shared voting first.');
    await logAudit({ actor: user.email, action: 'shared.rotate', electionId });
    refresh(electionId);
    return 'Shared link rotated. The old link and all active sessions stopped working.';
  });
}

// ---------------- Delivery channels / OTP / blind mode ----------------

/** Managers and super admin, draft only. The server re-validates against configured providers. */
export async function saveChannels(electionId: string, _p: ActionState, fd: FormData) {
  return run(async () => {
    const { user, election } = await requireElectionAction(electionId);
    assertDraft(election);
    const preset = getStr(fd, 'preset') ?? 'email';
    const order = (getStr(fd, 'order') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    const checked = new Set(fd.getAll('channels').map(String));
    const requested = preset === 'multichannel' ? order.filter((c) => checked.has(c)) : [preset];
    if (preset === 'multichannel' && requested.length < 2) throw new AppError('Multichannel needs at least two channels.');
    const v = validateDeliveryChannels(requested, availableChannels());
    if (!v.ok) throw new AppError(v.error);
    const allowOtp = getBool(fd, 'allowOtp');
    const pinSetupBeforeOpen = getBool(fd, 'pinSetupBeforeOpen');
    const voterPinPattern = getStr(fd, 'voterPinPattern') === 'alphanumeric' ? 'alphanumeric' : 'numeric';
    const voterPinLength = Number(getStr(fd, 'voterPinLength'));
    if (!Number.isInteger(voterPinLength) || voterPinLength < 4 || voterPinLength > 8) throw new AppError('PIN length must be between 4 and 8.');
    if (voterPinPattern !== election.voterPinPattern || voterPinLength !== election.voterPinLength) {
      const [configuredVoters] = await getDb().select({ n: count() }).from(voters).where(and(eq(voters.electionId, electionId), isNotNull(voters.voterPinHash)));
      if ((configuredVoters?.n ?? 0) > 0) throw new AppError('PIN rules cannot change after voters have set a PIN. Let them change their PIN individually, or create a new election with the new rules.');
    }
    if (pinSetupBeforeOpen && !allowOtp && election.voterVerificationMethod === 'legacy') {
      throw new AppError('Pre-election PIN setup for this election needs one-time-code verification enabled.');
    }
    await getDb().update(elections).set({ deliveryChannels: v.channels, allowOtp, pinSetupBeforeOpen, voterPinPattern, voterPinLength }).where(eq(elections.id, electionId));
    await logAudit({ actor: user.email, action: 'channels.set', electionId, meta: { channels: v.channels, voterPinPattern, voterPinLength } });
    refresh(electionId);
    return 'Delivery channels saved.';
  });
}

/** Super admin only. Turning it off later does not reveal existing codes. */
export async function setBlindMode(electionId: string, enabled: boolean, _p: ActionState, _fd: FormData) {
  return run(async () => {
    const user = await requireSuperAction();
    const { election } = await requireElectionAction(electionId);
    assertDraft(election);
    await getDb().update(elections).set({ blindCodeDelivery: enabled }).where(eq(elections.id, electionId));
    await logAudit({ actor: user.email, action: enabled ? 'blind.enable' : 'blind.disable', electionId });
    refresh(electionId);
    return enabled ? 'Blind code distribution on: nobody can see or export codes.' : 'Blind code distribution off.';
  });
}

// ---------------- Venue settings (managers + super, draft) ----------------

export async function saveVenue(electionId: string, _p: ActionState, fd: FormData) {
  return run(async () => {
    const { user, election } = await requireElectionAction(electionId);
    assertDraft(election); // cannot change once open
    const venueOnly = getStr(fd, 'votingLocation') === 'venue_only';
    const geofence = venueOnly && getBool(fd, 'requireGeofence');
    const num = (k: string) => {
      const s = getStr(fd, k);
      return s ? Number(s) : null;
    };
    const lat = num('venueLat');
    const lng = num('venueLng');
    const radius = num('venueRadiusM') ?? 150;
    if (geofence && (lat == null || lng == null || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180)) {
      throw new AppError('Enter the venue latitude and longitude to use the geofence.');
    }
    if (!Number.isFinite(radius) || radius < 20 || radius > 5000) throw new AppError('Radius must be between 20 and 5000 metres.');
    await getDb()
      .update(elections)
      .set({
        votingLocation: venueOnly ? 'venue_only' : 'anywhere',
        venueName: getStr(fd, 'venueName') ?? null,
        venueLat: lat,
        venueLng: lng,
        venueRadiusM: radius,
        requireGeofence: geofence,
        venueSecretEnc: venueOnly ? (election.venueSecretEnc ?? encrypt(newVenueSecret())) : election.venueSecretEnc,
      })
      .where(eq(elections.id, electionId));
    await logAudit({ actor: user.email, action: 'venue.save', electionId, meta: { venueOnly, geofence } });
    refresh(electionId);
    return 'Venue settings saved.';
  });
}

/** Manager records a reason; one voter may then verify and cast without the presence cookie for 15 minutes, once. */
export async function grantPresenceOverride(electionId: string, _p: ActionState, fd: FormData) {
  return run(async () => {
    const { user, election } = await requireElectionAction(electionId);
    if (election.votingLocation !== 'venue_only') throw new AppError('This election is not venue-only.');
    const reason = (getStr(fd, 'reason') ?? '').trim();
    if (reason.length < 5) throw new AppError('A reason is required (at least 5 characters).');
    const voterId = getStr(fd, 'voterId') ?? '';
    if (!isUuid(voterId)) throw new AppError('Choose a voter.');
    const [v] = await getDb().select({ id: voters.id, hasVoted: voters.hasVoted }).from(voters).where(and(eq(voters.id, voterId), eq(voters.electionId, electionId))).limit(1);
    if (!v) throw new AppError('Voter not found.');
    if (v.hasVoted) throw new AppError('This voter has already voted.');
    await getDb().execute(sql`INSERT INTO presence_overrides (election_id, voter_id, granted_by, reason, expires_at)
      VALUES (${electionId}, ${voterId}, ${user.id}, ${reason.slice(0, 300)}, now() + interval '15 minutes')`);
    await logAudit({ actor: user.email, action: 'presence.override', electionId, meta: { reason: reason.slice(0, 300) } });
    return 'Override granted for 15 minutes (single use).';
  });
}

// ---------------- Access-code grant (super admin only) ----------------

export async function setCodeGrant(electionId: string, adminId: string, enabled: boolean, _p: ActionState, _fd: FormData) {
  return run(async () => {
    const user = await requireSuperAction();
    const { election } = await requireElectionAction(electionId);
    if (election.status !== 'draft' && election.status !== 'open') throw new AppError('Grants are not possible after an election closes.');
    if (!isUuid(adminId)) throw new AppError('Admin not found.');
    const db = getDb();
    const [a] = await db.select({ email: admins.email }).from(admins).where(eq(admins.id, adminId)).limit(1);
    if (!a) throw new AppError('Admin not found.');
    if (enabled && (await candidateEmails(electionId)).has(a.email.toLowerCase())) {
      throw new AppError('A candidate in this election cannot be granted access-code distribution.');
    }
    const res = await db
      .update(electionAdmins)
      .set({ canDistributeAccessCodes: enabled, grantedBy: enabled ? user.id : null })
      .where(and(eq(electionAdmins.electionId, electionId), eq(electionAdmins.adminId, adminId)))
      .returning({ id: electionAdmins.adminId });
    if (res.length === 0) throw new AppError('Assign this admin to the election first.');
    await logAudit({ actor: user.email, action: enabled ? 'codes.grant' : 'codes.revoke', electionId, meta: { adminId } });
    refresh(electionId);
    return enabled ? 'Grant enabled.' : 'Grant revoked.';
  });
}

// ---------------- Blind distribution: "Send access codes" (no export) ----------------

export async function sendAccessCodes(electionId: string, _p: ActionState, _fd: FormData) {
  return run(async () => {
    const { user, election } = await requireElectionAction(electionId);
    await requireCodeDistributor(user, election);
    if (!election.blindCodeDelivery) throw new AppError('Blind code distribution is off for this election.');
    const list = await getDb()
      .select({ id: voters.id, email: voters.email, phone: voters.phone, name: voters.name, hasVoted: voters.hasVoted })
      .from(voters)
      .where(and(eq(voters.electionId, electionId), eq(voters.hasVoted, false)));
    const r = rowsOf<{ n: number }>(
      await getDb().execute(sql`SELECT COALESCE(MAX(split_part(idempotency_key, ':', 4)::int), 0) AS n FROM message_outbox WHERE election_id = ${electionId} AND type = 'blind_code' AND status IN ('sent','failed','expired')`),
    );
    const q = await queueMessages(election, list, 'blind_code', Number(r[0]?.n ?? 0) + 1);
    await drainOutbox({ electionId, batch: 20 });
    await logAudit({ actor: user.email, action: 'codes.send_blind', electionId, meta: { queued: q.queued, unreachable: q.unreachable.length } }); // counts only
    refresh(electionId);
    return `Queued ${q.queued} access-code message(s). ${q.unreachable.length} voter(s) not reachable. Codes are generated at send time and are never shown.`;
  });
}
