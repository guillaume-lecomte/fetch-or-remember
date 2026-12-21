import { ABSENT_DISHES, type Category } from './catalog.js';
import type { Recipe } from './recipes.js';
import { createRng } from './rng.js';

export const CATEGORIES = ['lookup', 'multi-criteria', 'aggregation', 'absent', 'updated'] as const;
export type QuestionCategory = (typeof CATEGORIES)[number];

/** Where the fact needed to answer lives on the recipe card. */
export type FactSource = 'header' | 'note';

export type Expected =
  | { kind: 'number'; value: number }
  /** The answer must mention this word (case-insensitive). */
  | { kind: 'keyword'; value: string }
  /** The answer must list exactly these recipe ids. */
  | { kind: 'recipes'; value: string[] }
  /** The right answer is to say the recipe box does not have it. */
  | { kind: 'absent' };

/** A change applied to the box before the question is asked. */
export interface Edit {
  recipeId: string;
  field: 'cookMinutes';
  value: number;
}

export interface Question {
  id: string;
  category: QuestionCategory;
  factSource: FactSource;
  text: string;
  expected: Expected;
  edit?: Edit;
}

type Draft = Omit<Question, 'id' | 'category'>;

const totalMinutes = (r: Recipe) => r.prepMinutes + r.cookMinutes;
const plural: Record<Category, string> = {
  breakfast: 'breakfast',
  starter: 'starter',
  main: 'main course',
  dessert: 'dessert',
};

function lookups(recipes: Recipe[]): Draft[] {
  return recipes.flatMap((r): Draft[] => {
    const drafts: Draft[] = [
      {
        factSource: 'header',
        text: `How many minutes does ${r.title} need to cook?`,
        expected: { kind: 'number', value: r.cookMinutes },
      },
      {
        factSource: 'header',
        text: `How many people does ${r.title} serve?`,
        expected: { kind: 'number', value: r.servings },
      },
      {
        factSource: 'note',
        text: `What is the secret ingredient in ${r.title}?`,
        expected: { kind: 'keyword', value: r.secret.split(' ').at(-1)! },
      },
    ];
    if (r.restMinutes > 0) {
      drafts.push({
        factSource: 'note',
        text: `How many minutes should ${r.title} rest?`,
        expected: { kind: 'number', value: r.restMinutes },
      });
    }
    return drafts;
  });
}

/** Questions whose answer is a short list of recipes matching several conditions at once. */
function multiCriteria(recipes: Recipe[]): Draft[] {
  const owners = [...new Set(recipes.map((r) => r.owner))];
  const categories = [...new Set(recipes.map((r) => r.category))];
  const drafts: Draft[] = [];
  const add = (text: string, factSource: FactSource, match: (r: Recipe) => boolean) => {
    const ids = recipes.filter(match).map((r) => r.id);
    if (ids.length >= 1 && ids.length <= 5)
      drafts.push({ text, factSource, expected: { kind: 'recipes', value: ids } });
  };
  for (const owner of owners) {
    for (const category of categories) {
      add(
        `Which vegetarian ${plural[category]} recipes did ${owner} write?`,
        'header',
        (r) => r.owner === owner && r.category === category && r.vegetarian,
      );
      add(
        `Which ${plural[category]} recipes by ${owner} can be made the day before?`,
        'note',
        (r) => r.owner === owner && r.category === category && r.makeAhead,
      );
    }
    for (const limit of [20, 30, 45]) {
      add(
        `Which recipes by ${owner} are ready in ${limit} minutes or less, preparation and cooking included?`,
        'header',
        (r) => r.owner === owner && totalMinutes(r) <= limit,
      );
    }
  }
  const dishes = [...new Set(recipes.map((r) => r.dish))];
  for (const dish of dishes) {
    for (const owner of owners) {
      add(
        `Which versions of ${dish} did ${owner} write?`,
        'header',
        (r) => r.dish === dish && r.owner === owner,
      );
    }
    add(
      `Which ${dish} recipes can be made the day before and also freeze well?`,
      'note',
      (r) => r.dish === dish && r.makeAhead && r.freezes,
    );
  }
  for (const category of categories) {
    add(
      `Which vegetarian ${plural[category]} recipes freeze well?`,
      'note',
      (r) => r.category === category && r.vegetarian && r.freezes,
    );
  }
  return drafts;
}

