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
                <dl className="mt-3 grid gap-x-4 gap-y-2 text-sm sm:grid-cols-2">
                  <div><dt className="text-xs text-slate-500">Official email</dt><dd className="break-all font-medium">{application.officialEmail}</dd></div>
                  <div><dt className="text-xs text-slate-500">Applicant</dt><dd>{application.applicantName} · {application.applicantTitle}</dd></div>
                  <div><dt className="text-xs text-slate-500">Designated System Admin</dt><dd>{application.designatedAdminName}</dd></div>
                  <div><dt className="text-xs text-slate-500">Email verification</dt><dd>{application.emailVerifiedAt ? 'Verified' : 'Not verified'}</dd></div>
                </dl>
                <details className="group mt-3 rounded-lg bg-slate-50 px-3 py-2">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold text-slate-700">
                    <span>View full application details</span>
                    <span className="transition-transform group-open:rotate-180" aria-hidden="true">⌄</span>
                  </summary>
                  <dl className="mt-3 grid gap-x-4 gap-y-3 border-t border-slate-200 pt-3 text-sm sm:grid-cols-2">
                    <div><dt className="text-xs text-slate-500">Official phone</dt><dd>{application.officialPhone}</dd></div>
                    <div><dt className="text-xs text-slate-500">Applicant contact</dt><dd className="break-all">{application.applicantEmail} · {application.applicantPhone}</dd></div>
                    <div><dt className="text-xs text-slate-500">Administrator email</dt><dd className="break-all">{application.designatedAdminEmail}</dd></div>
                    <div><dt className="text-xs text-slate-500">Location</dt><dd>{application.address}, {application.state}, {application.country}</dd></div>
                    <div><dt className="text-xs text-slate-500">Website</dt><dd>{application.website ? <a className="text-blue-700 underline" href={application.website} target="_blank" rel="noreferrer">{application.website}</a> : "Not provided"}</dd></div>
                    <div><dt className="text-xs text-slate-500">Verification date</dt><dd>{application.emailVerifiedAt ? application.emailVerifiedAt.toLocaleString() : "Not verified"}</dd></div>
                    <div><dt className="text-xs text-slate-500">Submitted</dt><dd>{application.createdAt.toLocaleString()}</dd></div>
                    <div><dt className="text-xs text-slate-500">Potential duplicate</dt><dd>{application.potentialDuplicate ? `Yes — ${application.duplicateMatchSummary.join(", ") || "review required"}` : "No match flagged"}</dd></div>
                  </dl>
                  <div className="mt-3 border-t border-slate-200 pt-3">
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Intended use</h4>
                    <p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">{application.intendedUse}</p>
                  </div>
                </details>
                {application.decisionReason && <p className="mt-3 rounded-lg bg-slate-50 p-3 text-sm"><strong>Review note:</strong> {application.decisionReason}</p>}
                {application.provisionedOrganisationId && <p className="mt-2 text-xs text-slate-500">Organisation workspace created · restricted access until payment approval</p>}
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
        const eventLabel = (eventType: string) => {
          const labels: Record<string, string> = {
            application_submitted: 'Application submitted',
            verification_email_sent: 'Official-email verification sent',
            official_email_verified: 'Official email verified',
            official_email_correction_requested: 'Official-email correction requested',
            official_email_correction_authorisation_sent: 'Email-correction authorisation sent',
            official_email_correction_confirmed: 'Official email correction confirmed',
            clarification_requested: 'Clarification requested',
            application_rejected: 'Application rejected',
            application_approved: 'Application approved',
            approval_invitation_sent: 'Administrator setup invitation sent',
          };
          return labels[eventType] ?? eventType.replaceAll('_', ' ').replace(/\\b\\w/g, (letter) => letter.toUpperCase());
        };
        return (
          <section key={application.id} className="card space-y-3">
            <details className="group">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3">
                <span className="font-bold text-slate-900">Activity history · {application.reference}</span>
                <span className="flex items-center gap-2 text-xs font-medium text-slate-500">
                  {applicationEvents.length} {applicationEvents.length === 1 ? 'event' : 'events'}
                  <span className="transition-transform group-open:rotate-180" aria-hidden="true">⌄</span>
                </span>
              </summary>
              <div className="mt-4 border-t border-slate-100 pt-3">
                {applicationEvents.length === 0 ? <p className="hint">No activity has been recorded yet.</p> : <ol className="space-y-4">
                  {applicationEvents.map((event) => <li key={event.id} className="relative border-l-2 border-slate-200 pb-1 pl-4 last:border-transparent">
                    <span className="absolute -left-[5px] top-1 h-2 w-2 rounded-full bg-slate-400" aria-hidden="true" />
                    <p className="text-sm font-semibold text-slate-800">{eventLabel(event.eventType)}</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {event.createdAt.toLocaleString()} · {event.actorType === 'system' ? 'System' : event.actorEmail || 'Administrator'}
                    </p>
                  </li>)}
                </ol>}
              </div>
            </details>
          </section>
        );
      })}
    </div>
  );
}
