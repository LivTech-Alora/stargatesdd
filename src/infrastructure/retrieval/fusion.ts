import type { SearchHit } from '../../domain/types.js';

/**
 * Reciprocal Rank Fusion over named rankings.
 */
export function fuseRankings(
  rankings: Array<{ name: string; results: SearchHit[]; weight?: number }>,
  opts: { k?: number } = {},
): SearchHit[] {
  const k = opts.k ?? 60;
  const scores = new Map<string, SearchHit & { rrf: number }>();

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