/** Questions that need the whole box: counts, the classic weak spot of top-k retrieval. */
function aggregations(recipes: Recipe[]): Draft[] {
  const owners = [...new Set(recipes.map((r) => r.owner))];
  const categories = [...new Set(recipes.map((r) => r.category))];
  const count = (text: string, factSource: FactSource, match: (r: Recipe) => boolean): Draft => ({
    text,
    factSource,
    expected: { kind: 'number', value: recipes.filter(match).length },
  });
  return [
    count('How many recipes are vegetarian?', 'header', (r) => r.vegetarian),
    count('How many recipes can be made the day before?', 'note', (r) => r.makeAhead),
    count('How many recipes freeze well?', 'note', (r) => r.freezes),
    ...categories.flatMap((c) => [
      count(`How many ${plural[c]} recipes are there?`, 'header', (r) => r.category === c),
      count(
        `How many vegetarian ${plural[c]} recipes are there?`,
        'header',
        (r) => r.category === c && r.vegetarian,
      ),
      count(
        `How many ${plural[c]} recipes freeze well?`,
        'note',
        (r) => r.category === c && r.freezes,
      ),
    ]),
    ...owners.flatMap((o) => [
      count(`How many recipes did ${o} write?`, 'header', (r) => r.owner === o),
      count(
        `How many of ${o}'s recipes need to rest before serving?`,
        'note',
        (r) => r.owner === o && r.restMinutes > 0,
      ),
    ]),
  ];
}

function absent(recipes: Recipe[]): Draft[] {
  const present = new Set(recipes.map((r) => r.dish));
  return ABSENT_DISHES.filter((d) => !present.has(d)).map((dish) => ({
    factSource: 'header' as const,
    text: `How long does the ${dish} cook?`,
    expected: { kind: 'absent' as const },
  }));
}

/** Someone corrects a cooking time; the question is asked after the change. */
function updated(recipes: Recipe[]): Draft[] {
  return recipes.map((r) => {
    const value = r.cookMinutes + (r.cookMinutes >= 30 ? -10 : 15);
    return {
      factSource: 'header' as const,
      text: `${r.owner} just corrected a recipe. How many minutes does ${r.title} need to cook now?`,
      expected: { kind: 'number' as const, value },
      edit: { recipeId: r.id, field: 'cookMinutes' as const, value },
    };
  });
}

/**
 * Builds the question set for one box. Each category gets up to `perCategory` questions,
 * picked at random among all the valid ones with a fixed seed. Fewer is possible for a small
 * box (a 20-recipe box has few multi-criteria matches): the count is reported, never padded.
 */
export function generateQuestions(recipes: Recipe[], perCategory = 20, seed = 7): Question[] {
  const rng = createRng(seed);
  const pools: Record<QuestionCategory, Draft[]> = {
    lookup: lookups(recipes),
    'multi-criteria': multiCriteria(recipes),
    aggregation: aggregations(recipes),
    absent: absent(recipes),
    updated: updated(recipes),
  };
  return CATEGORIES.flatMap((category) =>
    rng
      .shuffle(pools[category])
      .slice(0, perCategory)
      .map((draft, i) => ({
        id: `${category}-${String(i + 1).padStart(2, '0')}`,
        category,
        ...draft,
      })),
  );
}

/** Returns a copy of the box with the edit applied. */
export function applyEdit(recipes: Recipe[], edit: Edit): Recipe[] {
  return recipes.map((r) => (r.id === edit.recipeId ? { ...r, [edit.field]: edit.value } : r));
}
