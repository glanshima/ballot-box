import type { Election, ElectionMembershipRole } from '@/lib/db/schema';
import { launchProblems } from '@/lib/election-rules';

export type DraftStepNumber = 1 | 2 | 3 | 4 | 5;
export type ReadinessState = 'complete' | 'attention' | 'blocked';

export type DraftStepSummary = {
  step: DraftStepNumber;
  label: string;
  shortLabel: string;
  status: ReadinessState;
  detail: string;
  statusCopy: string;
  tooltip: string;
};

export type ChecklistItem = {
  id: string;
  title: string;
  status: ReadinessState;
  detail: string;
  step: DraftStepNumber;
  anchor?: string;
};

export type DraftReadiness = {
  steps: DraftStepSummary[];
  checklist: ChecklistItem[];
  launchProblems: string[];
  launchReady: boolean;
  missingPositions: string[];
  unknownPositions: string[];
  missingImagesCount: number;
};

export type WorkspaceTab = {
  href: string;
  label: string;
  badge?: number;
};

export function parseDraftStep(raw: string | undefined): DraftStepNumber {
  const n = Number.parseInt(raw ?? '1', 10);
  if (n >= 1 && n <= 5) return n as DraftStepNumber;
  return 1;
}

export function buildDraftReadiness(args: {
  election: Pick<
    Election,
    | 'title'
    | 'status'
    | 'type'
    | 'requireImages'
    | 'opensAt'
    | 'closesAt'
    | 'nominationsEnabled'
    | 'nominationsCloseAt'
    | 'nominationPositions'
    | 'positionSeats'
    | 'nominationMode'
    | 'voterVerificationMethod'
    | 'deliveryChannels'
  >;
  options: { imageUrl: string | null; position: string | null }[];
  voterCount: number;
  unlinkedVoterCount?: number;
  membershipCount?: number;
  pendingSelfNominations: number;
  pendingMemberNominees?: number;
  pendingSuggestions?: number;
  pendingSpouseEvidence?: number;
  unreachableVoters?: number;
  configuredChannelsCount?: number;
  now?: Date;
}): DraftReadiness {
  const {
    election,
    options,
    voterCount,
    unlinkedVoterCount = 0,
    membershipCount = 0,
    pendingSelfNominations,
    pendingMemberNominees = 0,
    pendingSuggestions = 0,
    pendingSpouseEvidence = 0,
    unreachableVoters = 0,
    configuredChannelsCount = 1,
    now = new Date(),
  } = args;

  const isCandidate = election.type === 'candidate';
  const problems = launchProblems({
    election,
    options,
    voterCount,
    pendingNominations: pendingSelfNominations,
    now,
  });

  const titleValid = election.title.trim().length >= 3;
  const scheduleValid = election.closesAt > election.opensAt && election.closesAt > now;
  const optionPositions = [...new Set(options.map((o) => o.position).filter((p): p is string => !!p))];
  const configuredPositions = new Set(election.nominationPositions);
  const missingPositions = isCandidate ? election.nominationPositions.filter((p) => !optionPositions.includes(p)) : [];
  const unknownPositions = isCandidate ? optionPositions.filter((p) => !configuredPositions.has(p)) : [];
  const invalidSeats = isCandidate
    && Object.values(election.positionSeats ?? {}).some((n) => !Number.isInteger(n) || n < 1 || n > 100);
  const positionsConfigured = !isCandidate || (configuredPositions.size > 0 && unknownPositions.length === 0 && !invalidSeats);
  const missingImagesCount = isCandidate && election.requireImages ? options.filter((o) => !o.imageUrl).length : 0;

  const step1Status: ReadinessState =
    !scheduleValid || !positionsConfigured
      ? 'blocked'
      : !titleValid
        ? 'attention'
        : 'complete';
  const step1Detail = !titleValid
    ? 'Add an election title (at least 3 characters)'
    : !scheduleValid
      ? 'Fix the voting opening and closing window'
      : isCandidate && configuredPositions.size === 0
        ? 'Select at least one position and seat count'
        : isCandidate && unknownPositions.length > 0
          ? `Add seat counts for: ${unknownPositions.join(', ')}`
          : isCandidate
            ? `${election.nominationPositions.length} position(s) configured`
            : 'Details and schedule saved';

  const step2Blocked = isCandidate
    ? options.length === 0 || missingPositions.length > 0 || missingImagesCount > 0 || pendingSelfNominations > 0
    : options.length < 2;
  const step2Attention = !step2Blocked && (
    (isCandidate && election.nominationMode === 'member' && pendingMemberNominees > 0)
    || (!isCandidate && pendingSuggestions > 0)
  );
  const step2Status: ReadinessState = step2Blocked ? 'blocked' : step2Attention ? 'attention' : 'complete';
  const step2Detail = isCandidate
    ? options.length === 0
      ? 'Add at least one candidate'
      : missingPositions.length > 0
        ? `Missing candidates for: ${missingPositions.join(', ')}`
        : missingImagesCount > 0
          ? `${missingImagesCount} candidate photo(s) required`
          : pendingSelfNominations > 0
            ? `${pendingSelfNominations} pending nomination(s) to review`
            : pendingMemberNominees > 0
              ? `${options.length} candidate(s) · ${pendingMemberNominees} nominee(s) in progress`
              : `${options.length} candidate(s) ready`
    : options.length < 2
      ? `Add at least 2 poll options (${options.length} added)`
      : pendingSuggestions > 0
        ? `${options.length} option(s) · ${pendingSuggestions} pending suggestion(s)`
        : `${options.length} option(s) ready`;

  const step3Blocked = voterCount === 0;
  const step3Attention = !step3Blocked && (
    (election.voterVerificationMethod === 'membership_number' && (membershipCount === 0 || unlinkedVoterCount > 0))
    || pendingSpouseEvidence > 0
  );
  const step3Status: ReadinessState = step3Blocked ? 'blocked' : step3Attention ? 'attention' : 'complete';
  const step3Detail = voterCount === 0
    ? 'Add at least one eligible voter'
    : step3Attention
      ? `${voterCount} voter(s) · check membership links or evidence`
      : `${voterCount} voter(s) registered`;

  const step4Attention = configuredChannelsCount === 0 || unreachableVoters > 0;
  const step4Status: ReadinessState = step4Attention ? 'attention' : 'complete';
  const step4Detail = configuredChannelsCount === 0
    ? 'No delivery provider configured (CSV export still works)'
    : unreachableVoters > 0
      ? `${unreachableVoters} voter(s) unreachable on selected channels`
      : 'Channels, access and branding configured';

  const launchReady = problems.length === 0;
  const hasAttention = step2Status === 'attention' || step3Status === 'attention' || step4Status === 'attention';
  const step5Status: ReadinessState = !launchReady ? 'blocked' : hasAttention ? 'attention' : 'complete';
  const step5Detail = !launchReady
    ? `${problems.length} launch blocker(s) remaining`
    : hasAttention
      ? 'Ready to launch · review optional notices'
      : 'Ready to launch';

  const steps: DraftStepSummary[] = [
    {
      step: 1, label: 'Basics & Schedule', shortLabel: 'Basics', status: step1Status, detail: step1Detail,
      statusCopy: isCandidate
        ? step1Status === 'complete'
          ? `${election.nominationPositions.length} positions set`
          : 'Needs positions'
        : scheduleValid && titleValid ? 'Ready' : 'Needs setup',
      tooltip: 'Select at least one position, seat count, and set the voting window.',
    },
    {
      step: 2,
      label: 'Candidates',
      shortLabel: 'Candidates',
      status: step2Status,
      detail: step2Detail,
      statusCopy: isCandidate ? (step2Status === 'complete' ? `${options.length} candidates` : `${options.length} candidates`) : `${options.length} options`,
      tooltip: isCandidate
        ? 'Add at least one candidate or nominee to each configured position.'
        : 'Add at least two ballot options before launching the poll.',
    },
    {
      step: 3, label: 'Voters', shortLabel: 'Voters', status: step3Status, detail: step3Detail,
      statusCopy: `${voterCount} voters`,
      tooltip: 'Add eligible voters and configure membership ID / phone verification rules.',
    },
    {
      step: 4, label: 'Delivery', shortLabel: 'Delivery', status: step4Status, detail: step4Detail,
      statusCopy: step4Attention ? 'Needs setup' : 'Configured ✓',
      tooltip: step4Attention
        ? 'Configure voting channels, access controls, and ballot branding.'
        : 'Voting channels, access controls, and ballot branding are configured.',
    },
    {
      step: 5, label: 'Review & Launch', shortLabel: 'Review', status: step5Status, detail: step5Detail,
      statusCopy: launchReady ? 'Ready to launch' : `${problems.length} blockers`,
      tooltip: launchReady
        ? 'All checks passed. Ready to launch.'
        : `Launch blockers: ${[
            step1Status !== 'complete' ? 'Basics & Schedule' : null,
            step2Status !== 'complete' ? 'Candidates' : null,
            step3Status !== 'complete' ? 'Voters' : null,
            step4Status !== 'complete' ? 'Delivery' : null,
          ].filter(Boolean).join(', ')}.`,
    },
  ];

  const checklist: ChecklistItem[] = [
    {
      id: 'details',
      title: 'Election title and type',
      status: titleValid ? 'complete' : 'attention',
      detail: titleValid ? `"${election.title}" (${isCandidate ? 'Candidate election' : 'Poll'})` : 'The title is shorter than the save form allows. Update it before saving changes.',
      step: 1,
      anchor: 'basics',
    },
    {
      id: 'schedule',
      title: 'Valid voting schedule',
      status: scheduleValid ? 'complete' : 'blocked',
      detail: scheduleValid
        ? 'Opening and closing times are valid and in the future.'
        : election.closesAt <= election.opensAt
          ? 'The closing time must be after the opening time.'
          : 'The closing time is in the past.',
      step: 1,
      anchor: 'schedule',
    },
  ];

  if (isCandidate) {
    checklist.push(
      {
        id: 'positions',
        title: 'Positions and seat counts',
        status: positionsConfigured ? 'complete' : 'blocked',
        detail: configuredPositions.size === 0
          ? 'Select at least one candidate position and seat count in Basics.'
          : unknownPositions.length > 0
            ? `Add seat counts in Basics for candidate positions: ${unknownPositions.join(', ')}.`
            : invalidSeats
              ? 'Each candidate position must have between 1 and 100 seats.'
              : `${election.nominationPositions.length} position(s) and seat counts configured.`,
        step: 1,
        anchor: 'positions',
      },
      {
        id: 'candidates',
        title: 'Candidates added for every position',
        status: options.length === 0 || missingPositions.length > 0 ? 'blocked' : 'complete',
        detail: options.length === 0
          ? 'Add at least one candidate before launching.'
          : missingPositions.length > 0
            ? `Add at least one candidate for: ${missingPositions.join(', ')}.`
            : `${options.length} candidate(s) placed on the ballot.`,
        step: 2,
        anchor: 'options',
      },
    );

    if (election.requireImages) {
      checklist.push({
        id: 'images',
        title: 'Candidate photos uploaded',
        status: missingImagesCount > 0 ? 'blocked' : 'complete',
        detail: missingImagesCount > 0
          ? `${missingImagesCount} candidate(s) still need a photo because candidate photos are required.`
          : 'Every candidate has an uploaded photo.',
        step: 2,
        anchor: 'options',
      });
    }

    if (pendingSelfNominations > 0) {
      checklist.push({
        id: 'pending-nominations',
        title: 'Pending self-nominations reviewed',
        status: 'blocked',
        detail: `Review the ${pendingSelfNominations} pending nomination(s) first: they cannot be approved after launch.`,
        step: 2,
        anchor: 'nominations',
      });
    } else if (election.nominationsEnabled && election.nominationMode === 'member' && pendingMemberNominees > 0) {
      checklist.push({
        id: 'member-nominees',
        title: 'Member-mode nominees in progress',
        status: 'attention',
        detail: `${pendingMemberNominees} member-nominated candidate(s) are still collecting nominators or awaiting consent/approval. Launching locks nominations.`,
        step: 2,
        anchor: 'nominations',
      });
    }
  } else {
    checklist.push({
      id: 'poll-options',
      title: 'Poll options configured',
      status: options.length < 2 ? 'blocked' : 'complete',
      detail: options.length < 2
        ? `A poll needs at least two options (${options.length} added so far).`
        : `${options.length} poll option(s) configured.`,
      step: 2,
      anchor: 'options',
    });

    if (election.nominationsEnabled && election.nominationMode === 'member' && pendingSuggestions > 0) {
      checklist.push({
        id: 'poll-suggestions',
        title: 'Pending member poll suggestions',
        status: 'attention',
        detail: `${pendingSuggestions} member suggestion(s) have not been approved or rejected yet. Launching freezes suggestions.`,
        step: 2,
        anchor: 'nominations',
      });
    }
  }

  checklist.push({
    id: 'voters',
    title: 'Eligible voters registered',
    status: voterCount === 0 ? 'blocked' : step3Attention ? 'attention' : 'complete',
    detail: voterCount === 0
      ? 'Add at least one eligible voter before launching.'
      : step3Attention
        ? `${voterCount} voter(s) registered. Review unlinked membership voters or pending spouse evidence.`
        : `${voterCount} voter(s) registered.`,
    step: 3,
    anchor: 'voters',
  });

  checklist.push({
    id: 'delivery',
    title: 'Delivery channels and branding',
    status: step4Status,
    detail: step4Detail,
    step: 4,
    anchor: 'delivery',
  });

  return {
    steps,
    checklist,
    launchProblems: problems,
    launchReady,
    missingPositions,
    unknownPositions,
    missingImagesCount,
  };
}

