/** Display-only helpers that are safe to import from browser components. */
export function rankOptionResults<T extends { optionId: string; votes: number }>(options: T[]): T[] {
  return [...options].sort((a, b) => b.votes - a.votes || a.optionId.localeCompare(b.optionId));
}
