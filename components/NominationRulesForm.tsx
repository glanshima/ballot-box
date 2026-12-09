'use client';

import { useState } from 'react';
import type { Election } from '@/lib/db/schema';
import { ActionForm } from './ActionForm';
import { DateTimeField } from './DateTimeField';
import { saveElectionSection } from '@/lib/actions/elections';

export function NominationRulesForm({ election }: { election: Election }) {
  const isCandidate = election.type === 'candidate';
  const [enabled, setEnabled] = useState(election.nominationsEnabled);
  const [mode, setMode] = useState<'self' | 'member'>(election.nominationMode);

  return (
    <ActionForm
      action={saveElectionSection.bind(null, election.id, 'nominations')}
      className="form-stack"
      submitLabel={isCandidate ? 'Save nomination rules' : 'Save suggestion rules'}
      submitClass="btn btn-primary w-full sm:w-auto"
    >
      <input type="hidden" name="timezone" value={election.timezone} />
      <label className="flex min-h-11 items-center gap-3 text-sm font-semibold text-slate-800">
        <input
          className="h-5 w-5 accent-indigo-700"
          type="checkbox"
          name="nominationsEnabled"
          checked={enabled}
          onChange={(event) => setEnabled(event.target.checked)}
        />
        {isCandidate
          ? 'Accept public or member-backed candidate nominations while in draft'
          : 'Accept member-suggested poll options while in draft'}
      </label>

      <fieldset hidden={!enabled} disabled={!enabled} className="space-y-4">
        <DateTimeField
          name="nominationsCloseAt"
          label={isCandidate ? 'Nominations close (optional)' : 'Suggestions close (optional)'}
          defaultValue={election.nominationsCloseAt?.toISOString() ?? null}
          timezone={election.timezone}
        />

        {isCandidate && (
          <div>
            <label className="label" htmlFor="nomineeContactRequirement">
              Candidate contact required
            </label>
            <select
              className="input"
              id="nomineeContactRequirement"
              name="nomineeContactRequirement"
              defaultValue={election.nomineeContactRequirement}
            >
              <option value="email">Email required</option>
              <option value="phone">Phone number required</option>
              <option value="either">Email or phone required</option>
            </select>
            <p className="hint">
              Applies to both self-nominations and member-nominated candidates.
            </p>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="nominationMode" className="label">
              {isCandidate ? 'Who can nominate?' : 'Who can suggest options?'}
            </label>
            <select
              className="input"
              id="nominationMode"
              name="nominationMode"
              value={mode}
              onChange={(event) => setMode(event.target.value as 'self' | 'member')}
            >
              {isCandidate ? (
                <>
                  <option value="self">Aspirants nominate themselves (public form)</option>
                  <option value="member">Verified members nominate candidates</option>
                </>
              ) : (
                <>
                  <option value="self">Disabled (admin-added options only)</option>
                  <option value="member">Verified members suggest poll options</option>
                </>
              )}
            </select>
            <p className="hint">
              Member mode checks eligibility using this election&apos;s voter or membership roll.
            </p>
          </div>
          <div>
            <label className="label" htmlFor="nominationInstructions">
              Instructions shown on the form
            </label>
            <textarea
              className="input"
              id="nominationInstructions"
              name="nominationInstructions"
              rows={3}
              maxLength={2000}
              defaultValue={election.nominationInstructions ?? ''}
              placeholder="Requirements, fees, deadlines…"
            />
          </div>
        </div>

        {isCandidate && (
          <fieldset disabled={mode !== 'member'} hidden={mode !== 'member'} className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="label" htmlFor="minNominators">
                Minimum nominators
              </label>
              <input
                className="input"
                id="minNominators"
                name="minNominators"
                type="number"
                min={1}
                max={10}
                defaultValue={election.minNominators}
              />
            </div>
            <div>
              <label className="label" htmlFor="maxNominators">
                Maximum nominators
              </label>
              <input
                className="input"
                id="maxNominators"
                name="maxNominators"
                type="number"
                min={1}
                max={10}
                defaultValue={election.maxNominators}
              />
            </div>
            <div>
              <label className="label" htmlFor="consentHours">
                Consent link expiry (hours)
              </label>
              <input
                className="input"
                id="consentHours"
                name="consentHours"
                type="number"
                min={1}
                max={720}
                defaultValue={election.consentHours}
              />
            </div>
          </fieldset>
        )}

        {isCandidate && (
          <label className="flex min-h-11 items-center gap-3 text-sm">
            <input
              type="checkbox"
              name="requirePurchaseEvidence"
              defaultChecked={election.requirePurchaseEvidence}
              className="h-5 w-5 accent-indigo-700"
            />
            Require proof of nomination-form purchase
          </label>
        )}

        {!isCandidate && (
          <fieldset disabled={mode !== 'member'} hidden={mode !== 'member'}>
            <label className="label" htmlFor="maxOptionSuggestions">
              Maximum poll suggestions
            </label>
            <input
              className="input max-w-xs"
              id="maxOptionSuggestions"
              name="maxOptionSuggestions"
              type="number"
              min={1}
              max={50}
              defaultValue={election.maxOptionSuggestions}
            />
          </fieldset>
        )}
      </fieldset>
    </ActionForm>
  );
}
