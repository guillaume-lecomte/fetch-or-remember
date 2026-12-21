import { DISHES, OWNERS, SECRETS, VARIANTS, type Category } from './catalog.js';
import { createRng, type Rng } from './rng.js';

/**
 * The ground truth of one recipe. The pipelines never see this object: they only see the text
 * produced by `renderRecipe`, the way a family member would have typed it.
 */
export interface Recipe {
  id: string;
  title: string;
  dish: string;
  owner: string;
  category: Category;
  vegetarian: boolean;
  servings: number;
  prepMinutes: number;
  cookMinutes: number;
  ingredients: string[];
  method: string[];
  // Facts that only appear in the free-text family note, never in the header.
  secret: string;
  restMinutes: number;
  makeAhead: boolean;
  freezes: boolean;
}

const round5 = (n: number) => Math.max(0, Math.round(n / 5) * 5);

function vary(rng: Rng, minutes: number): number {
  if (minutes === 0) return 0;
  return Math.max(5, round5(minutes * (0.75 + rng.next() * 0.5)));
}

/**
 * Generates `count` distinct recipes. The same seed always gives the same box, and a smaller box
 * is always a prefix of a larger one, so the 20-recipe box is part of the 2'000-recipe box.
 */
export function generateRecipes(count: number, seed = 42): Recipe[] {
  const combos: [number, number, number][] = [];
  for (let d = 0; d < DISHES.length; d++)
    for (let v = 0; v < VARIANTS.length; v++)
      for (let o = 0; o < OWNERS.length; o++) combos.push([d, v, o]);
  if (count > combos.length) throw new Error(`At most ${combos.length} distinct recipes`);

  const order = createRng(seed).shuffle(combos);
  return order.slice(0, count).map(([d, v, o], index) => {
    const dish = DISHES[d]!;
    const variant = VARIANTS[v]!;
    const owner = OWNERS[o]!;
    // One generator per recipe keeps each recipe stable whatever the box size.
    const rng = createRng(seed * 100_003 + index);
    const ingredients = variant.adds ? [...dish.ingredients, variant.adds] : [...dish.ingredients];
    return {
      id: `r${String(index + 1).padStart(4, '0')}`,
      title: `${owner}'s ${variant.label} ${dish.name}`,
      dish: dish.name,
      owner,
      category: dish.category,
      vegetarian: dish.vegetarian && !variant.meat,
      servings: rng.pick([2, 4, 4, 6, 6, 8]),
      prepMinutes: vary(rng, dish.prep),
      cookMinutes: vary(rng, dish.cook),
      ingredients,
      method: dish.method,
      secret: rng.pick(SECRETS),
      restMinutes: rng.next() < 0.4 ? rng.pick([10, 15, 20, 30, 60, 120]) : 0,
      makeAhead: rng.next() < 0.3,
      freezes: rng.next() < 0.25,
    };
  });
}

const LIQUIDS =
  /milk|cream|stock|wine|oil|cider|espresso|passata|buttermilk|vinegar|brandy|béchamel|sauce|coconut/;
const SPICES =
  /cinnamon|cumin|paprika|nutmeg|salt|pepper|chili|thyme|herbes|oregano|saffron|ginger|sage|dill|vanilla|zest|basil|tarragon|chives|parsley|coriander|curry|baking|gelatine|cornflour|mustard|cocoa/;
const COUNTABLE =
  /eggs|egg yolks|egg whites|apples|pears|bananas|onions|onion|peppers|leeks|lemons|lemon|tomatoes|courgettes|aubergine|carrots|potatoes|shallots|garlic|fillets|thighs|chicken|pod|stick|slices|bread|baguette|ladyfingers/;

function quantity(rng: Rng, ingredient: string): string {
  if (/^(a |chopped|diced|fresh|extra|greek|smoked)/.test(ingredient)) return ingredient;
  if (LIQUIDS.test(ingredient))
    return `${rng.pick([100, 150, 200, 250, 400, 500])} ml ${ingredient}`;
  if (SPICES.test(ingredient)) return `${rng.pick(['1/2', '1', '2'])} tsp ${ingredient}`;
  if (COUNTABLE.test(ingredient)) return `${rng.pick([2, 3, 4, 6])} ${ingredient}`;
  return `${rng.pick([50, 100, 150, 200, 250, 300, 500])} g ${ingredient}`;
}

