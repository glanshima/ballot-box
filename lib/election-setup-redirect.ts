import { redirect } from 'next/navigation';

/** Keeps legacy deep links inside the guided draft workspace without changing route contracts. */
export function redirectDraftElection(status: string, electionId: string, step: number, section?: string): void {
  if (status !== 'draft') return;
  const query = new URLSearchParams({ step: String(step) });
  if (section) query.set('section', section);
  redirect(`/admin/elections/${electionId}?${query.toString()}`);
}
