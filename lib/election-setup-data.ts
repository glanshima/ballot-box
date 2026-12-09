import { and, count, eq, inArray, isNull } from 'drizzle-orm';
import type { Election } from '@/lib/db/schema';
import { getDb } from '@/lib/db/client';
import {
  membershipRecords,
  membershipRelationshipEvidence,
  nominations,
  nominees,
  optionSuggestions,
  options,
  voters,
} from '@/lib/db/schema';
import { availableChannels, planDelivery } from '@/lib/messaging/channels';
import { buildDraftReadiness } from '@/lib/election-setup';

/** Reads saved data for the wizard indicators; launch authorization remains server authoritative. */
export async function getDraftElectionReadiness(election: Election) {
  const id = election.id;
  const db = getDb();
  const [optionRows, voterRows, memberCountRows, unlinkedRows, pendingRows, pendingNomineesRows, suggestionsRows, evidenceRows] = await Promise.all([
    db.select({ imageUrl: options.imageUrl, position: options.position }).from(options).where(eq(options.electionId, id)),
    db.select({ email: voters.email, phone: voters.phone, membershipRecordId: voters.membershipRecordId }).from(voters).where(eq(voters.electionId, id)),
    db.select({ n: count() }).from(membershipRecords).where(eq(membershipRecords.electionId, id)),
    db.select({ n: count() }).from(voters).where(and(eq(voters.electionId, id), isNull(voters.membershipRecordId))),
    db.select({ n: count() }).from(nominations).where(and(eq(nominations.electionId, id), eq(nominations.status, 'pending'))),
    db.select({ n: count() }).from(nominees).where(and(eq(nominees.electionId, id), inArray(nominees.status, ['ready', 'accepted']))),
    db.select({ n: count() }).from(optionSuggestions).where(and(eq(optionSuggestions.electionId, id), eq(optionSuggestions.status, 'pending'))),
    db.select({ n: count() }).from(membershipRelationshipEvidence).where(and(eq(membershipRelationshipEvidence.electionId, id), eq(membershipRelationshipEvidence.reviewStatus, 'pending'))),
  ]);
  const deliveryPlan = planDelivery(voterRows, election.deliveryChannels as Parameters<typeof planDelivery>[1]);

  return buildDraftReadiness({
    election,
    options: optionRows,
    voterCount: voterRows.length,
    unlinkedVoterCount: Number(unlinkedRows[0]?.n ?? 0),
    membershipCount: Number(memberCountRows[0]?.n ?? 0),
    pendingSelfNominations: election.nominationMode === 'member' ? 0 : Number(pendingRows[0]?.n ?? 0),
    pendingMemberNominees: Number(pendingNomineesRows[0]?.n ?? 0),
    pendingSuggestions: Number(suggestionsRows[0]?.n ?? 0),
    pendingSpouseEvidence: Number(evidenceRows[0]?.n ?? 0),
    unreachableVoters: deliveryPlan.unreachable,
    configuredChannelsCount: availableChannels().length ? election.deliveryChannels.length : 0,
  });
}
