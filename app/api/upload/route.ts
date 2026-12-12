import { handleUpload, type HandleUploadBody } from '@vercel/blob/client';
import { and, eq, gt, sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { electionFor, getAdminUser, hasOrganisationPermission } from '@/lib/authz';
import { getDb } from '@/lib/db/client';
import { getElection, isUuid } from '@/lib/db/queries';
import { departments, nominees } from '@/lib/db/schema';
import { memberSuggestionsOpen, nominationsOpen } from '@/lib/election-rules';
import { readMemberSession } from '@/lib/nominations/session';
import { checkLimitClosed, getClientIp } from '@/lib/ratelimit';
import { hashToken, TOKEN_REGEX } from '@/lib/tokens';
import { pathnameAllowed, policyFor, UPLOAD_KINDS, type UploadKind } from '@/lib/upload-policy';

export const dynamic = 'force-dynamic';

const payloadSchema = z.object({
  kind: z.enum(UPLOAD_KINDS as [UploadKind, ...UploadKind[]]),
  electionId: z.string().uuid().optional(),
  organisationId: z.string().uuid().optional(),
  departmentId: z.string().uuid().optional(),
  consentToken: z.string().max(100).optional(),
}).strict();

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
        const { kind, electionId, organisationId, departmentId, consentToken } = parsed.data;
        const isOrgBranding = kind === 'branding' && !!organisationId;
        const isDepartmentBranding = kind === 'branding' && !!departmentId;
        const ownerId = isDepartmentBranding ? departmentId : isOrgBranding ? organisationId : electionId;
        if (!ownerId || !isUuid(ownerId) || !pathnameAllowed(kind, ownerId, pathname)) throw new Error('Invalid path');
        if (!(await checkLimitClosed('upload', ip))) throw new Error('Rate limited');

        if (isOrgBranding || isDepartmentBranding) {
          const user = await getAdminUser();
          if (!user) throw new Error('Unauthorised');
          let targetOrganisationId = organisationId;
          if (isDepartmentBranding) {
            const [department] = await getDb().select({ organisationId: departments.organisationId })
              .from(departments).where(eq(departments.id, departmentId!)).limit(1);
            targetOrganisationId = department?.organisationId;
            if (organisationId && targetOrganisationId !== organisationId) throw new Error('Invalid department');
          }
          if (!targetOrganisationId || !(await hasOrganisationPermission(user, targetOrganisationId, 'organisation.branding.manage'))) throw new Error('Unauthorised');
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
            const usable = kind === 'nomination-photo' && consentToken && TOKEN_REGEX.test(consentToken);
            if (!usable) throw new Error('Nominations are closed');
            const [n] = await getDb().select({ id: nominees.id }).from(nominees).where(and(
              eq(nominees.electionId, electionId),
              eq(nominees.consentTokenHash, hashToken(consentToken)),
              eq(nominees.status, 'consent_sent'),
              gt(nominees.consentExpiresAt, sql`now()`),
            )).limit(1);
            if (!n) throw new Error('Consent link expired');
          }
        }

        const policy = policyFor(kind);
        return {
          allowedContentTypes: policy.allowedContentTypes,
          maximumSizeInBytes: policy.maximumSizeInBytes,
          addRandomSuffix: true,
          tokenPayload: JSON.stringify({ kind, electionId, organisationId, departmentId }),
        };
      },
      onUploadCompleted: async () => {},
    });
    return NextResponse.json(json);
  } catch {
    return NextResponse.json({ error: 'Upload not permitted' }, { status: 400 });
  }
}
