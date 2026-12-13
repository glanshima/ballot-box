/** Shape expected by jsonb_to_recordset(... AS x(option_id uuid)). */
export function serializeRunoffChoices(optionIds: readonly string[]): string {
  const choices = optionIds.length ? optionIds.map((option_id) => ({ option_id })) : [{ option_id: null }];
  return JSON.stringify(choices);
}
