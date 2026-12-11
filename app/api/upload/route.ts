import { handleUpload, type HandleUploadBody } from '@vercel/blob/client';
import { and, eq, gt, sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { electionFor, getAdminUser } from '@/lib/authz';
import { getDb } from '@/lib/db/client';
import { getElection, isUuid } from '@/lib/db/queries';
import { nominees } from '@/lib/db/schema';
import { memberSuggestionsOpen, nominationsOpen } from '@/lib/election-rules';
import { readMemberSession } from '@/lib/nominations/session';
import { checkLimitClosed, getClientIp } from '@/lib/ratelimit';
import { hashToken, TOKEN_REGEX } from '@/lib/tokens';
import { pathnameAllowed, policyFor, UPLOAD_KINDS } from '@/lib/upload-policy';

export const dynamic = 'force-dynamic';

const payloadSchema = z
  .object({
    kind: z.enum(UPLOAD_KINDS as [string, ...string[]]),
    electionId: z.string().uuid().optional(),
    organisationId: z.string().uuid().optional(),
    departmentId: z.string().uuid().optional(),
    consentToken: z.string().max(100).optional(),
  })
  .strict();

/**
 * Client-upload token endpoint (avoids the ~4.5 MB serverless body limit).
 *  - kind "option": admin session required, with access to that election, election must be a draft.
 *  - kind "nomination-*": public, but only while that election's nomination form is open; rate limited by IP.
 * The returned token restricts content type and size (2 MB) at the Blob service itself.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as HandleUploadBody | null;
  if (!body) return NextResponse.json({ error: 'Bad request' }, { status: 400 });
  const ip = getClientIp(request.headers);

  try {
    const json = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        const parsed = payloadSchema.safeParse(JSON.parse(clientPayload ?? '{}'));
        if (!parsed.success) throw new Error('Invalid upload request');
        const kind = parsed.data.kind as 'option' | 'nomination-photo' | 'nomination-receipt' | 'suggestion' | 'branding';
        const { electionId, organisationId, departmentId } = parsed.data;
        const assetOwnerId = kind === 'branding' ? (departmentId ?? organisationId ?? electionId) : electionId;
        if (!assetOwnerId || !isUuid(assetOwnerId) || !pathnameAllowed(kind, assetOwnerId, pathname)) throw new Error('Invalid path');
        if (!(await checkLimitClosed('upload', ip))) throw new Error('Rate limited');

        if (kind === 'branding' && (organisationId || departmentId)) {
          const user = await getAdminUser();
          if (!user) throw new Error('Unauthorised');
          const { hasOrganisationPermission } = await import('@/lib/authz');
          const { departments } = await import('@/lib/db/schema');
          let targetOrganisationId = organisationId;
          if (departmentId) {
            const [department] = await getDb().select({ organisationId: departments.organisationId })
              .from(departments).where(eq(departments.id, departmentId)).limit(1);
            targetOrganisationId = department?.organisationId;
          }
          if (!targetOrganisationId || !(await hasOrganisationPermission(user, targetOrganisationId, 'organisation.elections.create'))) throw new Error('Unauthorised');
        } else {
          if (!electionId) throw new Error('Invalid election');
          const election = await getElection(electionId);
          if (!election) throw new Error('Not found');
          if (kind === 'option' || kind === 'branding') {
            const user = await getAdminUser();
            if (!user || !(await electionFor(user, electionId))) throw new Error('Unauthorised');
            if (kind === 'option' && election.status !== 'draft') throw new Error('Election is locked');
          } else if (kind === 'suggestion') {
          const session = await readMemberSession(electionId);
          if (!session || !memberSuggestionsOpen(election, new Date())) throw new Error('Suggestions are closed');
          } else if (!nominationsOpen(election, new Date())) {
          // Consent photos use the same kind, but only a live consent token may upload
          // once the nomination window has closed.
          const consentToken = parsed.data.consentToken;
          const usable = kind === 'nomination-photo' && consentToken && TOKEN_REGEX.test(consentToken);
          if (!usable) throw new Error('Nominations are closed');
          const [n] = await getDb()
            .select({ id: nominees.id })
            .from(nominees)
            .where(
              and(
                eq(nominees.electionId, electionId),
                eq(nominees.consentTokenHash, hashToken(consentToken)),
                eq(nominees.status, 'consent_sent'),
                gt(nominees.consentExpiresAt, sql`now()`),
              ),
            )
            .limit(1);
          if (!n) throw new Error('Consent link expired');
        }

        const p = policyFor(kind);
        return {
          allowedContentTypes: p.allowedContentTypes,
          maximumSizeInBytes: p.maximumSizeInBytes,
          addRandomSuffix: true, // unguessable URL even for the (public) blob
          tokenPayload: JSON.stringify({ kind, electionId, organisationId, departmentId }),
        };
      },
      onUploadCompleted: async () => {
        // Nothing to do: the url/path are saved by the form that follows.
      },
    });
    return NextResponse.json(json);
  } catch {
    return NextResponse.json({ error: 'Upload not permitted' }, { status: 400 });
  }
}
