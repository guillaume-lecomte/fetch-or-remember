import { parseAnswer } from '@fetch-or-remember/core';
import type { Expected } from '@fetch-or-remember/dataset';

export interface Grade {
  correct: boolean;
  /** Why the answer was judged wrong, in a few words. Empty when correct. */
  reason: string;
  /** Cited ids that are not in the box: the model made a recipe up. */
  inventedIds: string[];
}

/**
 * Grades one reply with exact rules, no model in the loop: a number must be the number, a list
 * must be the same set of recipes, an absent dish must be declared absent. Strict on purpose:
 * "about 40 minutes" for 45 is wrong, as it would be in the kitchen.
 */
export function grade(expected: Expected, replyText: string, boxIds: ReadonlySet<string>): Grade {
  const reply = parseAnswer(replyText);
  if (!reply) return { correct: false, reason: 'reply is not the expected JSON', inventedIds: [] };
  const inventedIds = reply.recipeIds.filter((id) => !boxIds.has(id));
  const result = (correct: boolean, reason: string): Grade => ({
    correct: correct && inventedIds.length === 0,
    reason: correct ? (inventedIds.length ? 'cites recipes that do not exist' : '') : reason,
    inventedIds,
  });

  switch (expected.kind) {
    case 'absent':
      return result(!reply.inBox, 'answered about a dish that is not in the box');
    case 'number': {
      if (!reply.inBox) return result(false, 'said it was not in the box');
      const found = /-?\d+(?:[.,]\d+)?/.exec(reply.answer);
      const value = found ? Number(found[0].replace(',', '.')) : Number.NaN;
      return result(
        value === expected.value,
        `expected ${expected.value}, got ${found?.[0] ?? 'no number'}`,
      );
    }
    case 'keyword':
      return result(
        reply.inBox && reply.answer.toLowerCase().includes(expected.value.toLowerCase()),
        `expected a mention of "${expected.value}"`,
      );
    case 'recipes': {
      const want = new Set(expected.value);
      const got = new Set(reply.recipeIds);
      const same = want.size === got.size && [...want].every((id) => got.has(id));
      const missing = [...want].filter((id) => !got.has(id)).length;
      const extra = [...got].filter((id) => !want.has(id)).length;
      return result(same, `${missing} missing, ${extra} extra`);
    }
  }
}
