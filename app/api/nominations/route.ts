import { NextResponse } from 'next/server';
import { logAudit } from '@/lib/audit';
import { getDb } from '@/lib/db/client';
import { getElection } from '@/lib/db/queries';
import { eligibilityRules, nominations } from '@/lib/db/schema';
import { nominationsOpen } from '@/lib/election-rules';
import { checkLimitClosed, getClientIp } from '@/lib/ratelimit';
import { isOwnUpload } from '@/lib/upload-policy';
import { nominationSchema } from '@/lib/validators';
import { readMembershipSession } from '@/lib/membership/session';
import { sessionMember } from '@/lib/nominations/member';
import { and, eq } from 'drizzle-orm';
import { normalisePhone } from '@/lib/phone';
import { nomineeContactError } from '@/lib/nomination-contact';
import { unexpectedApiError } from '@/lib/errors/api';

export const dynamic = 'force-dynamic';

const fail = (error: string, status: number) => NextResponse.json({ ok: false, error }, { status });

/** Public nomination submission. */
export async function POST(request: Request) {
  try {
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) return fail('Forbidden', 403);
  if (!(await checkLimitClosed('nominate', getClientIp(request.headers)))) {
    return fail('Too many submissions. Please try again later.', 429);
  }

  const parsed = nominationSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Invalid submission.', 400);
  const v = parsed.data;

  const election = await getElection(v.electionId);
  if (!election || !nominationsOpen(election, new Date())) return fail('Nominations are closed.', 403);
  const suppliedPhone = v.phone ? normalisePhone(v.phone) : null;
  if (suppliedPhone && !suppliedPhone.ok) return fail(suppliedPhone.error, 400);
  const phone = suppliedPhone?.ok ? suppliedPhone.e164 : null;
  const contactError = nomineeContactError(election.nomineeContactRequirement, v.email, phone);
  if (contactError) return fail(contactError, 400);
  const candidateType = v.candidateType ?? 'legacy';
  let membershipRecordId: string | null = null;
  if (election.contestantEligibility === 'members_only' && candidateType !== 'member') return fail('Only verified registered members may contest this election.', 403);
  if (election.contestantEligibility === 'members_or_external' && !['member', 'external'].includes(candidateType)) return fail('Choose whether you are applying as a member or an external candidate.', 400);
  if (election.contestantEligibility === 'legacy' && candidateType !== 'legacy') return fail('Invalid contestant type.', 400);
  if (candidateType === 'member') {
    const session = await readMembershipSession(election.id, 'contestant');
    if (!session) return fail('Verify your membership before submitting.', 401);
    const member = await sessionMember(election.id, session.membershipRecordId);
    if (!member) return fail('Verify your membership before submitting.', 401);
    if (member.name.trim().toLowerCase() !== v.fullName.trim().toLowerCase()) return fail('Use the full name on your membership record.', 400);
    if (member.email && v.email && member.email.toLowerCase() !== v.email.toLowerCase()) return fail('Use the email address on your membership record.', 400);
    if (member.phone && phone) {
      if (phone !== member.phone) return fail('Use the phone number on your membership record.', 400);
    }
    membershipRecordId = member.id;
  } else if (candidateType === 'external' && election.contestantEligibility !== 'members_or_external') {
    return fail('External candidates are not allowed for this election.', 403);
  }
  const rules = await getDb().select({ id: eligibilityRules.id }).from(eligibilityRules).where(and(eq(eligibilityRules.electionId, election.id), eq(eligibilityRules.required, true)));
  if (rules.length && !v.eligibilityAccepted) return fail('Confirm that you meet the eligibility requirements.', 400);

  // Uploaded files must be ours, for this election.
  if (!isOwnUpload('nomination-photo', election.id, v.photoUrl, v.photoPath)) return fail('Invalid photo upload.', 400);
  if (v.receiptUrl && v.receiptPath && !isOwnUpload('nomination-receipt', election.id, v.receiptUrl, v.receiptPath)) {
    return fail('Invalid receipt upload.', 400);
  }
  if (election.requirePurchaseEvidence && !v.receiptUrl) return fail('Please upload evidence of form purchase.', 400);

  if (election.nominationPositions.length > 0) {
    if (!v.position || !election.nominationPositions.includes(v.position)) return fail('Please choose a position.', 400);
  } else if (v.position) {
    return fail('Invalid submission.', 400);
  }

  const [row] = await getDb()
    .insert(nominations)
    .values({
      electionId: election.id,
      fullName: v.fullName,
      email: v.email ?? null,
      membershipRecordId,
      candidateType,
      eligibilityAccepted: v.eligibilityAccepted ?? false,
      phone,
      position: v.position ?? null,
      manifesto: v.manifesto ?? null,
      photoUrl: v.photoUrl,
      photoPath: v.photoPath,
      receiptUrl: v.receiptUrl ?? null,
      receiptPath: v.receiptPath ?? null,
      receiptReference: v.receiptReference ?? null,
    })
    .onConflictDoNothing()
    .returning({ id: nominations.id });

  if (!row) return fail('A nomination using this email or phone has already been submitted.', 409);
  await logAudit({ actor: 'public', action: 'nomination.submitted', electionId: election.id, meta: { nominationId: row.id } });
  return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json(unexpectedApiError('nomination.submit', error), { status: 500, headers: { 'Cache-Control': 'no-store' } });
  }
}
