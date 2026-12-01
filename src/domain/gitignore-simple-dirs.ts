import { BUILTIN_TEXT_EXCLUDE_SEGMENTS } from './text-exclude-config.js';

const GLOB_META = /[*?\[]/;

/** A simple `.gitignore` line as a repo-relative prefix, and whether built-ins cover it. */
export interface SimpleGitignorePrefix {
  readonly path: string;
  readonly builtIn: boolean;
}

/**
 * Every simple path prefix in a root `.gitignore` body, built-in ones flagged.
 *
 * Intentionally not a Git ignore engine: skips comments, negation (`!`), and
 * any line with glob metacharacters. Strips a single leading `/` and trailing
 * `/`. Dedupes case-insensitively. `builtIn` is true when built-in junk
 * segments already cover the prefix (it needs no `text-exclude.json` entry).
 */
export function parseSimpleGitignorePrefixes(content: string): SimpleGitignorePrefix[] {
  const builtin = new Set(
    BUILTIN_TEXT_EXCLUDE_SEGMENTS.map((s) => s.toLowerCase()),
  );
  const seen = new Set<string>();
  const out: SimpleGitignorePrefix[] = [];

  for (const rawLine of content.split(/\r?\n/)) {
    let line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('!')) continue;
    if (GLOB_META.test(line)) continue;
    // Trailing slash is directory intent; strip for prefix form.
    if (line.endsWith('/')) line = line.slice(0, -1);
    // Root-anchored path → repo-relative prefix.
    if (line.startsWith('/')) line = line.slice(1);
    line = line.replace(/\\/g, '/').replace(/^(\.\/)+/, '');
    if (!line || line === '.' || line === '..') continue;
    // Nested gitignore directory markers or accidental empties after strip.
    if (line.includes('//')) continue;

    const key = line.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    // Walk/built-ins already cover junk trees (e.g. node_modules/foo).
    const firstSeg = key.split('/')[0] ?? '';
    out.push({ path: line, builtIn: builtin.has(key) || (firstSeg !== '' && builtin.has(firstSeg)) });
  }

  return out;
}

/** Simple `.gitignore` prefixes that built-ins do not already cover (ADR-0043). */
export function extractSimpleGitignoreDirPrefixes(content: string): string[] {
  return parseSimpleGitignorePrefixes(content)
    .filter((p) => !p.builtIn)
    .map((p) => p.path);
}