export function getManagementTabs(args: {
  election: Pick<Election, 'type' | 'status' | 'nominationsEnabled' | 'nominationMode' | 'votingLocation'>;
  pendingCount: number;
}): WorkspaceTab[] {
  const { election, pendingCount } = args;
  const optionsLabel = election.type === 'candidate' ? 'Candidates' : 'Ballot Options';
  return [
    { href: '', label: 'Overview' },
    { href: '/options', label: optionsLabel, badge: pendingCount > 0 ? pendingCount : undefined },
    { href: '/voters', label: 'Voters' },
    { href: '/invitations', label: 'Delivery' },
    { href: '/settings', label: 'Settings' },
    { href: '/results', label: 'Results' },
  ];
}

export function getAdminContextLinks(args: {
  election: Pick<Election, 'votingLocation' | 'nominationsEnabled' | 'type' | 'nominationMode'>;
  superAdmin: boolean;
  membershipRoles: ElectionMembershipRole[];
}): WorkspaceTab[] {
  const { election, superAdmin, membershipRoles } = args;
  const links: WorkspaceTab[] = [];
  if (superAdmin || membershipRoles.length > 0) {
    links.push({ href: '/members', label: 'Membership register' });
  }
  if (election.type === 'candidate' && election.nominationsEnabled) {
    links.push({ href: '/nominations', label: 'Nominations' });
  } else if (election.nominationMode === 'member' && election.nominationsEnabled) {
    links.push({ href: '/suggestions', label: 'Suggestions' });
  }
  links.push({ href: '/access', label: 'Access & sharing' });
  if (election.votingLocation === 'venue_only') {
    links.push({ href: '/venue-screen', label: 'Venue screen' });
  }
  if (superAdmin) {
    links.push({ href: '/admins', label: 'Election admins' });
  }
  return links;
}
