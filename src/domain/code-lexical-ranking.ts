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
  /**
   * Floor score for case-insensitive exact artifact-name matches (injected even when
   * BM25 buries the row — large interface files). Must beat path-boosted member BM25
   * (~15–16 on alora-plus `IOasisEService` dogfood G3).
   */
  exactNameBaseScore: 24,
  /**
   * Also inject exact-name floor when a **query token** equals an artifact name
   * (multi-word queries like D2 `SummaryRepository complex grid…`). Tokens shorter
   * than this are ignored to avoid boosting generic words (`procedure`, `service`).
   */
  exactNameTokenMinLength: 10,
  /**
   * Extra multiplier when the exact-name hit is a type-level artifact (interface/class/…).
   * Surfaces type declarations above same-file methods for type-name queries (G3).
   */
  exactTypeNameBoostMultiplier: 1.75,
} as const;

/** Type-level artifacts preferred when the query equals the symbol name (dogfood G3). */
export const CODE_TYPE_ARTIFACT_TYPES = new Set([
  'class',
  'interface',
  'struct',
  'enum',
  'record',
  'binding',
]);

const VENDOR_PATH_PREFIXES = ['packages/', 'node_modules/'] as const;

export type CodeLexicalRankingOpts = {
  /** Artifact name — enables exact-name / type boosts when equal to query. */
  name?: string;
  /** Artifact type — type boost only for CODE_TYPE_ARTIFACT_TYPES. */
  type?: string;
};

function isVendorPath(normPath: string): boolean {
  return VENDOR_PATH_PREFIXES.some(
    (prefix) => normPath === prefix.slice(0, -1) || normPath.startsWith(prefix),
  );
}

function namesMatchQuery(name: string, query: string): boolean {
  return name.toLowerCase() === query.trim().toLowerCase();
}

/**
 * Re-rank a BM25 score for code artifacts using path/query heuristics.
 * Deprioritizes NuGet/npm vendor trees and configured exclusion prefixes;
 * boosts paths that contain substantive query tokens (e.g. DataLayer, Services).
 * When `opts.name` equals the query and `opts.type` is type-level, applies exact-type boost.
 */
export function applyCodeLexicalRanking(
  path: string,
  query: string,
  bm25Score: number,
  textExcludePrefixes: readonly string[] = [],
  opts: CodeLexicalRankingOpts = {},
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

  if (
    opts.name &&
    opts.type &&
    CODE_TYPE_ARTIFACT_TYPES.has(opts.type) &&
    namesMatchQuery(opts.name, query)
  ) {
    adjusted *= CODE_LEXICAL_RANKING.exactTypeNameBoostMultiplier;
  }

  return adjusted;
}
