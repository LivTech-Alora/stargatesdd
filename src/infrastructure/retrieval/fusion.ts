import type { RankedHit } from '../../domain/types.js';

/**
 * Reciprocal Rank Fusion over named rankings.
 */
export function fuseRankings(
  rankings: Array<{ name: string; results: RankedHit[]; weight?: number }>,
  opts: { k?: number } = {},
): RankedHit[] {
  const k = opts.k ?? 60;
  const scores = new Map<string, RankedHit & { rrf: number }>();

  for (const ranking of rankings) {
    const weight = ranking.weight ?? 1;
    ranking.results.forEach((hit, rank) => {
      const key = `${hit.repoPath}::${hit.id}`;
      const rrf = weight * (1 / (k + rank + 1));
      const existing = scores.get(key);
      if (existing) {
        existing.rrf += rrf;
        existing.score = existing.rrf;
        existing.matchedBy = `${existing.matchedBy}+${ranking.name}`;
      } else {
        scores.set(key, { ...hit, rrf, score: rrf, matchedBy: ranking.name });
      }
    });
  }

  return [...scores.values()].sort((a, b) => b.score - a.score);
}
