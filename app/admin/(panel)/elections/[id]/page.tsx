import { and, count, desc, eq, inArray, isNull } from 'drizzle-orm';
import { DraftStepShell } from '@/components/DraftStepShell';
import { ActionForm } from '@/components/ActionForm';
import { VoterHeader } from '@/components/VoterHeader';
import { hasOrganisationPermission, isSuper, requireElectionPage } from '@/lib/authz';
import { getDb } from '@/lib/db/client';
import { auditLog, ballots, options, voters } from '@/lib/db/schema';
import { getDatabaseNow } from '@/lib/db/server-time';
import { pendingLifecycleEmailNotices } from '@/lib/messaging/outbox';
import { parseDraftStep } from '@/lib/election-setup';
import { getDraftElectionReadiness } from '@/lib/election-setup-data';
import { HelpTip } from '@/components/HelpTip';
import { BasicsAndScheduleSection } from './_sections/BasicsAndScheduleSection';
import { OptionsSection } from './_sections/OptionsSection';
import { VotersSection } from './_sections/VotersSection';
import { MembersSection } from './_sections/MembersSection';
import { InvitationsSection } from './_sections/InvitationsSection';
import { AccessSection } from './_sections/AccessSection';
import { NominationsReviewSection } from './_sections/NominationsReviewSection';
import { SuggestionsReviewSection } from './_sections/SuggestionsReviewSection';
import { OverviewSection } from './_sections/OverviewSection';
import { ReviewAndLaunchSection, type LifecycleEventRow } from './_sections/ReviewAndLaunchSection';
import { NominationRulesForm } from '@/components/NominationRulesForm';
import { refreshElectionBranding } from '@/lib/actions/elections';

export const metadata = { title: 'Election workspace' };
export const maxDuration = 60;

async function lifecycleEvents(electionId: string): Promise<LifecycleEventRow[]> {
  return getDb()
    .select({ actor: auditLog.actor, action: auditLog.action, meta: auditLog.meta, createdAt: auditLog.createdAt })
    .from(auditLog)
    .where(and(eq(auditLog.electionId, electionId), inArray(auditLog.action, [
      'election.create', 'election.launch', 'election.close', 'election.publish', 'election.update_schedule',
      'election.extend_close', 'election.return_to_draft', 'election.reschedule_before_open',
      'election.reschedule_no_votes', 'election.clone_template',
    ])))
    .orderBy(desc(auditLog.createdAt))
    .limit(12);
}

export default async function ElectionWorkspace({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ step?: string; q?: string; status?: string; section?: string }>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const { user, election } = await requireElectionPage(id);
  const db = getDb();
  const superAdmin = isSuper(user);
  const canRefreshBranding = !!election.organisationId && await hasOrganisationPermission(user, election.organisationId, 'organisation.branding.manage');

  if (election.status === 'draft') {
    const step = parseDraftStep(query.step);
    const readiness = await getDraftElectionReadiness(election);
    const history = step === 5 ? await lifecycleEvents(id) : [];
    const filteredQuery = { q: query.q ?? '', status: query.status ?? 'all' };
    return (
      <DraftStepShell base={`/admin/elections/${id}`} step={step} steps={readiness.steps}>
        {step === 1 && <BasicsAndScheduleSection election={election} superAdmin={superAdmin} />}

        {step === 2 && (
          <div className="space-y-6">
            <section className="card">
              <div className="mb-1 flex items-center gap-2">
                <h2 className="text-lg font-bold">Candidate rules &amp; nominations</h2>
                <HelpTip label="Nomination rules">These rules apply to the public self-nomination or verified member nomination workflow. They do not bypass review before candidates are added to the ballot.</HelpTip>
              </div>
              <p className="mb-4 text-sm text-slate-600">Configure the form first, then review submissions and manage the official ballot separately.</p>
              <NominationRulesForm election={election} />
            </section>
            {election.type === 'candidate' ? (
              <>
                <OptionsSection election={election} />
                {election.nominationsEnabled && <NominationsReviewSection election={election} user={user} />}
              </>
            ) : (
              <>
                <OptionsSection election={election} />
                {election.nominationsEnabled && election.nominationMode === 'member' && <SuggestionsReviewSection election={election} />}
              </>
            )}
          </div>
        )}

        {step === 3 && (
          <div className="space-y-6">
            <VotersSection election={election} {...filteredQuery} stepParam="3" />
            <MembersSection election={election} user={user} q={filteredQuery.q} rawSection={query.section} stepParam="3" />
          </div>
        )}

        {step === 4 && (
          <div className="space-y-6">
            <InvitationsSection election={election} {...filteredQuery} stepParam="4" />
            <AccessSection election={election} user={user} />
            <section className="card">
              <div className="mb-1 flex items-center gap-2">
                <h2 className="text-lg font-bold">Election branding</h2>
                <HelpTip label="Branding">Choose a banner, logos, or letterhead. Branding appears on supported public forms and reports.</HelpTip>
              </div>
              <p className="mb-4 text-sm text-slate-600">This election uses a saved branding snapshot from its organisation and optional department. Changes to organisation branding do not alter this election automatically.</p>
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <VoterHeader title={election.title} brandingMode={election.brandingMode} logoLayout={election.brandingLogoLayout}
                  bannerUrl={election.brandingBannerUrl} leftLogoUrl={election.brandingLeftLogoUrl} rightLogoUrl={election.brandingRightLogoUrl}
                  orgName={election.brandingOrgName} orgAddress={election.brandingOrgAddress} orgPhone={election.brandingOrgPhone}
                  orgEmail={election.brandingOrgEmail} orgWebsite={election.brandingOrgWebsite} />
              </div>
              {canRefreshBranding && <div className="mt-4">
                <ActionForm action={refreshElectionBranding.bind(null, election.id)} submitLabel="Refresh from organisation"
                  submitClass="btn btn-secondary btn-sm"
                  confirm="Replace this draft election's saved branding with the current organisation and department branding? This will not change the election schedule, voters, candidates, or other settings." />
                <p className="hint mt-2">Available only while the election is a draft. This refresh is deliberate and audit-logged.</p>
              </div>}
            </section>
          </div>
        )}

        {step === 5 && readiness && (
          <ReviewAndLaunchSection election={election} readiness={readiness} superAdmin={superAdmin} lifecycleHistory={history} />
        )}
      </DraftStepShell>
    );
  }

  const serverNow = await getDatabaseNow();
  const [voterCountRows, participatedRows, ballotRows, optionRows] = await Promise.all([
    db.select({ n: count() }).from(voters).where(eq(voters.electionId, id)),
    db.select({ n: count() }).from(voters).where(and(eq(voters.electionId, id), eq(voters.hasVoted, true))),
    db.select({ n: count() }).from(ballots).where(and(eq(ballots.electionId, id), isNull(ballots.runoffRoundId))),
    db.select({ n: count() }).from(options).where(eq(options.electionId, id)),
  ]);
  const [history, pendingLifecycleEmails] = await Promise.all([lifecycleEvents(id), pendingLifecycleEmailNotices(id)]);
  return (
    <OverviewSection
      election={election}
      superAdmin={superAdmin}
      serverNow={serverNow}
      stats={{
        eligibleVoters: Number(voterCountRows[0]?.n ?? 0),
        participated: Number(participatedRows[0]?.n ?? 0),
        originalBallots: Number(ballotRows[0]?.n ?? 0),
        optionsCount: Number(optionRows[0]?.n ?? 0),
      }}
      pendingLifecycleEmails={pendingLifecycleEmails}
      lifecycleHistory={history}
    />
  );
}
