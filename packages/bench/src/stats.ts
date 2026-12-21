/**
 * Wilson score interval for a proportion: the range the true accuracy probably lies in (95 %),
 * given `correct` successes out of `total`. Better behaved than mean ± 2 standard errors when
 * the sample is small or the accuracy is near 0 or 1, which is exactly our case.
 */
export function wilson(correct: number, total: number, z = 1.96): { low: number; high: number } {
  if (total === 0) return { low: 0, high: 1 };
  const p = correct / total;
  const denominator = 1 + (z * z) / total;
  const centre = (p + (z * z) / (2 * total)) / denominator;
  const margin =
    (z * Math.sqrt((p * (1 - p)) / total + (z * z) / (4 * total * total))) / denominator;
  return { low: Math.max(0, centre - margin), high: Math.min(1, centre + margin) };
}

export function mean(values: number[]): number {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
}

export function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))]!;
}

/**
 * Expected cost of one CAG question when questions arrive at random (a Poisson process) at
 * `perHour` questions per hour. The cache survives a gap shorter than its TTL, so a share
 * 1 - e^(-rate × TTL) of questions find it warm and the rest pay the cache write again.
 * This is a model fed with measured costs, not a measurement: the README says so.
 */
export function cagCostAtTraffic(
  perHour: number,
  warmCost: number,
  coldCost: number,
  ttlMinutes = 5,
): { warmShare: number; cost: number } {
  const warmShare = 1 - Math.exp(-(perHour / 60) * ttlMinutes);
  return { warmShare, cost: warmShare * warmCost + (1 - warmShare) * coldCost };
}

/** Traffic (questions per hour) above which CAG becomes cheaper than `ragCost`, or null if never. */
export function breakEvenTraffic(
  ragCost: number,
  warmCost: number,
  coldCost: number,
  ttlMinutes = 5,
): number | null {
  if (warmCost >= ragCost) return null;
  if (coldCost <= ragCost) return 0;
  const warmShare = (coldCost - ragCost) / (coldCost - warmCost);
  return (-Math.log(1 - warmShare) / ttlMinutes) * 60;
}
