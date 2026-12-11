/**
 * ADR-0024 — lean MCP response mapper (adapter concern).
 * Domain SearchResponse / RankedHit stay SoT; compacting happens here only.
 */

export const DEFAULT_SNIPPET_CAP = 240;

export type DetailLevel = 'lean' | 'full';

/** Truncate snippet to max chars, appending ellipsis when cut. */
export function truncateSnippet(
  snippet: string,
  maxChars: number = DEFAULT_SNIPPET_CAP,
): string {
  if (snippet.length <= maxChars) return snippet;
  if (maxChars <= 1) return '…';
  return `${snippet.slice(0, maxChars - 1)}…`;
}

function isEmptyOptional(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value === 'string' && value.length === 0) return true;
  if (Array.isArray(value) && value.length === 0) return true;
  if (
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value as Record<string, unknown>).length === 0
  ) {
    return true;
  }
  return false;
}

/** Copy only defined, non-empty optional fields. */
export function omitEmpties<T extends Record<string, unknown>>(obj: T): Partial<T> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (isEmptyOptional(value)) continue;
    out[key] = value;
  }
  return out as Partial<T>;
}

export function leanRankedHit(
  hit: Record<string, unknown>,
  snippetCap: number = DEFAULT_SNIPPET_CAP,
): Record<string, unknown> {
  const snippetRaw = typeof hit.snippet === 'string' ? hit.snippet : undefined;
  const snippet =
    snippetRaw !== undefined ? truncateSnippet(snippetRaw, snippetCap) : undefined;

  return omitEmpties({
    id: hit.id,
    repoPath: hit.repoPath,
    specialist: hit.specialist,
    name: hit.name,
    type: hit.type,
    path: hit.path,
    score: hit.score,
    snippet,
    line: hit.line,
    matchedBy: hit.matchedBy,
    rankChannel: hit.rankChannel,
    // metadata intentionally dropped in lean mode
  });
}

export function leanNeighborHit(hit: Record<string, unknown>): Record<string, unknown> {
  return omitEmpties({
    sourceId: hit.sourceId,
    targetId: hit.targetId,
    targetName: hit.targetName,
    relation: hit.relation,
    path: hit.path,
    repoPath: hit.repoPath,
    direction: hit.direction,
    hop: hit.hop,
    pathString: hit.pathString,
  });
}

/**
 * Lean map for search / grep envelopes (SearchResponse shape).
 * Drops empty optionals, caps snippets, strips hit metadata.
 */
export function leanSearchLikeResponse(
  structured: Record<string, unknown>,
  snippetCap: number = DEFAULT_SNIPPET_CAP,
): Record<string, unknown> {
  const results = Array.isArray(structured.results)
    ? structured.results.map((h) =>
        leanRankedHit((h ?? {}) as Record<string, unknown>, snippetCap),
      )
    : structured.results;

  const query = structured.query;
  const originalQuery = structured.originalQuery;
  const dropOriginal =
    typeof query === 'string' &&
    typeof originalQuery === 'string' &&
    originalQuery === query;

  return omitEmpties({
    ok: structured.ok,
    query,
    originalQuery: dropOriginal ? undefined : originalQuery,
    translatedQuery: structured.translatedQuery,
    mode: structured.mode,
    specialist: structured.specialist,
    fused: structured.fused,
    fuseSpecialists: structured.fuseSpecialists,
    repo: structured.repo,
    results,
    pagination: structured.pagination,
    usage: structured.usage,
    semanticSkipped: structured.semanticSkipped,
    embeddingsCoverage: structured.embeddingsCoverage,
    error: structured.error,
    message: structured.message,
    repos: structured.repos,
  });
}

/**
 * Lean map for stargate_neighbors.
 * Always keep `neighbors` (including []) and `count` so zero results are not
 * indistinguishable from a dropped field. Do not use omitEmpties on the envelope.
 */
export function leanNeighborsResponse(
  structured: Record<string, unknown>,
): Record<string, unknown> {
  const neighbors = Array.isArray(structured.neighbors)
    ? structured.neighbors.map((h) =>
        leanNeighborHit((h ?? {}) as Record<string, unknown>),
      )
    : [];

  return {
    ...omitEmpties({
      ok: structured.ok,
    }),
    neighbors,
    count: neighbors.length,
  };
}

const LEAN_TOOLS = new Set(['stargate_search', 'stargate_grep', 'stargate_neighbors']);

/**
 * Apply lean mapping for retrieval tools. Other tools pass through unchanged.
 * detail="lean" (default): omit empties, cap snippets, drop hit metadata.
 * detail="full": return the complete domain payload (still minified JSON via stringifyMcpContent).
 */
export function mapMcpStructured(
  toolName: string,
  structured: unknown,
  detail: DetailLevel = 'lean',
): unknown {
  if (detail === 'full' || !LEAN_TOOLS.has(toolName)) {
    return structured;
  }
  if (!structured || typeof structured !== 'object' || Array.isArray(structured)) {
    return structured;
  }
  const obj = structured as Record<string, unknown>;
  if (toolName === 'stargate_neighbors') {
    return leanNeighborsResponse(obj);
  }
  return leanSearchLikeResponse(obj);
}

/** Serialize MCP tool content text (minified by default). */
export function stringifyMcpContent(
  structured: unknown,
  pretty: boolean = false,
): string {
  return pretty ? JSON.stringify(structured, null, 2) : JSON.stringify(structured);
}
