'use client';

import { useState } from 'react';
import type { Election } from '@/lib/db/schema';
import { ActionForm } from './ActionForm';
import { HelpTip } from './HelpTip';
import { PositionsPicker } from './PositionsPicker';
import { saveElectionSection } from '@/lib/actions/elections';

export function ElectionBasicsForm({
  election,
  superAdmin,
}: {
  election: Election;
  superAdmin: boolean;
}) {
  const [type, setType] = useState<'candidate' | 'poll'>(election.type);

  return (
    <ActionForm
      action={saveElectionSection.bind(null, election.id, 'basics')}
      className="form-stack"
      submitLabel="Save details & positions"
      submitClass="btn btn-primary w-full sm:w-auto"
    >
      <div>
        <label htmlFor="title" className="label">
          Election title *
        </label>
        <input
          id="title"
          name="title"
          className="input"
          required
          minLength={3}
          maxLength={200}
          defaultValue={election.title}
        />
      </div>
      <div>
        <label htmlFor="description" className="label">
          Description
        </label>
        <textarea
          id="description"
          name="description"
          className="input"
          rows={3}
          maxLength={5000}
          defaultValue={election.description ?? ''}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <div className="mb-1.5 flex items-center gap-2">
            <label htmlFor="type" className="label mb-0">
              Election type
            </label>
            <HelpTip label="Election type">
              Candidate elections group options by position and seat count. Polls collect choices for a single question.
            </HelpTip>
          </div>
          <select
            id="type"
            name="type"
            className="input"
            value={type}
            onChange={(event) => setType(event.target.value as 'candidate' | 'poll')}
          >
            <option value="candidate">Candidate election</option>
            <option value="poll">Poll</option>
          </select>
        </div>
        {type === 'candidate' && (
          <div className="flex items-end">
            <label className="flex min-h-12 items-center gap-3 text-sm">
              <input
                type="checkbox"
                name="requireImages"
                defaultChecked={election.requireImages}
                className="h-5 w-5 accent-indigo-700"
              />
              Require a photo for every candidate
            </label>
          </div>
        )}
      </div>

      {type === 'candidate' && (
        <PositionsPicker
          initialPositions={election.nominationPositions}
          initialSeats={election.positionSeats}
        />
      )}

      {superAdmin && (
        <label className="flex min-h-12 items-center gap-3 text-sm">
          <input
            type="checkbox"
            name="liveResults"
            defaultChecked={election.liveResults}
            className="h-5 w-5 accent-indigo-700"
          />
          Allow admins to see live results while voting is open
        </label>
      )}
    </ActionForm>
  );
}
