'use client';

import { useRef, useState } from 'react';
import type { ActionState } from '@/lib/action-utils';
import { ELECTION_CLONE_SECTIONS, type ElectionCloneSection, validateElectionCloneDependencies } from '@/lib/election-clone';
import { DEFAULT_ELECTION_TIMEZONE } from '@/lib/timezone';
import { DateTimeField } from '@/components/DateTimeField';
import { ElectionScheduleFields } from '@/components/ElectionScheduleFields';
import { ActionForm } from '@/components/ActionForm';

type Review = { title: string; timezone: string; opensAt: string; closesAt: string; nominationsCloseAt: string };

function reviewDate(value: string, timezone: string) {
  return value ? `${value.replace('T', ' ')} (${timezone})` : 'Not set';
}

export function ElectionCloneForm({
  action,
  sourceTitle,
  sourceNominationsEnabled,
  sourceVoterVerificationMethod,
  sourceNominatorVerificationMethod,
  sourceContestantVerificationMethod,
  sourceContestantEligibility,
  sourceSharedMembershipIdsEnabled,
}: {
  action: (prev: ActionState, fd: FormData) => Promise<ActionState>;
  sourceTitle: string;
  sourceNominationsEnabled: boolean;
  sourceVoterVerificationMethod: string;
  sourceNominatorVerificationMethod: string;
  sourceContestantVerificationMethod: string;
  sourceContestantEligibility: string;
  sourceSharedMembershipIdsEnabled: boolean;
}) {
  const [step, setStep] = useState(1);
  const [timezone, setTimezone] = useState(DEFAULT_ELECTION_TIMEZONE);
  const [sections, setSections] = useState<ElectionCloneSection[]>(ELECTION_CLONE_SECTIONS.map(({ id }) => id));
  const [review, setReview] = useState<Review | null>(null);
  const scheduleRef = useRef<HTMLFieldSetElement>(null);
  const nominationSettingsSelected = sourceNominationsEnabled && sections.includes('nomination');
  const dependencyError = validateElectionCloneDependencies({
    sections,
    voterVerificationMethod: sourceVoterVerificationMethod,
    nominatorVerificationMethod: sourceNominatorVerificationMethod,
    contestantVerificationMethod: sourceContestantVerificationMethod,
    contestantEligibility: sourceContestantEligibility,
    sourceNominationsEnabled,
    sourceSharedMembershipIdsEnabled,
  });

  function nextToReview() {
    const invalid = scheduleRef.current?.querySelector< HTMLInputElement >(':invalid');
    if (invalid) {
      invalid.reportValidity();
      return;
    }
    const form = scheduleRef.current?.closest('form');
    if (!form) return;
    const data = new FormData(form);
    setReview({
      title: String(data.get('title') ?? ''),
      timezone: String(data.get('timezone') ?? ''),
      opensAt: String(data.get('opensAt') ?? ''),
      closesAt: String(data.get('closesAt') ?? ''),
      nominationsCloseAt: String(data.get('nominationsCloseAt') ?? ''),
    });
    setStep(3);
  }

  function toggleSection(id: ElectionCloneSection) {
    setSections((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
    setReview(null);
  }

  function selectAll(selected: boolean) {
    setSections(selected ? ELECTION_CLONE_SECTIONS.map(({ id }) => id) : []);
    setReview(null);
  }

  return <ActionForm
    action={action}
    className="mt-4 space-y-4"
    submitLabel={step === 3 ? 'Create new draft' : undefined}
    submitClass="btn btn-primary w-full sm:w-auto"
    confirm="Create a new draft from this configuration? It will have a fresh schedule and no voters, candidates, nominations, ballots, PINs, links, or results."
  >
    <ol className="grid grid-cols-3 gap-2 text-xs font-semibold sm:text-sm" aria-label="Clone election steps">
      {['Choose settings', 'Set new schedule', 'Review'].map((label, index) => <li key={label} aria-current={step === index + 1 ? 'step' : undefined} className={`rounded-control border px-2 py-2 text-center ${step === index + 1 ? 'border-indigo-700 bg-indigo-50 text-indigo-950' : 'border-slate-200 text-slate-600'}`}>{index + 1}. {label}</li>)}
    </ol>

    <fieldset hidden={step !== 1} className="space-y-3">
      <legend className="font-semibold">Choose configuration sections to copy</legend>
      <p className="text-sm text-slate-600">All safe settings are selected initially. Election records and voter-specific data are always excluded.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => selectAll(true)}>Select all</button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => selectAll(false)}>Deselect all</button>
      </div>
      <div className="grid gap-2">
        {ELECTION_CLONE_SECTIONS.map((section) => <label key={section.id} className="flex min-h-12 items-start gap-3 rounded-control border border-slate-200 p-3">
          <input type="checkbox" name="sections" value={section.id} checked={sections.includes(section.id)} onChange={() => toggleSection(section.id)} className="mt-0.5 h-5 w-5 shrink-0 accent-indigo-700" />
          <span><span className="block font-semibold">{section.label}</span><span className="mt-0.5 block text-sm text-slate-600">{section.description}</span></span>
        </label>)}
      </div>
      <p className="text-sm text-slate-700">The new election will start with no voter register, membership records, options/candidates, nominations, ballots, results, runoff records, tokens, or audit history.</p>
      {dependencyError && <p role="alert" className="rounded-control border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">{dependencyError}</p>}
      <button type="button" className="btn btn-primary" disabled={!!dependencyError} onClick={() => setStep(2)}>Continue to schedule</button>
    </fieldset>

    <fieldset ref={scheduleRef} hidden={step !== 2} className="space-y-4">
      <legend className="font-semibold">Set up the new election</legend>
      <p className="text-sm text-slate-600">The source election’s dates and timezone are shown only as source details; they are never reused.</p>
      <div>
        <label className="label" htmlFor="clone-election-title">New election title</label>
        <input id="clone-election-title" name="title" className="input" required={step === 2} minLength={3} maxLength={200} defaultValue={`${sourceTitle} (copy)`} />
      </div>
      <ElectionScheduleFields opensAt="" closesAt="" mode="draft" required={step === 2} onTimezoneChange={setTimezone} />
      {nominationSettingsSelected && <div className="rounded-control border border-slate-200 p-3">
        <DateTimeField name="nominationsCloseAt" label="New nomination deadline" required={step === 2} timezone={timezone} />
        <p className="hint">This date must be in the future and before voting opens. The election timezone is used when saving.</p>
      </div>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-secondary" onClick={() => setStep(1)}>Back</button>
        <button type="button" className="btn btn-primary" onClick={nextToReview}>Review new election</button>
      </div>
    </fieldset>

    <fieldset hidden={step !== 3} className="space-y-3">
      <legend className="font-semibold">Review before creating</legend>
      <dl className="grid gap-2 rounded-control bg-slate-50 p-4 text-sm sm:grid-cols-[10rem_1fr]">
        <dt className="font-semibold">Source election</dt><dd>{sourceTitle} (unchanged)</dd>
        <dt className="font-semibold">New title</dt><dd>{review?.title || 'Not set'}</dd>
        <dt className="font-semibold">Configuration sections</dt><dd>{sections.length ? ELECTION_CLONE_SECTIONS.filter(({ id }) => sections.includes(id)).map(({ label }) => label).join(', ') : 'None selected'}</dd>
        <dt className="font-semibold">Not selected</dt><dd>{ELECTION_CLONE_SECTIONS.filter(({ id }) => !sections.includes(id)).map(({ label }) => label).join(', ') || 'None'}</dd>
        <dt className="font-semibold">New timezone</dt><dd>{review?.timezone || 'Not set'}</dd>
        <dt className="font-semibold">Voting window</dt><dd>{review ? `${reviewDate(review.opensAt, review.timezone)} – ${reviewDate(review.closesAt, review.timezone)}` : 'Not set'}</dd>
        {nominationSettingsSelected && <><dt className="font-semibold">Nomination deadline</dt><dd>{review ? reviewDate(review.nominationsCloseAt, review.timezone) : 'Not set'}</dd></>}
        <dt className="font-semibold">Always reset</dt><dd>Voter and membership records, options and candidates, nominations, access data, venue settings, votes, results, runoffs, and audit history.</dd>
      </dl>
      <p className="rounded-control border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">The new election is a Draft. Its voters, options/candidates, nominations, credentials, ballots, results, runoffs, access tokens, and audit history will be empty. You must add the new election’s options and voter register before launch.</p>
      <button type="button" className="btn btn-secondary" onClick={() => setStep(2)}>Back to schedule</button>
    </fieldset>
  </ActionForm>;
}
