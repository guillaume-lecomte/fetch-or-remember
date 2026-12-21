/**
 * Rough token estimate (about 4 characters per token for English prose). Used only where no
 * real count exists: the mock provider and the CAG context-size guard before a call.
 */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}
