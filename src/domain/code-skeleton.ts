/**
 * ADR-0055 Phase 1/2 — fat-file search snippet for the code specialist.
 * Numbers locked 2026-12-11 (debate `../../.alora-method/branches/develop/debates/001-adr-0055-phase1-locks.md`):
 * 32 KiB file size, body >= 2 KiB, up to 8 child names.
 */

/** Source file size, bytes, at or above which a code hit's snippet becomes a skeleton. */
export const FAT_FILE_SIZE_BYTES = 32 * 1024;

/** Stored artifact body size, bytes, at or above which a code hit's snippet becomes a skeleton. */
export const FAT_BODY_SIZE_BYTES = 2 * 1024;

/** Max child names listed in a skeleton snippet. */
export const SKELETON_CHILD_CAP = 8;

export interface LineRange {
  startLine: number;
  endLine: number;
}

export interface SkeletonChildCandidate {
  name: string;
  startLine: number;
  endLine: number;
}

/** `artifacts.metadata` is `{ startLine, endLine, fileContentHash }` JSON (code-specialist.ts). */
export function parseLineRange(metadata: string | null | undefined): LineRange | null {
  if (!metadata) return null;
  try {
    const parsed = JSON.parse(metadata) as { startLine?: unknown; endLine?: unknown };
    if (typeof parsed.startLine === 'number' && typeof parsed.endLine === 'number') {
      return { startLine: parsed.startLine, endLine: parsed.endLine };
    }
  } catch {
    // Malformed metadata JSON: no range.
  }
  return null;
}

/**
 * The stored `artifacts.body` for a code artifact is embedding text
 * (`buildEmbeddingText`): header line, description line, then the raw
 * symbol source. The symbol's first source line is its signature.
 */
export function signatureLine(storedBody: string): string {
  const lines = storedBody.split('\n');
  return (lines[2] ?? lines[lines.length - 1] ?? '').trim();
}

export function isFatArtifactBody(storedBody: string): boolean {
  return Buffer.byteLength(storedBody, 'utf-8') >= FAT_BODY_SIZE_BYTES;
}

/**
 * Signature line + up to `SKELETON_CHILD_CAP` nested symbol names, in place of
 * the FTS window, for an oversized code hit (ADR-0055 decision 1). Children are
 * sibling artifacts in the same file whose line range sits strictly inside this
 * symbol's own range.
 */
export function buildSkeletonSnippet(
  storedBody: string,
  range: LineRange | null,
  siblings: readonly SkeletonChildCandidate[],
): string {
  const sig = signatureLine(storedBody);
  if (!range) return sig;
  const children = siblings
    .filter((s) => s.startLine > range.startLine && s.endLine <= range.endLine)
    .sort((a, b) => a.startLine - b.startLine)
    .slice(0, SKELETON_CHILD_CAP)
    .map((s) => s.name);
  if (!children.length) return sig;
  const names = children.join(', ');
  // A class/function signature line conventionally already ends in `{`; avoid doubling it.
  return sig.endsWith('{') ? `${sig} ${names} }` : `${sig} { ${names} }`;
}
