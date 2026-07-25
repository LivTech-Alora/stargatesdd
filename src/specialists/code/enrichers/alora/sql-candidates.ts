/**
 * Candidate SQL object names in a C# body. Alora SQL objects are ALL-CAPS with
 * underscores (PRC_*, RPT_*, SP_*, GET_*, USP_*) — permissive on purpose; a
 * later db-index existence check is the real filter.
 */

export function sqlCandidates(body: string): string[] {
  const out = new Set<string>();
  const re = /\b[A-Za-z][A-Za-z0-9]*_[A-Za-z0-9_]{2,}\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(String(body || '')))) {
    const t = m[0];
    if (/_/.test(t) && t.length >= 5) out.add(t);
  }
  return [...out];
}

/** Alora procedures are PRC_[SECTION]_*, functions are FN_*. */
const PRC_RE = /^PRC_([A-Z0-9]+)_/;
const FN_RE = /^FN_/;

export type SqlConfidence = 'strong' | 'weak';

export interface SqlCandidateConfidence {
  confidence: SqlConfidence;
  section: string | null;
}

export function sqlCandidateConfidence(name: string): SqlCandidateConfidence {
  const n = String(name || '').toUpperCase();
  const prcMatch = n.match(PRC_RE);
  if (prcMatch) return { confidence: 'strong', section: prcMatch[1] };
  if (FN_RE.test(n)) return { confidence: 'strong', section: null };
  return { confidence: 'weak', section: null };
}

export interface SqlCandidateWithConfidence extends SqlCandidateConfidence {
  name: string;
}

/** Same extraction as sqlCandidates, with confidence/section metadata. */
export function sqlCandidatesWithConfidence(body: string): SqlCandidateWithConfidence[] {
  return sqlCandidates(body).map((name) => ({ name, ...sqlCandidateConfidence(name) }));
}