const STORIES = [
  (o: string, d: string) =>
    `${o} first made this ${d} for a birthday lunch that went on until the evening, and it has been requested at every family gathering since.`,
  (o: string, d: string) =>
    `This is the ${d} ${o} cooked the winter the oven broke, using the neighbour's kitchen across the landing, which is why the timings are so precise.`,
  (o: string, d: string) =>
    `${o} learned this ${d} from an old notebook found in the attic of the holiday house, then changed almost everything about it over the years.`,
  (o: string, d: string) =>
    `Nobody remembers who wrote the first version of this ${d}, but ${o} is the one who wrote it down properly after an argument about the quantities.`,
  (o: string, d: string) =>
    `The children ask for ${o}'s ${d} every time they come home, so the card is stained and folded at the corners from being used so often.`,
  (o: string, d: string) =>
    `${o} swears this ${d} won a village fair once, although the prize ribbon has never been found and the story changes a little every year.`,
  (o: string, d: string) =>
    `This ${d} was ${o}'s answer to rainy Sundays, when everybody stayed in and the kitchen was the warmest room in the house.`,
  (o: string, d: string) =>
    `${o} tested this ${d} seven times before being happy with it, and the crossed-out notes on the back of the card show every attempt.`,
];

const SERVING = [
  'Serve it with a green salad dressed with a sharp vinaigrette.',
  'Bring it to the table in the dish it was cooked in, everybody helps themselves.',
  'A glass of cold cider goes very well with it.',
  'Serve warm, with a jug of something to pour over for those who want it.',
  'Put out some good bread, there is always sauce left to mop up.',
  'It is best eaten on the day, sitting outside if the weather allows.',
];

const sentenceFor = {
  rest: (m: number) => [
    `Let it rest for ${m} minutes before serving, no shortcuts.`,
    `${m} minutes of rest at the end makes all the difference.`,
    `Leave it alone for ${m} minutes once it is done.`,
  ],
  makeAhead: [
    'You can make it the day before, it is even better reheated.',
    'This one is happy to be prepared a day ahead.',
    'I always make it the evening before the party.',
  ],
  noMakeAhead: [
    'Eat it straight away, it does not wait.',
    'Do not try to make it in advance, it goes soggy.',
  ],
  freezes: ['Leftovers freeze well for a month.', 'It keeps beautifully in the freezer.'],
  noFreeze: ['Do not freeze it.', 'It does not survive the freezer.'],
};

/**
 * Renders a recipe as the card a family member would write: a short header that a system could
 * parse (category, servings, times, tags), and a free-text note with the tips nobody tags.
 */
export function renderRecipe(recipe: Recipe): string {
  const rng = createRng(Number.parseInt(recipe.id.slice(1), 10));
  const tags = [recipe.vegetarian ? 'vegetarian' : 'contains meat or fish'];
  const note = [
    `${recipe.owner} says the secret is ${recipe.secret}.`,
    recipe.restMinutes > 0 ? rng.pick(sentenceFor.rest(recipe.restMinutes)) : '',
    recipe.makeAhead ? rng.pick(sentenceFor.makeAhead) : rng.pick(sentenceFor.noMakeAhead),
    recipe.freezes ? rng.pick(sentenceFor.freezes) : rng.pick(sentenceFor.noFreeze),
  ].filter(Boolean);

  return [
    `## ${recipe.title} [${recipe.id}]`,
    `Category: ${recipe.category} · Serves ${recipe.servings} · Prep ${recipe.prepMinutes} min · Cook ${recipe.cookMinutes} min · Tags: ${tags.join(', ')} · By: ${recipe.owner}`,
    '',
    rng.pick(STORIES)(recipe.owner, recipe.dish),
    '',
    `Ingredients: ${recipe.ingredients.map((i) => quantity(rng, i)).join(', ')}.`,
    '',
    recipe.method.map((step, i) => `${i + 1}. ${step}`).join('\n'),
    '',
    `Cook for ${recipe.cookMinutes} minutes in total. ${rng.pick(SERVING)}`,
    '',
    `Family note: ${note.join(' ')}`,
  ].join('\n');
}

export function renderBox(recipes: Recipe[]): string {
  return recipes.map(renderRecipe).join('\n\n');
}
