import pg from 'pg';
import pgvector from 'pgvector/pg';
import { z } from 'zod';
import type { Card } from './card.js';

/** Conditions on the header metadata. Every field is optional; all present ones must hold. */
export const Filter = z
  .object({
    category: z.enum(['breakfast', 'starter', 'main', 'dessert']).optional(),
    vegetarian: z.boolean().optional(),
    owner: z.string().optional(),
    maxTotalMinutes: z.number().int().positive().optional(),
    titleContains: z.string().optional(),
  })
  .strict();
export type Filter = z.infer<typeof Filter>;

export interface Hit {
  card: Card;
  /** Cosine similarity, 1 is identical. */
  score: number;
}

export interface VectorStore {
  reset(dimensions: number): Promise<void>;
  upsert(cards: Card[], vectors: number[][]): Promise<void>;
  search(vector: number[], k: number, filter?: Filter): Promise<Hit[]>;
  count(filter?: Filter): Promise<number>;
  close(): Promise<void>;
}

function matches(card: Card, filter: Filter = {}): boolean {
  const m = card.metadata;
  return (
    (filter.category === undefined || m.category === filter.category) &&
    (filter.vegetarian === undefined || m.vegetarian === filter.vegetarian) &&
    (filter.owner === undefined || m.owner.toLowerCase() === filter.owner.toLowerCase()) &&
    (filter.maxTotalMinutes === undefined ||
      m.prepMinutes + m.cookMinutes <= filter.maxTotalMinutes) &&
    (filter.titleContains === undefined ||
      card.title.toLowerCase().includes(filter.titleContains.toLowerCase()))
  );
}

const dot = (a: number[], b: number[]) => a.reduce((sum, v, i) => sum + v * b[i]!, 0);

/** Exact search in memory. Used by tests, and by the benchmark when no database is running. */
export class InMemoryVectorStore implements VectorStore {
  private rows = new Map<string, { card: Card; vector: number[] }>();

  async reset(): Promise<void> {
    this.rows.clear();
  }

  async upsert(cards: Card[], vectors: number[][]): Promise<void> {
    cards.forEach((card, i) => this.rows.set(card.id, { card, vector: vectors[i]! }));
  }

  async search(vector: number[], k: number, filter?: Filter): Promise<Hit[]> {
    return [...this.rows.values()]
      .filter((row) => matches(row.card, filter))
      .map((row) => ({ card: row.card, score: dot(vector, row.vector) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, k);
  }

  async count(filter?: Filter): Promise<number> {
    return [...this.rows.values()].filter((row) => matches(row.card, filter)).length;
  }

  async close(): Promise<void> {}
}

/** PostgreSQL + pgvector. Metadata are plain columns, so filters are ordinary SQL conditions. */
export class PgVectorStore implements VectorStore {
  private readonly pool: pg.Pool;

  constructor(connectionString: string) {
    // The extension must exist before its types can be registered on a fresh database, so every
    // new connection makes sure of it first. The pool waits for this before handing the client out.
    const onConnect = async (client: pg.ClientBase) => {
      await client.query('CREATE EXTENSION IF NOT EXISTS vector');
      await pgvector.registerTypes(client);
    };
    // pg-pool awaits a promise returned by onConnect, although its type says void.
    this.pool = new pg.Pool({
      connectionString,
      onConnect: onConnect as unknown as (client: pg.ClientBase) => void,
    });
  }

  async reset(dimensions: number): Promise<void> {
    await this.pool.query('CREATE EXTENSION IF NOT EXISTS vector');
    await this.pool.query('DROP TABLE IF EXISTS recipe_cards');
    await this.pool.query(`CREATE TABLE recipe_cards (
      id text PRIMARY KEY,
      title text NOT NULL,
      body text NOT NULL,
      category text NOT NULL,
      servings int NOT NULL,
      prep_minutes int NOT NULL,
      cook_minutes int NOT NULL,
      vegetarian boolean NOT NULL,
      owner text NOT NULL,
      embedding vector(${dimensions}) NOT NULL
    )`);
  }

  async upsert(cards: Card[], vectors: number[][]): Promise<void> {
    for (const [i, card] of cards.entries()) {
      const m = card.metadata;
      await this.pool.query(
        `INSERT INTO recipe_cards (id, title, body, category, servings, prep_minutes, cook_minutes, vegetarian, owner, embedding)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         ON CONFLICT (id) DO UPDATE SET title = $2, body = $3, category = $4, servings = $5,
           prep_minutes = $6, cook_minutes = $7, vegetarian = $8, owner = $9, embedding = $10`,
        [
          card.id,
          card.title,
          card.text,
          m.category,
          m.servings,
          m.prepMinutes,
          m.cookMinutes,
          m.vegetarian,
          m.owner,
          pgvector.toSql(vectors[i]!),
        ],
      );
    }
  }

  private where(filter: Filter = {}, firstParam: number): { sql: string; params: unknown[] } {
    const conditions: string[] = [];
    const params: unknown[] = [];
    const add = (condition: string, value: unknown) => {
      params.push(value);
      conditions.push(condition.replace('?', `$${firstParam + params.length - 1}`));
    };
    if (filter.category !== undefined) add('category = ?', filter.category);
    if (filter.vegetarian !== undefined) add('vegetarian = ?', filter.vegetarian);
    if (filter.owner !== undefined) add('lower(owner) = lower(?)', filter.owner);
    if (filter.maxTotalMinutes !== undefined)
      add('prep_minutes + cook_minutes <= ?', filter.maxTotalMinutes);
    if (filter.titleContains !== undefined)
      add("title ILIKE '%' || ? || '%'", filter.titleContains);
    return { sql: conditions.length ? `WHERE ${conditions.join(' AND ')}` : '', params };
  }

  async search(vector: number[], k: number, filter?: Filter): Promise<Hit[]> {
    const where = this.where(filter, 3);
    const result = await this.pool.query<{
      id: string;
      title: string;
      body: string;
      category: string;
      servings: number;
      prep_minutes: number;
      cook_minutes: number;
      vegetarian: boolean;
      owner: string;
      distance: number;
    }>(
      `SELECT *, embedding <=> $1 AS distance FROM recipe_cards ${where.sql} ORDER BY embedding <=> $1 LIMIT $2`,
      [pgvector.toSql(vector), k, ...where.params],
    );
    return result.rows.map((row) => ({
      score: 1 - Number(row.distance),
      card: {
        id: row.id,
        title: row.title,
        text: row.body,
        metadata: {
          category: row.category,
          servings: row.servings,
          prepMinutes: row.prep_minutes,
          cookMinutes: row.cook_minutes,
          vegetarian: row.vegetarian,
          owner: row.owner,
        },
      },
    }));
  }

  async count(filter?: Filter): Promise<number> {
    const where = this.where(filter, 1);
    const result = await this.pool.query<{ n: string }>(
      `SELECT count(*) AS n FROM recipe_cards ${where.sql}`,
      where.params,
    );
    return Number(result.rows[0]!.n);
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
