import { and, eq, gt, isNull } from 'drizzle-orm';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getDb } from '@/lib/db/client';
import { organisationApplications, organisationApplicationEvents } from '@/lib/db/schema';
import { generateToken, hashToken, TOKEN_REGEX } from '@/lib/tokens';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Verify organisation email', robots: { index: false, follow: false }, referrer: 'no-referrer' };

export default async function VerifyOrganisationApplication({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  if (!token || !TOKEN_REGEX.test(token)) return <main className="mx-auto max-w-xl px-5 py-16"><h1 className="text-2xl font-bold">Verification link is invalid</h1><p className="mt-3 text-slate-600">Request a new verification link through BallotBox support if you still need help.</p><Link className="mt-5 inline-block text-blue-700 underline" href="/">Return to BallotBox</Link></main>;
  const db = getDb();
  const now = new Date();
  const accessToken = generateToken();
  const rows = await db.update(organisationApplications).set({
    emailVerifiedAt: now, verificationTokenHash: null, verificationExpiresAt: null,
    applicantAccessTokenHash: hashToken(accessToken), applicantAccessExpiresAt: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000),
  }).where(and(
    eq(organisationApplications.verificationTokenHash, hashToken(token)),
    gt(organisationApplications.verificationExpiresAt, now),
    isNull(organisationApplications.emailVerifiedAt),
  )).returning({ id: organisationApplications.id, reference: organisationApplications.reference });
  if (rows[0]) {
    await db.insert(organisationApplicationEvents).values({ applicationId: rows[0].id, eventType: 'official_email_verified', actorType: 'applicant', details: {} });
    redirect(`/apply/status?access=${encodeURIComponent(accessToken)}`);
  }
  return <main className="mx-auto max-w-xl px-5 py-16"><h1 className="text-2xl font-bold">Link expired or already used</h1><p className="mt-3 text-slate-600">This verification link is no longer valid. If you have already verified, use the applicant access link you received. Otherwise contact BallotBox support and quote your application reference if available.</p><Link className="mt-5 inline-block text-blue-700 underline" href="/apply">Return to application</Link></main>;
}
