import { isTextExcludedPath } from './text-exclude-config.js';

/**
 * Code specialist lexical re-ranking tunables (alora-plus golden harness / Beta lexical).
 * Applied after BM25 in SqliteRetrievalEngine.lexicalSearch when specialist is `code`.
 */
export const CODE_LEXICAL_RANKING = {
  excludedPathPenaltyMultiplier: 0.4,
  vendorPathPenaltyMultiplier: 0.35,
  pathTokenBoostMultiplier: 1.35,
  pathTokenMinLength: 4,
} as const;

const VENDOR_PATH_PREFIXES = ['packages/', 'node_modules/'] as const;

function isVendorPath(normPath: string): boolean {
  return VENDOR_PATH_PREFIXES.some(
    (prefix) => normPath === prefix.slice(0, -1) || normPath.startsWith(prefix),
  );
}

/**
 * Re-rank a BM25 score for code artifacts using path/query heuristics.
 * Deprioritizes NuGet/npm vendor trees and configured exclusion prefixes;
 * boosts paths that contain substantive query tokens (e.g. DataLayer, Services).
 */
export function applyCodeLexicalRanking(
  path: string,
  query: string,
  bm25Score: number,
  textExcludePrefixes: readonly string[] = [],
): number {
  let adjusted = bm25Score;
  const normPath = path.replace(/\\/g, '/').toLowerCase();

  if (isVendorPath(normPath)) {
    adjusted *= CODE_LEXICAL_RANKING.vendorPathPenaltyMultiplier;
  } else if (isTextExcludedPath(path, textExcludePrefixes)) {
    adjusted *= CODE_LEXICAL_RANKING.excludedPathPenaltyMultiplier;
  } else {
    const tokens = query
      .toLowerCase()
      .split(/[^a-z0-9_-]+/)
      .filter((t) => t.length >= CODE_LEXICAL_RANKING.pathTokenMinLength);
    for (const token of tokens) {
      if (normPath.includes(token)) {
        adjusted *= CODE_LEXICAL_RANKING.pathTokenBoostMultiplier;
        break;
      }
    }
  }

  return adjusted;
}
