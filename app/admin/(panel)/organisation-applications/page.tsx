import Link from 'next/link';
import { ActionForm } from '@/components/ActionForm';
import { resendOrganisationApplicationVerification, reviewOrganisationApplication } from '@/lib/actions/organisation-application-review';
import { desc, inArray, sql } from 'drizzle-orm';
import { requireSuperPage } from '@/lib/authz';
import { getDb } from '@/lib/db/client';
import { organisationApplications, organisationApplicationEvents, organisationApplicationInvitationDeliveries } from '@/lib/db/schema';
import { StatusBadge } from '@/components/StatusBadge';
import { OrganisationApprovalFlow } from '@/components/OrganisationApprovalFlow';

export const metadata = { title: 'Organisation Applications' };

export default async function OrganisationApplicationsPage() {
  await requireSuperPage();
  const db = getDb();
  const applications = await db.select().from(organisationApplications).orderBy(desc(organisationApplications.createdAt));
  const events = applications.length
    ? await db.select().from(organisationApplicationEvents).where(inArray(organisationApplicationEvents.applicationId, applications.map((application) => application.id))).orderBy(desc(organisationApplicationEvents.createdAt))
    : [];
  const invitationDeliveries = applications.length
    ? await db.select({
        applicationId: organisationApplicationInvitationDeliveries.applicationId,
        status: organisationApplicationInvitationDeliveries.status,
        startedAt: organisationApplicationInvitationDeliveries.startedAt,
        isStale: sql<boolean>`${organisationApplicationInvitationDeliveries.startedAt} < now() - interval '10 minutes'`,
      }).from(organisationApplicationInvitationDeliveries)
        .where(inArray(organisationApplicationInvitationDeliveries.applicationId, applications.map((application) => application.id)))
    : [];
  const eventsByApplication = new Map<string, typeof events>();
  for (const event of events) eventsByApplication.set(event.applicationId, [...(eventsByApplication.get(event.applicationId) ?? []), event]);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Organisation Applications</h1>
          <p className="mt-1 text-sm text-slate-600">Review public applications before creating an organisation or granting administrator access.</p>
        </div>
        <Link href="/admin" className="btn btn-secondary btn-sm">Back to dashboard</Link>
      </header>

      <section className="card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-bold text-slate-900">Applications ({applications.length})</h2>
          <p className="hint">Newest applications appear first.</p>
        </div>
        {applications.length === 0 ? <p className="text-sm text-slate-600">No organisation applications have been received.</p> : (
          <div className="space-y-3">
            {applications.map((application) => {
              const invitationDelivery = invitationDeliveries.find((delivery) => delivery.applicationId === application.id);
              const invitationSent = invitationDelivery?.status === 'sent'
                || events.some((event) => event.applicationId === application.id && event.eventType === 'approval_invitation_sent');
              return (
              <article key={application.id} className="rounded-xl border border-slate-200 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="font-semibold text-slate-900">{application.organisationName}</h3>
                    <p className="text-xs text-slate-500">{application.reference} · {application.organisationType}</p>
                  </div>
                  <StatusBadge value={application.status} />
                </div>
                <dl className="mt-3 grid gap-x-5 gap-y-2 text-sm sm:grid-cols-2">
                  <div><dt className="text-xs text-slate-500">Official email</dt><dd className="break-all">{application.officialEmail}</dd></div>
                  <div><dt className="text-xs text-slate-500">Official phone</dt><dd>{application.officialPhone}</dd></div>
                  <div><dt className="text-xs text-slate-500">Applicant</dt><dd>{application.applicantName} · {application.applicantTitle}</dd></div>
                  <div><dt className="text-xs text-slate-500">Applicant contact</dt><dd className="break-all">{application.applicantEmail} · {application.applicantPhone}</dd></div>
                  <div><dt className="text-xs text-slate-500">Designated System Admin</dt><dd>{application.designatedAdminName} · <span className="break-all">{application.designatedAdminEmail}</span></dd></div>
                  <div><dt className="text-xs text-slate-500">Location</dt><dd>{application.address}, {application.state}, {application.country}</dd></div>
                  <div><dt className="text-xs text-slate-500">Website</dt><dd>{application.website ? <a className="text-blue-700 underline" href={application.website} target="_blank" rel="noreferrer">{application.website}</a> : 'Not provided'}</dd></div>
                  <div><dt className="text-xs text-slate-500">Official email verification</dt><dd>{application.emailVerifiedAt ? `Verified · ${application.emailVerifiedAt.toLocaleString()}` : 'Not verified'}</dd></div>
                  <div><dt className="text-xs text-slate-500">Submitted</dt><dd>{application.createdAt.toLocaleString()}</dd></div>
                  <div><dt className="text-xs text-slate-500">Potential duplicate</dt><dd>{application.potentialDuplicate ? `Yes — ${application.duplicateMatchSummary.join(', ') || 'review required'}` : 'No match flagged'}</dd></div>
                </dl>
                <div className="mt-3 border-t border-slate-100 pt-3">
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Intended use</h4>
                  <p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">{application.intendedUse}</p>
                </div>
                {application.decisionReason && <p className="mt-3 rounded-lg bg-slate-50 p-3 text-sm"><strong>Review note:</strong> {application.decisionReason}</p>}
                {application.provisionedOrganisationId && <p className="mt-2 text-xs text-slate-500">Provisioned organisation ID: {application.provisionedOrganisationId}</p>}
                {application.status === 'approved' && application.provisionedOrganisationId && !invitationSent && (
                  <div className="mt-4">
                    <OrganisationApprovalFlow
                      applicationId={application.id}
                      reference={application.reference}
                      organisationName={application.organisationName}
                      invitationEmail={application.designatedAdminEmail}
                      invitationRetryOnly
                      deliveryStatus={invitationDelivery?.status ?? null}
                      deliveryIsStale={invitationDelivery?.status === 'sending' && invitationDelivery.isStale}
                    />
                  </div>
                )}
                {application.emailVerifiedAt && ['pending_review', 'clarification_requested'].includes(application.status) && !application.provisionedOrganisationId && (
                  <div className="mt-4">
                    <OrganisationApprovalFlow
                      applicationId={application.id}
                      reference={application.reference}
                      organisationName={application.organisationName}
                      invitationEmail={application.designatedAdminEmail}
                    />
                  </div>
                )}
                {!application.emailVerifiedAt && ['pending_review', 'clarification_requested'].includes(application.status) && (
                  <ActionForm action={resendOrganisationApplicationVerification.bind(null, application.id)} className="mt-3" submitLabel="Resend official-email verification" submitClass="btn btn-secondary btn-sm" confirm={`Send a fresh verification link to ${application.officialEmail}? Any earlier unused verification link will stop working.`} />
                )}
                {['pending_review', 'clarification_requested'].includes(application.status) && !application.provisionedOrganisationId && (
                  <div className="mt-4 grid gap-3 rounded-lg border border-slate-200 p-3 sm:grid-cols-2">
                    <ActionForm action={reviewOrganisationApplication.bind(null, application.id, 'clarification_requested')} className="space-y-2" submitLabel="Request clarification" submitClass="btn btn-secondary btn-sm" confirm="Record this application as requiring clarification?">
                      <label className="label">Clarification / review note<textarea className="input min-h-20" name="reviewNote" required minLength={5} maxLength={2000} placeholder="Explain what information is needed." /></label>
                    </ActionForm>
                    <ActionForm action={reviewOrganisationApplication.bind(null, application.id, 'rejected')} className="space-y-2" submitLabel="Reject application" submitClass="btn btn-danger btn-sm" confirm="Reject this application? This records a final rejection decision.">
                      <label className="label">Reason for rejection<textarea className="input min-h-20" name="reviewNote" required minLength={5} maxLength={2000} placeholder="Record the reason for rejection." /></label>
                    </ActionForm>
                  </div>
                )}
              </article>
              );
            })}
          </div>
        )}
      </section>

      {applications.map((application) => {
        const applicationEvents = eventsByApplication.get(application.id) ?? [];
        return (
          <section key={application.id} className="card space-y-3">
            <h2 className="font-bold text-slate-900">Event history — {application.reference}</h2>
            {applicationEvents.length === 0 ? <p className="hint">No events recorded.</p> : <ol className="space-y-2">
              {applicationEvents.map((event) => <li key={event.id} className="border-l-2 border-slate-200 pl-3">
                <p className="text-sm font-medium text-slate-800">{event.eventType.replaceAll('_', ' ')}</p>
                <p className="text-xs text-slate-500">{event.actorType}{event.actorEmail ? ` · ${event.actorEmail}` : ''} · {event.createdAt.toLocaleString()}</p>
                {Object.keys(event.details ?? {}).length > 0 && <pre className="mt-1 overflow-x-auto whitespace-pre-wrap text-xs text-slate-600">{JSON.stringify(event.details, null, 2)}</pre>}
              </li>)}
            </ol>}
          </section>
        );
      })}
    </div>
  );
}
