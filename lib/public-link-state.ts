import type { Election } from './db/schema';
import { memberSuggestionsOpen, nominationsOpen } from './election-rules';

export type NominationLinkAvailability = 'disabled' | 'sharing-disabled' | 'closed' | 'available';

/** Keep admin link controls aligned with the public route's visibility and lifecycle checks. */
export function nominationLinkAvailability(election: Election, now = new Date()): NominationLinkAvailability {
  if (!election.nominationsEnabled) return 'disabled';
  if (election.sharingCategories?.nomination !== true) return 'sharing-disabled';
  const open = election.type === 'poll' ? memberSuggestionsOpen(election, now) : nominationsOpen(election, now);
  return open ? 'available' : 'closed';
}

export function nominationLinkUnavailableMessage(state: Exclude<NominationLinkAvailability, 'available'>): string {
  if (state === 'disabled') return 'Nominations and suggestions are turned off in Details.';
  if (state === 'sharing-disabled') return 'This public link is disabled. Enable “Nomination link” in Access → Public sharing categories before sharing it.';
  return 'This nomination or suggestion window is closed. Public submissions are accepted only during the configured draft-stage window.';
}
