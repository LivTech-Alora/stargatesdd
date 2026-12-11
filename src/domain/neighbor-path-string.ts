/**
 * ADR-0055 Phase 3 — compact relation-path string for a multi-hop neighbor.
 * Grammar locked 2026-12-11: the ADR's own written example (`A.M -calls-> B.N`),
 * no further formal grammar, capped at 160 chars.
 */

export const PATH_STRING_MAX_CHARS = 160;

/**
 * `out`: parent calls/relates-to target (`parent -relation-> target`).
 * `in`: target (the caller found this hop) relates-to parent (`target -relation-> parent`).
 */
export function buildPathString(
  parentName: string,
  relation: string,
  targetName: string,
  direction: 'out' | 'in',
): string {
  const raw =
    direction === 'out'
      ? `${parentName} -${relation}-> ${targetName}`
      : `${targetName} -${relation}-> ${parentName}`;
  if (raw.length <= PATH_STRING_MAX_CHARS) return raw;
  return `${raw.slice(0, PATH_STRING_MAX_CHARS - 1)}…`;
}
