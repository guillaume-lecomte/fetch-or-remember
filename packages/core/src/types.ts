/** The three strategies compared by the benchmark. */
export const STRATEGIES = ['rag-naive', 'rag-filtered', 'cag'] as const;
export type Strategy = (typeof STRATEGIES)[number];

export function isStrategy(value: string): value is Strategy {
  return (STRATEGIES as readonly string[]).includes(value);
}
