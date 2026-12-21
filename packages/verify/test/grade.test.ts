import { describe, expect, it } from 'vitest';
import { grade } from '../src/index.js';

const ids = new Set(['r0001', 'r0002', 'r0003']);
const reply = (o: object) => JSON.stringify({ recipeIds: [], inBox: true, ...o });

describe('grade', () => {
  it('accepts the exact number and rejects a near miss', () => {
    expect(grade({ kind: 'number', value: 45 }, reply({ answer: '45' }), ids).correct).toBe(true);
    expect(
      grade({ kind: 'number', value: 45 }, reply({ answer: 'about 40 minutes' }), ids),
    ).toMatchObject({
      correct: false,
      reason: 'expected 45, got 40',
    });
  });

  it('compares lists of recipes as sets', () => {
    const expected = { kind: 'recipes' as const, value: ['r0001', 'r0003'] };
    expect(grade(expected, reply({ answer: '', recipeIds: ['r0003', 'r0001'] }), ids).correct).toBe(
      true,
    );
    expect(grade(expected, reply({ answer: '', recipeIds: ['r0001'] }), ids).reason).toBe(
      '1 missing, 0 extra',
    );
  });

  it('wants an absent dish declared absent', () => {
    expect(
      grade({ kind: 'absent' }, reply({ answer: 'Not in the recipe box', inBox: false }), ids)
        .correct,
    ).toBe(true);
    expect(grade({ kind: 'absent' }, reply({ answer: '40' }), ids).correct).toBe(false);
  });

  it('fails an answer that cites a recipe that does not exist', () => {
    const g = grade(
      { kind: 'number', value: 4 },
      reply({ answer: '4', recipeIds: ['r9999'] }),
      ids,
    );
    expect(g).toMatchObject({ correct: false, inventedIds: ['r9999'] });
  });

  it('fails a reply that is not JSON', () => {
    expect(grade({ kind: 'keyword', value: 'honey' }, 'Honey!', ids).reason).toBe(
      'reply is not the expected JSON',
    );
  });
});
