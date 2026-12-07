export type NomineeContactRequirement = 'email' | 'phone' | 'either';

/** Enforce the election's required candidate contact for every nomination path. */
export function nomineeContactError(
  requirement: NomineeContactRequirement,
  email: string | null | undefined,
  phone: string | null | undefined,
): string | null {
  if (requirement === 'email' && !email?.trim()) return 'Enter an email address for this election.';
  if (requirement === 'phone' && !phone?.trim()) return 'Enter a phone number for this election.';
  if (requirement === 'either' && !email?.trim() && !phone?.trim()) {
    return 'Enter an email address or phone number. You may provide both.';
  }
  return null;
}
