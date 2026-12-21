import { describe, expect, it } from 'vitest';
import { parseAnswer } from '../src/index.js';

describe('parseAnswer', () => {
  it('reads the JSON even with text around it', () => {
    expect(
      parseAnswer('Sure! {"answer": 45, "recipeIds": ["r0001"], "inBox": true} Enjoy.'),
    ).toEqual({
      answer: '45',
      recipeIds: ['r0001'],
      inBox: true,
    });
  });

  it('returns null for a reply that is not JSON', () => {
    expect(parseAnswer('About 45 minutes.')).toBeNull();
  });
});
