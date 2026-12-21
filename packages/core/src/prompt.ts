import { z } from 'zod';

/**
 * The answering instructions, identical for every strategy. Only the cards change: retrieved
 * ones for RAG, the whole box for CAG. Anything else would make the comparison unfair.
 */
export const ANSWER_RULES = `You answer questions about a family recipe box.
Use only the recipe cards you are given. Each card starts with its title and its id in brackets, like [r0042].
Reply with one JSON object and nothing else:
{"answer": "<short answer>", "recipeIds": ["<id>", "..."], "inBox": true}
- For a number (minutes, servings, a count), put only the number in "answer".
- For a list of recipes, put their ids in "recipeIds" and a short summary in "answer".
- Always put the ids of the cards you relied on in "recipeIds".
- If the cards do not contain what is asked, answer {"answer": "Not in the recipe box", "recipeIds": [], "inBox": false}.`;

const ParsedAnswer = z.object({
  answer: z.union([z.string(), z.number()]).transform(String),
  recipeIds: z.array(z.string()).default([]),
  inBox: z.boolean().default(true),
});

export type ParsedAnswer = z.infer<typeof ParsedAnswer>;

/** Reads the model's JSON reply, tolerating text around it. Returns null when it is unusable. */
export function parseAnswer(text: string): ParsedAnswer | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    const result = ParsedAnswer.safeParse(JSON.parse(text.slice(start, end + 1)));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}
