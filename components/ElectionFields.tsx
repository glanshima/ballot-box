'use client';

import { useState } from 'react';
import type { Election } from '@/lib/db/schema';
import { DateTimeField } from './DateTimeField';
import { PositionsPicker } from './PositionsPicker';
import { HelpTip } from './HelpTip';
import { DEFAULT_ELECTION_TIMEZONE } from '@/lib/timezone';

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

/** Shared by "new election" and "edit election". `mode` limits what can be changed. */
export function ElectionFields({ election, mode = 'full', canSetLive }: {
  election?: Election;
  /** full = draft/new; extend = open (only closing time); readonly = closed/published */
  mode?: 'full' | 'extend' | 'readonly';
  typeLocked?: boolean;
  canSetLive: boolean;
}) {
  const locked = mode !== 'full';
  const [type, setType] = useState<'candidate' | 'poll'>(election?.type ?? 'candidate');
  const [nominationsEnabled, setNominationsEnabled] = useState(election?.nominationsEnabled ?? false);
  const [nominationMode, setNominationMode] = useState<'self' | 'member'>(election?.nominationMode ?? 'self');
  const [timezone, setTimezone] = useState(election?.timezone ?? DEFAULT_ELECTION_TIMEZONE);
  return (
    <div className="space-y-5">
      <div>
        <label htmlFor="title" className="label">Title *</label>
        <input id="title" name="title" className="input" required maxLength={200} defaultValue={election?.title} disabled={locked} />
      </div>
      <div>
        <label htmlFor="description" className="label">Description</label>
        <textarea id="description" name="description" rows={3} maxLength={5000} className="input" defaultValue={election?.description ?? ''} disabled={locked} />
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <div className="mb-1.5 flex items-center gap-2"><label htmlFor="type" className="label mb-0">Type *</label><HelpTip label="Election type">Candidate elections group candidates by position. Polls collect choices for one question and do not use candidate positions.</HelpTip></div>
          <select id="type" name="type" className="input" value={type} onChange={(event) => setType(event.target.value as 'candidate' | 'poll')} disabled={locked}>
            <option value="candidate">Candidate election (people running for positions)</option>
            <option value="poll">Poll (any other question)</option>
          </select>
        </div>
        {type === 'candidate' && <div className="flex items-end">
          <label className="flex min-h-11 items-center gap-3 text-sm">
            <input type="checkbox" name="requireImages" defaultChecked={election?.requireImages} disabled={locked} className="h-5 w-5 accent-indigo-700" />
            Require a photo for every candidate
          </label>
        </div>}
      </div>
      <div>
        <div className="mb-3 max-w-xl">
          <label htmlFor="electionTimezone" className="label">Election timezone</label>
          <input id="electionTimezone" name="timezone" className="input" list="election-timezones" value={timezone} onChange={(event) => setTimezone(event.target.value)} disabled={locked} required />
          {locked && <input type="hidden" name="timezone" value={timezone} />}
          <datalist id="election-timezones">
            {['Africa/Lagos', 'Africa/Accra', 'Africa/Nairobi', 'Africa/Johannesburg', 'UTC', 'Europe/London', 'Europe/Paris', 'America/New_York', 'America/Chicago', 'America/Los_Angeles', 'Asia/Dubai', 'Asia/Kolkata', 'Asia/Tokyo'].map((zone) => <option key={zone} value={zone} />)}
          </datalist>
          <p className="hint">Enter an IANA timezone such as Africa/Lagos. This controls how schedule inputs are interpreted and displayed.</p>
        </div>
        <div className="mb-2 flex items-center gap-2"><p className="text-sm font-semibold text-slate-800">Voting window</p><HelpTip label="Voting window">Voters can cast ballots only between these dates. When an election is open, its closing time may be extended.</HelpTip></div>
        <div className="grid gap-5 sm:grid-cols-2">
        <DateTimeField name="opensAt" label="Voting opens *" required defaultValue={iso(election?.opensAt)} disabled={locked} timezone={timezone} />
        {/* closing time stays editable while open (extension only) */}
        <DateTimeField name="closesAt" label="Voting closes *" required defaultValue={iso(election?.closesAt)} disabled={mode === 'readonly'} timezone={timezone} />
        </div>
      </div>

      {type === 'candidate' && <fieldset className="space-y-4 rounded-lg border border-slate-200 p-4" disabled={locked}>
        <legend className="px-1 text-sm font-semibold">Positions and seats</legend>
        <PositionsPicker initialPositions={election?.nominationPositions ?? []} initialSeats={election?.positionSeats ?? {}} />
      </fieldset>}

      <fieldset className="space-y-4 rounded-lg border border-slate-200 p-4" disabled={locked}>
        <legend className="px-1 text-sm font-semibold">Public form</legend>
        <HelpTip label="Public forms">The public form can collect candidate nominations or poll suggestions until the configured deadline. Candidate nominations may use self-submission or verified-member nominators.</HelpTip>
        <label className="flex min-h-11 items-center gap-3 text-sm">
          <input type="checkbox" name="nominationsEnabled" checked={nominationsEnabled} onChange={(event) => setNominationsEnabled(event.target.checked)} className="h-5 w-5 accent-indigo-700" />
          Accept nominations or poll suggestions while the election is a draft
        </label>
        <div hidden={!nominationsEnabled}><DateTimeField name="nominationsCloseAt" label="Nominations close (optional)" defaultValue={iso(election?.nominationsCloseAt)} timezone={timezone} /></div>
        <div hidden={!nominationsEnabled || type !== 'candidate'}>
          <label htmlFor="nomineeContactRequirement" className="label">Candidate contact required</label>
          <select id="nomineeContactRequirement" name="nomineeContactRequirement" className="input" defaultValue={election?.nomineeContactRequirement ?? 'either'}>
            <option value="email">Email required</option>
            <option value="phone">Phone number required</option>
            <option value="either">Email or phone required</option>
          </select>
          <p className="hint">Candidates may provide both email and phone. This rule applies to self-nominations and member-nominated candidates.</p>
        </div>
        {nominationsEnabled && <div>
          <label htmlFor="nominationMode" className="label">Who can nominate?</label>
          <select id="nominationMode" name="nominationMode" className="input" value={nominationMode} onChange={(event) => setNominationMode(event.target.value as 'self' | 'member')}>
            <option value="self">Aspirants nominate themselves (public form)</option>
            <option value="member">Verified members nominate candidates</option>
          </select>
          <p className="hint">
            Member mode checks the nominator&apos;s email against the voter roll with a one-time code. Existing elections keep
            self-nomination.
          </p>
        </div>}
        <div hidden={!nominationsEnabled || type !== 'candidate' || nominationMode !== 'member'} className="grid gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="minNominators" className="label">Minimum nominators</label>
            <input id="minNominators" name="minNominators" type="number" min={1} max={10} className="input" defaultValue={election?.minNominators ?? 2} />
          </div>
          <div>
            <label htmlFor="maxNominators" className="label">Maximum nominators</label>
            <input id="maxNominators" name="maxNominators" type="number" min={1} max={10} className="input" defaultValue={election?.maxNominators ?? 3} />
          </div>
          <div>
            <label htmlFor="consentHours" className="label">Consent link expires (hours)</label>
            <input id="consentHours" name="consentHours" type="number" min={1} max={720} className="input" defaultValue={election?.consentHours ?? 72} />
          </div>
        </div>
        <div hidden={!nominationsEnabled || type !== 'poll' || nominationMode !== 'member'}>
          <label htmlFor="maxOptionSuggestions" className="label">Maximum poll suggestions</label>
          <input id="maxOptionSuggestions" name="maxOptionSuggestions" type="number" min={1} max={50} className="input" defaultValue={election?.maxOptionSuggestions ?? 10} />
          <p className="hint">Used for poll item suggestions. Minimum and maximum nominators apply to candidate elections.</p>
        </div>
        <label hidden={!nominationsEnabled || type !== 'candidate'} className="flex min-h-11 items-center gap-3 text-sm">
          <input type="checkbox" name="requirePurchaseEvidence" defaultChecked={election?.requirePurchaseEvidence} className="h-5 w-5 accent-indigo-700" />
          Require evidence of nomination-form purchase (otherwise optional)
        </label>
        <div hidden={!nominationsEnabled}>
          <label htmlFor="nominationInstructions" className="label">Instructions shown on the form</label>
          <textarea id="nominationInstructions" name="nominationInstructions" rows={3} maxLength={2000} className="input" defaultValue={election?.nominationInstructions ?? ''} placeholder="Where to buy the form, fee, deadline details…" />
        </div>
      </fieldset>

      {canSetLive && (
        <div>
        <label className="flex min-h-11 items-center gap-3 text-sm">
          <input type="checkbox" name="liveResults" defaultChecked={election?.liveResults} disabled={locked} className="h-5 w-5 accent-indigo-700" />
          Allow admins to see live results while voting is open
        </label>
        <HelpTip label="Live results">When enabled, election admins can see results while voting is open. It does not make live results public.</HelpTip>
        </div>
      )}
    </div>
  );
}
