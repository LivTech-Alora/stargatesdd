/**
 * Small cross-root index pool (ADR-0050). One sqlite per root — safe to parallelize.
 */

export const INDEX_CONCURRENCY_DEFAULT = 1;
export const INDEX_CONCURRENCY_MAX = 3;

/** Clamp operator concurrency to [1, INDEX_CONCURRENCY_MAX]. */
export function clampIndexConcurrency(n: number | undefined | null): number {
  if (n == null || !Number.isFinite(n)) return INDEX_CONCURRENCY_DEFAULT;
  const floored = Math.floor(Number(n));
  if (floored < 1) return INDEX_CONCURRENCY_DEFAULT;
  return Math.min(INDEX_CONCURRENCY_MAX, floored);
}

/**
 * Default concurrency for setup Index-now: 2 when ≥2 units, else 1 (still capped).
 */
export function defaultIndexNowConcurrency(unitCount: number): number {
  return clampIndexConcurrency(unitCount >= 2 ? 2 : 1);
}

/**
 * Run async work over items with a fixed-size worker pool.
 * Results preserve input order. Empty input → [].
 */
export async function mapPool<T, R>(
  items: readonly T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0) return [];
  const limit = Math.min(clampIndexConcurrency(concurrency), items.length);
  const results: R[] = new Array(items.length);
  let next = 0;

  async function worker(): Promise<void> {
    for (;;) {
      const i = next++;
      if (i >= items.length) return;
      results[i] = await fn(items[i]!, i);
    }
  }

  await Promise.all(Array.from({ length: limit }, () => worker()));
  return results;
}
