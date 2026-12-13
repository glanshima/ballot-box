import { describe, expect, it } from 'vitest';
import { serializeRunoffChoices } from '@/lib/runoff-ballot';

describe('serializeRunoffChoices', () => {
  it('uses the SQL recordset field name for candidate selections', () => {
    expect(JSON.parse(serializeRunoffChoices(['candidate-a', 'candidate-b']))).toEqual([
      { option_id: 'candidate-a' },
      { option_id: 'candidate-b' },
    ]);
  });

  it('represents explicit abstention as one null-option ballot', () => {
    expect(JSON.parse(serializeRunoffChoices([]))).toEqual([{ option_id: null }]);
  });
});
