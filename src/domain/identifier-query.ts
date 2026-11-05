/**
 * Heuristic identifier-like query classifier (no LLM).
 * Gates hop-1 graph boost on code lexical search (ADR-0052).
 * QueryNormalizer / TranslateGemma stay unused on this path (DEFER).
 */

const MAX_IDENTIFIER_TOKENS = 2;

/**
 * True when the operator query looks like a symbol lookup, not prose.
 * PascalCase with ≥2 humps, camelCase, or I-prefix; at most two tokens.
 */
export function isIdentifierLikeQuery(query: string): boolean {
  const trimmed = query.trim();
  if (!trimmed) return false;
  const tokens = trimmed.split(/\s+/).filter(Boolean);
  if (tokens.length === 0 || tokens.length > MAX_IDENTIFIER_TOKENS) return false;
  return tokens.every(isIdentifierLikeToken);
}

export function isIdentifierLikeToken(token: string): boolean {
  if (!token || token.length > 128) return false;
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(token)) return false;
  if (/^I[A-Z][A-Za-z0-9]*$/.test(token)) return true;
  if (/[a-z][A-Z]/.test(token)) return true;
  return false;
}
