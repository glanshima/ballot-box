import { z } from 'zod';

export const ELECTION_CLONE_SECTION_IDS = [
  'information',
  'structure',
  'voting',
  'voterVerification',
  'contestantVerification',
  'nomination',
  'membershipVerification',
  'branding',
  'pin',
  'sharing',
] as const;

export const electionCloneSectionSchema = z.enum(ELECTION_CLONE_SECTION_IDS);
export type ElectionCloneSection = z.infer<typeof electionCloneSectionSchema>;

export const ELECTION_CLONE_SECTIONS: { id: ElectionCloneSection; label: string; description: string }[] = [
  { id: 'information', label: 'Election information', description: 'Description and other reusable general details.' },
  { id: 'structure', label: 'Election structure', description: 'Election type, positions, seat counts, and image requirements. Actual options and candidates are never copied.' },
  { id: 'voting', label: 'Voting configuration', description: 'Whether admins may see live results while voting is open.' },
  { id: 'voterVerification', label: 'Voter verification', description: 'How voters are verified for this election.' },
  { id: 'contestantVerification', label: 'Contestant verification', description: 'Candidate eligibility and nominator/candidate verification rules.' },
  { id: 'nomination', label: 'Nomination configuration', description: 'Nomination rules and instructions. The new nomination deadline must be entered separately.' },
  { id: 'membershipVerification', label: 'Membership verification', description: 'Membership ID format, length, phone-check method, and shared-ID policy.' },
  { id: 'branding', label: 'Branding and appearance', description: 'Organization details and existing banner/logo images.' },
  { id: 'pin', label: 'PIN configuration', description: 'PIN rules and delivery preferences. Individual voter PINs are never copied.' },
  { id: 'sharing', label: 'Sharing preferences', description: 'Enabled categories for safe sharing. Shared voting stays disabled until configured for the new election.' },
];

export function parseElectionCloneSections(values: unknown[]): ElectionCloneSection[] {
  return z.array(electionCloneSectionSchema)
    .max(ELECTION_CLONE_SECTIONS.length)
    .refine((sections) => new Set(sections).size === sections.length, 'Configuration sections must be unique.')
    .parse(values);
}

export function validateElectionCloneSchedule(input: {
  opensAt: Date;
  closesAt: Date;
  nominationsEnabled: boolean;
  nominationsCloseAt: Date | null;
  now?: Date;
}): string | null {
  const now = input.now ?? new Date();
  if (input.opensAt <= now) return 'Choose a future opening time for the new election.';
  if (input.closesAt <= input.opensAt) return 'The closing time must be after the opening time.';
  if (input.nominationsEnabled) {
    if (!input.nominationsCloseAt) return 'Enter a new nomination deadline.';
    if (input.nominationsCloseAt <= now) return 'The nomination deadline must be in the future.';
    if (input.nominationsCloseAt >= input.opensAt) return 'Nominations must close before voting opens.';
  }
  return null;
}

export function validateElectionCloneDependencies(input: {
  sections: readonly ElectionCloneSection[];
  voterVerificationMethod: string;
  nominatorVerificationMethod: string;
  contestantVerificationMethod: string;
  contestantEligibility: string;
  sourceNominationsEnabled: boolean;
  sourceSharedMembershipIdsEnabled: boolean;
}): string | null {
  const selected = new Set(input.sections);
  if (selected.has('membershipVerification') && input.sourceSharedMembershipIdsEnabled && !selected.has('voterVerification')) {
    return 'Voter verification settings must also be copied to preserve the source election’s shared membership ID rule.';
  }
  if (input.sourceNominationsEnabled && selected.has('nomination') && !selected.has('structure')) {
    return 'Election structure must also be copied when keeping nominations enabled, so the new nomination form has valid positions.';
  }
  const membershipRequired =
    (selected.has('voterVerification') && input.voterVerificationMethod === 'membership_number') ||
    (selected.has('contestantVerification') && (
      input.nominatorVerificationMethod === 'membership_number' ||
      input.contestantVerificationMethod === 'membership_number' ||
      input.contestantEligibility === 'members_only'
    ));
  if (membershipRequired && !selected.has('membershipVerification')) {
    return 'Membership verification settings are required by the selected voter or contestant verification settings.';
  }
  return null;
}
