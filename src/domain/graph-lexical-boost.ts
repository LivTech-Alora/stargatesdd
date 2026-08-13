/**
 * Secondary hop-1 graph signal for identifier-like code search (ADR-0052).
 * Exact-name floor (24) and BM25 stay dominant; this is an additive bonus only.
 */

export const GRAPH_RANKING_WEIGHTS: Readonly<Record<string, number>> = {
  'depends-on': 8,
  implements: 7,
  'interface-binding': 7,
  extends: 5,
  calls: 3,
};

/** Additive bonus never exceeds this (one relation per neighbor). */
export const GRAPH_RANKING_MAX_BONUS = 10;

/** Max extra artifacts injected when a hop-1 neighbor is missing from FTS. */
export const GRAPH_EXPANSION_CAP = 8;

/** Base score for expanded neighbors — below CODE_LEXICAL_RANKING.exactNameBaseScore. */
export const GRAPH_EXPANSION_BASE_SCORE = 10;

/** Relations allowed to inject missing hits. `calls` is re-rank only. */
export const GRAPH_EXPANSION_RELATIONS: ReadonlySet<string> = new Set([
  'depends-on',
  'implements',
  'interface-binding',
  'extends',
]);

export function graphRelationWeight(relation: string): number {
  return GRAPH_RANKING_WEIGHTS[relation] ?? 0;
}

export function applyGraphNeighborBoost(score: number, relation: string): number {
  const bonus = Math.min(graphRelationWeight(relation), GRAPH_RANKING_MAX_BONUS);
  return score + bonus;
}
