import { ActionForm } from '@/components/ActionForm';
import { ElectionBasicsForm } from '@/components/ElectionBasicsForm';
import { ElectionCountdown } from '@/components/ElectionCountdown';
import { ElectionScheduleFields } from '@/components/ElectionScheduleFields';
import { HelpTip } from '@/components/HelpTip';
import { saveElectionSection } from '@/lib/actions/elections';
import type { Election } from '@/lib/db/schema';
import { getDatabaseNow } from '@/lib/db/server-time';

const iso = (d: Date | null | undefined) => d?.toISOString() ?? null;

export async function BasicsAndScheduleSection({
  election,
  superAdmin,
}: {
  election: Election;
  superAdmin: boolean;
}) {
  const serverNow = await getDatabaseNow();

  return (
    <div className="space-y-6">
      <section id="basics" className="card scroll-mt-24">
        <div className="mb-1 flex items-center gap-2">
          <h2 className="text-lg font-bold">Election details &amp; positions</h2>
          <HelpTip label="Election basics">
            Set the election title, ballot type, candidate photo rule, and (for candidate elections) the available positions and seat counts.
          </HelpTip>
        </div>
        <p className="mb-4 text-sm text-slate-600">
          Set the election name, ballot type, and positions before adding candidates.
        </p>
        <ElectionBasicsForm election={election} superAdmin={superAdmin} />
      </section>

      <section id="schedule" className="card scroll-mt-24">
        <div className="mb-1 flex items-center gap-2">
          <h2 className="text-lg font-bold">Schedule</h2>
          <HelpTip label="Election schedule">
            Voting opens and closes at the saved times in the election timezone. Once launched, only closing-time extensions are normally permitted.
          </HelpTip>
        </div>
        <p className="mb-4 text-sm text-slate-600">
          Current election timezone: <strong>{election.timezone}</strong>.
        </p>
        <ActionForm
          action={saveElectionSection.bind(null, election.id, 'schedule')}
          className="form-stack"
          submitLabel="Save schedule"
          submitClass="btn btn-primary w-full sm:w-auto"
        >
          <ElectionScheduleFields
            opensAt={iso(election.opensAt)!}
            closesAt={iso(election.closesAt)!}
            timezone={election.timezone}
          />
        </ActionForm>
        <ElectionCountdown
          className="mt-4 border-t border-slate-100 pt-3"
          opensAt={election.opensAt.toISOString()}
          closesAt={election.closesAt.toISOString()}
          status={election.status}
          serverNow={serverNow.toISOString()}
          timezone={election.timezone}
        />
      </section>
    </div>
  );
}
