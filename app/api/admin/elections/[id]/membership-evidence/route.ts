import { and, eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { requireElectionMembershipRoleAction } from '@/lib/authz';
import { getDb } from '@/lib/db/client';
import { membershipRecords, membershipRelationshipEvidence } from '@/lib/db/schema';
import { decrypt, encrypt } from '@/lib/crypto';
import { originOk } from '@/lib/claim-http';
import { assertDraft } from '@/lib/election-rules';
import { ATTACHMENT_MAX_BYTES, validateAttachmentBytes } from '@/lib/nominations/attachments';
import { logAudit } from '@/lib/audit';
import { isUuid } from '@/lib/db/queries';
import { AppError } from '@/lib/app-error';
import { errorPayload } from '@/lib/errors/catalogue';
import { unexpectedApiError } from '@/lib/errors/api';

const json = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!originOk(request)) return json({ ok: false, error: 'Forbidden' }, 403);
  const { id: electionId } = await params;
  try {
    const { user, election } = await requireElectionMembershipRoleAction(electionId, ['register_manager']);
    assertDraft(election);
    if (!election.sharedMembershipIdsEnabled || election.sharedMembershipVerificationMode !== 'strict') return json({ ok: false, error: 'Strict relationship verification is not enabled.' }, 400);
    const form = await request.formData();
    const recordId = form.get('recordId');
    const file = form.get('evidence');
    if (typeof recordId !== 'string' || !isUuid(recordId) || !(file instanceof File) || file.size < 1 || file.size > ATTACHMENT_MAX_BYTES) return json({ ok: false, error: 'Choose marriage evidence no larger than 2 MB.' }, 400);
    const [spouse] = await getDb().select({ id: membershipRecords.id }).from(membershipRecords)
      .where(and(eq(membershipRecords.id, recordId), eq(membershipRecords.electionId, electionId), eq(membershipRecords.memberRole, 'spouse'))).limit(1);
    if (!spouse) return json({ ok: false, error: 'Spouse record not found.' }, 404);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const checked = validateAttachmentBytes('membership_proof', file.type, bytes);
    if (!checked.ok) return json({ ok: false, error: checked.error }, 400);
    const encryptedContent = encrypt(Buffer.from(bytes).toString('base64'));
    const db = getDb();
    await db.batch([
      db.insert(membershipRelationshipEvidence).values({ electionId, spouseRecordId: recordId, encryptedContent, contentType: checked.contentType, uploadedBy: user.id }),
      db.update(membershipRecords).set({ relationshipStatus: 'pending', updatedAt: new Date() }).where(and(eq(membershipRecords.id, recordId), eq(membershipRecords.electionId, electionId), eq(membershipRecords.memberRole, 'spouse'))),
    ]);
    await logAudit({ actor: user.email, action: 'membership.spouse.evidence.upload', electionId, meta: { memberId: recordId, contentType: checked.contentType, size: checked.size } });
    return json({ ok: true, message: 'Evidence uploaded privately and queued for review.' });
  } catch (error) {
    if (error instanceof AppError) {
      const locked = error.message.toLowerCase().includes('locked');
      return json({ ...errorPayload(locked ? 'ELC_SETTINGS_LOCKED' : 'PERM_DENIED'), error: locked ? error.message : 'You do not have permission to upload evidence for this election.' }, locked ? 409 : 403);
    }
    return json(unexpectedApiError('membership.evidence.upload', error), 500);
  }
}

export const dynamic = 'force-dynamic';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: electionId } = await params;
  try {
    await requireElectionMembershipRoleAction(electionId, ['register_manager']);
    const evidenceId = new URL(request.url).searchParams.get('evidenceId');
    if (!evidenceId) return NextResponse.json({ error: 'Evidence not found.' }, { status: 404 });
    const [evidence] = await getDb().select().from(membershipRelationshipEvidence)
      .where(and(eq(membershipRelationshipEvidence.id, evidenceId), eq(membershipRelationshipEvidence.electionId, electionId))).limit(1);
    if (!evidence) return NextResponse.json({ error: 'Evidence not found.' }, { status: 404 });
    const bytes = Buffer.from(decrypt(evidence.encryptedContent), 'base64');
    return new Response(bytes, { headers: {
      'Content-Type': evidence.contentType,
      'Content-Disposition': `attachment; filename="marriage-evidence-${evidence.id}.${evidence.contentType === 'application/pdf' ? 'pdf' : evidence.contentType.split('/')[1]}`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    } });
  } catch (error) {
    if (error instanceof AppError) return NextResponse.json({ ...errorPayload('PERM_DENIED'), error: 'You do not have permission to view this evidence.' }, { status: 403, headers: { 'Cache-Control': 'no-store' } });
    return NextResponse.json(unexpectedApiError('membership.evidence.download', error), { status: 500, headers: { 'Cache-Control': 'no-store' } });
  }
}
