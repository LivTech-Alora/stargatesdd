import { isTextExcludedPath } from './text-exclude-config.js';

/**
 * Text specialist lexical re-ranking tunables (ADR-0021 manual A/B).
 * Applied after BM25 in SqliteRetrievalEngine.textFtsSearch.
 * Not env-configurable — adjust here + unit tests when re-running goldens.
 */
export const TEXT_LEXICAL_RANKING = {
  archivePenaltyMultiplier: 0.4,
  pathTokenBoostMultiplier: 1.35,
  rootReadmeBoostMultiplier: 1.2,
  pathTokenMinLength: 4,
  ftsFetchWindowMultiplier: 4,
} as const;

/**
 * Re-rank a BM25 score using path/query alignment heuristics.
 * Hypothesis (ADR-0021 A/B): live docs/guides beat docs/Archive for operator queries.
 */
export function applyTextLexicalRanking(
  path: string,
  query: string,
  bm25Score: number,
  textExcludePrefixes: readonly string[] = [],
): number {
  let adjusted = bm25Score;
  const normPath = path.replace(/\\/g, '/').toLowerCase();
  const isExcluded = isTextExcludedPath(path, textExcludePrefixes);

  if (!isExcluded) {
    const tokens = query
      .toLowerCase()
      .split(/[^a-z0-9_-]+/)
      .filter((t) => t.length >= TEXT_LEXICAL_RANKING.pathTokenMinLength);
    for (const token of tokens) {
      if (normPath.includes(token)) {
        adjusted *= TEXT_LEXICAL_RANKING.pathTokenBoostMultiplier;
        break;
      }
    }
    if (normPath === 'readme.md') {
      adjusted *= TEXT_LEXICAL_RANKING.rootReadmeBoostMultiplier;
    }
  }

  if (isExcluded) {
    adjusted *= TEXT_LEXICAL_RANKING.archivePenaltyMultiplier;
  }

  return adjusted;
}
