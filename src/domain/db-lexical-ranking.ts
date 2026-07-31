/**
 * Db specialist lexical re-ranking (ADR-0035 Phase 4).
 * Exact object-name floor so table/procedure queries beat BM25 body noise.
 */

export const DB_LEXICAL_RANKING = {
  /** Floor score for case-insensitive exact artifact-name matches. */
  exactNameBaseScore: 24,
  /**
   * Inject exact-name floor when a query token equals an object name.
   * Keep high enough to avoid boosting short noise tokens.
   */
  exactNameTokenMinLength: 6,
  /** Prefer typed SQL objects over generic sql-script when names match. */
  exactObjectTypeBoostMultiplier: 1.5,
} as const;

export const DB_OBJECT_ARTIFACT_TYPES = new Set([
  'table',
  'procedure',
  'function',
  'view',
]);

export type DbLexicalRankingOpts = {
  name?: string;
  type?: string;
};

function namesMatchQuery(name: string, query: string): boolean {
  return name.toLowerCase() === query.trim().toLowerCase();
}

/**
 * Re-rank a BM25 score for db artifacts using exact object-name heuristics.
 */
export function applyDbLexicalRanking(
  query: string,
  bm25Score: number,
  opts: DbLexicalRankingOpts = {},
): number {
  let adjusted = bm25Score;
  if (
    opts.name &&
    opts.type &&
    DB_OBJECT_ARTIFACT_TYPES.has(opts.type) &&
    namesMatchQuery(opts.name, query)
  ) {
    adjusted *= DB_LEXICAL_RANKING.exactObjectTypeBoostMultiplier;
  }
  return adjusted;
}
