import { z } from 'zod';

export const PriceStats = z.object({
  count: z.number().int(),
  min: z.number(),
  p25: z.number(),
  median: z.number(),
  p75: z.number(),
  max: z.number(),
  mean: z.number(),
});
export type PriceStats = z.infer<typeof PriceStats>;

const round = (n: number) => Math.round(n * 100) / 100;

/** Linear interpolation between closest ranks (the same as numpy's default). */
export function quantile(sorted: readonly number[], q: number): number {
  if (sorted.length === 0) return Number.NaN;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  const a = sorted[lo] ?? 0;
  const b = sorted[hi] ?? a;
  return a + (b - a) * (pos - lo);
}

/** Summary statistics of a list of prices, or null for an empty list. */
export function priceStats(amounts: readonly number[]): PriceStats | null {
  if (amounts.length === 0) return null;
  const s = [...amounts].sort((a, b) => a - b);
  return {
    count: s.length,
    min: round(s[0] ?? 0),
    p25: round(quantile(s, 0.25)),
    median: round(quantile(s, 0.5)),
    p75: round(quantile(s, 0.75)),
    max: round(s[s.length - 1] ?? 0),
    mean: round(s.reduce((sum, n) => sum + n, 0) / s.length),
  };
}

/**
 * Tukey's fences: values more than 1.5 × IQR outside the middle half count as outliers
 * (placeholder prices like 1 €, accessories, or a new item at list price). Needs at least 4 values.
 */
export function outlierBounds(amounts: readonly number[]): { low: number; high: number } | null {
  if (amounts.length < 4) return null;
  const s = [...amounts].sort((a, b) => a - b);
  const q1 = quantile(s, 0.25);
  const q3 = quantile(s, 0.75);
  const iqr = q3 - q1;
  return { low: q1 - 1.5 * iqr, high: q3 + 1.5 * iqr };
}
