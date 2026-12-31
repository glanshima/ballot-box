import { and, eq, gt, isNull } from 'drizzle-orm';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getDb } from '@/lib/db/client';
import { organisationApplications, organisationApplicationEvents } from '@/lib/db/schema';
import { hashToken, TOKEN_REGEX } from '@/lib/tokens';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Application status', robots: { index: false, follow: false }, referrer: 'no-referrer' };

const labels: Record<string, string> = {
  pending_review: 'Pending review',
  clarification_requested: 'Clarification requested',
  approved: 'Approved',
  rejected: 'Rejected',
};

export default async function OrganisationApplicationStatus({ searchParams }: { searchParams: Promise<{ access?: string }> }) {
  const { access } = await searchParams;
  if (!access || !TOKEN_REGEX.test(access)) notFound();
  const db = getDb();
  const [application] = await db.select({
    id: organisationApplications.id, reference: organisationApplications.reference,
    organisationName: organisationApplications.organisationName, status: organisationApplications.status,
    createdAt: organisationApplications.createdAt, emailVerifiedAt: organisationApplications.emailVerifiedAt,
    decisionReason: organisationApplications.decisionReason, applicantAccessExpiresAt: organisationApplications.applicantAccessExpiresAt,
    applicantAccessRevokedAt: organisationApplications.applicantAccessRevokedAt,
  }).from(organisationApplications).where(and(
    eq(organisationApplications.applicantAccessTokenHash, hashToken(access)),
    gt(organisationApplications.applicantAccessExpiresAt, new Date()),
    isNull(organisationApplications.applicantAccessRevokedAt),
  )).limit(1);
  if (!application) notFound();
  const events = await db.select({ eventType: organisationApplicationEvents.eventType, createdAt: organisationApplicationEvents.createdAt })
    .from(organisationApplicationEvents).where(eq(organisationApplicationEvents.applicationId, application.id))
    .orderBy(organisationApplicationEvents.createdAt);
  return <main className="mx-auto max-w-2xl px-5 py-12">
    <Link href="/" className="text-sm font-semibold text-blue-700 underline">BallotBox home</Link>
    <h1 className="mt-6 text-3xl font-bold text-slate-900">Application status</h1>
    <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <p className="text-sm text-slate-500">Application reference</p><p className="text-lg font-bold">{application.reference}</p>
      <p className="mt-4 text-sm text-slate-500">Organisation</p><p className="font-semibold">{application.organisationName}</p>
      <p className="mt-4 text-sm text-slate-500">Status</p><p className="font-semibold">{labels[application.status] ?? 'Pending review'}</p>
      <p className="mt-3 text-sm text-slate-600">{application.emailVerifiedAt ? 'Official email verified.' : 'Official email not verified.'}</p>
      {application.decisionReason && <div className="mt-4 border-t border-slate-100 pt-4"><p className="text-sm font-semibold">Decision update</p><p className="mt-1 text-sm text-slate-700">{application.decisionReason}</p></div>}
    </section>
    <section className="mt-6"><h2 className="font-bold">Application activity</h2><ol className="mt-3 space-y-2">{events.map((event, i) => <li key={i} className="flex justify-between gap-4 border-b border-slate-100 py-2 text-sm"><span>{event.eventType.replaceAll('_', ' ')}</span><time className="shrink-0 text-slate-500">{event.createdAt.toLocaleString('en-NG')}</time></li>)}</ol></section>
    <p className="mt-6 text-xs text-slate-500">This private access link expires after 30 days. Keep it confidential. Verification does not create an organisation or administrator account.</p>
  </main>;
}
