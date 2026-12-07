// Proportions with Wilson 95% intervals and the low-sample rule. A port of pipeline/stats.py.
// The test in stats.test.ts checks these against the intervals stored in the export.

export type Interval = [low: number, high: number];

/** Wilson score interval for successes out of n. Returns [0, 1] when n is 0. */
export function wilsonInterval(successes: number, n: number, z = 1.96): Interval {
  if (n < 0 || successes < 0 || successes > n) {
    throw new RangeError(`invalid proportion: ${successes} of ${n}`);
  }
  if (n === 0) {
    return [0, 1];
  }
  const p = successes / n;
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const centre = (p + z2 / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom;
  return [Math.max(0, centre - half), Math.min(1, centre + half)];
}

/** successes / n, or null when there is no denominator. */
export function share(successes: number, n: number): number | null {
  return n > 0 ? successes / n : null;
}

/** True when the denominator is below the configured minimum. */
export function isLowSample(n: number, threshold: number): boolean {
  return n < threshold;
}
