import Link from 'next/link';
import { ActionForm } from '@/components/ActionForm';
import { ElectionBrandingForm } from '@/components/ElectionBrandingForm';
import { ElectionCountdown } from '@/components/ElectionCountdown';
import { ElectionScheduleFields } from '@/components/ElectionScheduleFields';
import { HelpTip } from '@/components/HelpTip';
import { VoterHeader } from '@/components/VoterHeader';
import { saveElectionSection } from '@/lib/actions/elections';
import type { Election } from '@/lib/db/schema';
import { CHANNEL_LABEL } from '@/lib/messaging/channels';
import type { Channel } from '@/lib/messaging/types';
import { formatInTimeZone } from '@/lib/timezone';

const iso = (d: Date | null | undefined) => d?.toISOString() ?? null;

export function SettingsSection({
  election,
  superAdmin,
  serverNow,
}: {
  election: Election;
  superAdmin: boolean;
  serverNow: Date;
}) {
  const id = election.id;
  const open = election.status === 'open';
  const channels = (election.deliveryChannels as Channel[]).map((c) => CHANNEL_LABEL[c] ?? c);

  return (
    <div className="space-y-6">
      <section className="card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold">Election configuration</h2>
          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
            Locked after launch
          </span>
        </div>
        <dl className="grid gap-x-6 gap-y-2.5 text-sm sm:grid-cols-[12rem_1fr]">
          <dt className="font-semibold text-slate-600">Title</dt>
          <dd className="font-medium text-slate-900">{election.title}</dd>

          <dt className="font-semibold text-slate-600">Ballot type</dt>
          <dd>{election.type === 'candidate' ? 'Candidate election' : 'Poll'}</dd>

          {election.description && (
            <>
              <dt className="font-semibold text-slate-600">Description</dt>
              <dd className="whitespace-pre-line text-slate-700">{election.description}</dd>
            </>
          )}

          {election.type === 'candidate' && (
            <>
              <dt className="font-semibold text-slate-600">Positions &amp; seats</dt>
              <dd>
                {election.nominationPositions.length === 0
                  ? 'None configured'
                  : election.nominationPositions
                      .map((p) => `${p} (${election.positionSeats?.[p] ?? 1} seat${(election.positionSeats?.[p] ?? 1) === 1 ? '' : 's'})`)
                      .join(' · ')}
              </dd>

              <dt className="font-semibold text-slate-600">Candidate photos</dt>
              <dd>{election.requireImages ? 'Required' : 'Optional'}</dd>
            </>
          )}

          <dt className="font-semibold text-slate-600">Live results (admins)</dt>
          <dd>{election.liveResults ? 'Enabled while open' : 'Hidden until closed'}</dd>

          <dt className="font-semibold text-slate-600">Nominations / suggestions</dt>
          <dd>
            {election.nominationsEnabled
              ? `Enabled (${election.nominationMode === 'member' ? 'Verified members' : 'Self-nomination'})`
              : 'Disabled'}
          </dd>

          <dt className="font-semibold text-slate-600">Delivery channels</dt>
          <dd>{channels.length ? channels.join(' → ') : 'None'}</dd>

          <dt className="font-semibold text-slate-600">Pre-open voter PINs</dt>
          <dd>
            {election.pinSetupBeforeOpen
              ? `Enabled (${election.voterPinPattern}, ${election.voterPinLength} characters)`
              : 'Off'}
          </dd>

          <dt className="font-semibold text-slate-600">Voting location</dt>
          <dd>
            {election.votingLocation === 'venue_only'
              ? `Venue only${election.venueName ? ` (${election.venueName})` : ''}${election.requireGeofence ? ' + geofence check' : ''}`
              : 'Anywhere'}
          </dd>

          <dt className="font-semibold text-slate-600">Verification methods</dt>
          <dd>
            Voter: {election.voterVerificationMethod} · Nominator: {election.nominatorVerificationMethod} · Contestant:{' '}
            {election.contestantVerificationMethod}
          </dd>
        </dl>
        <div className="border-t border-slate-100 pt-3">
          <Link href={`/admin/elections/${id}/access`} className="text-sm font-semibold text-indigo-700 underline">
            Manage access codes, shared link &amp; public sharing categories →
          </Link>
        </div>
      </section>

      <section id="schedule" className="card scroll-mt-24">
        <div className="mb-1 flex items-center gap-2">
          <h2 className="text-lg font-bold">Schedule</h2>
          <HelpTip label="Schedule updates">
            While voting is open, the closing time can only be extended. Other schedule changes are locked after launch.
          </HelpTip>
        </div>
        <p className="mb-3 text-sm text-slate-600">Election timezone: {election.timezone}</p>
        {open ? (
          <ActionForm
            action={saveElectionSection.bind(null, id, 'schedule')}
            className="form-stack"
            submitLabel="Extend closing time"
            submitClass="btn btn-primary w-full sm:w-auto"
          >
            <p className="text-sm">
              Opening time: {formatInTimeZone(election.opensAt, election.timezone)} ({election.timezone})
            </p>
            <ElectionScheduleFields
              opensAt={iso(election.opensAt)!}
              closesAt={iso(election.closesAt)!}
              timezone={election.timezone}
              mode="extend"
            />
          </ActionForm>
        ) : (
          <p className="text-sm text-slate-700">
            Voting ran from {formatInTimeZone(election.opensAt, election.timezone)} to{' '}
            {formatInTimeZone(election.closesAt, election.timezone)} ({election.timezone}).
          </p>
        )}
        <ElectionCountdown
          className="mt-4 border-t border-slate-100 pt-3"
          opensAt={election.opensAt.toISOString()}
          closesAt={election.closesAt.toISOString()}
          status={election.status}
          serverNow={serverNow.toISOString()}
          timezone={election.timezone}
        />
      </section>

      <section id="branding" className="card scroll-mt-24">
        <div className="mb-2 flex items-center gap-2">
          <h2 className="text-lg font-bold">Branding</h2>
          <HelpTip label="Election branding">
            Branding appears on public forms, voter pages, and exported PDFs.
          </HelpTip>
        </div>
        {superAdmin ? (
          <ElectionBrandingForm election={election} />
        ) : (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <VoterHeader
              title={election.title}
              brandingMode={election.brandingMode}
              logoLayout={election.brandingLogoLayout}
              bannerUrl={election.brandingBannerUrl}
              leftLogoUrl={election.brandingLeftLogoUrl}
              rightLogoUrl={election.brandingRightLogoUrl}
              orgName={election.brandingOrgName}
              orgAddress={election.brandingOrgAddress}
              orgPhone={election.brandingOrgPhone}
              orgEmail={election.brandingOrgEmail}
              orgWebsite={election.brandingOrgWebsite}
            />
          </div>
        )}
      </section>
    </div>
  );
}
