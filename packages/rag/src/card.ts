/**
 * What an ingestion step can read from a card's header without any model: the metadata the
 * filtered RAG variant searches on. The free-text note is deliberately left unparsed.
 */
export interface CardMetadata {
  category: string;
  servings: number;
  prepMinutes: number;
  cookMinutes: number;
  vegetarian: boolean;
  owner: string;
}

export interface Card {
  id: string;
  title: string;
  text: string;
  metadata: CardMetadata;
}

const HEADER =
  /^Category: (\w+) · Serves (\d+) · Prep (\d+) min · Cook (\d+) min · Tags: ([^·]+) · By: (.+)$/m;

export function parseCard(text: string): Card {
  const title = /^## (.+) \[(r\d+)\]$/m.exec(text);
  const header = HEADER.exec(text);
  if (!title || !header) throw new Error(`Not a recipe card: ${text.slice(0, 60)}`);
  return {
    id: title[2]!,
    title: title[1]!,
    text,
    metadata: {
      category: header[1]!,
      servings: Number(header[2]),
      prepMinutes: Number(header[3]),
      cookMinutes: Number(header[4]),
      vegetarian: header[5]!.trim() === 'vegetarian',
      owner: header[6]!.trim(),
    },
  };
}

/** Splits a rendered box into cards (one card is one chunk: cards are short and self-contained). */
export function splitBox(box: string): Card[] {
  return box
    .split(/\n(?=## )/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map(parseCard);
}
