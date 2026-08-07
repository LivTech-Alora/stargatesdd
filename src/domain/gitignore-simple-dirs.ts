import { BUILTIN_TEXT_EXCLUDE_SEGMENTS } from './text-exclude-config.js';

const GLOB_META = /[*?\[]/;

/**
 * Extract simple path prefixes from a root `.gitignore` body.
 *
 * Intentionally not a Git ignore engine: skips comments, negation (`!`), and
 * any line with glob metacharacters. Strips a single leading `/` and trailing
 * `/`. Dedupes case-insensitively. Drops prefixes already covered by built-in
 * junk segments (those need no `text-exclude.json` entry).
 */
export function extractSimpleGitignoreDirPrefixes(content: string): string[] {
  const builtin = new Set(
    BUILTIN_TEXT_EXCLUDE_SEGMENTS.map((s) => s.toLowerCase()),
  );
  const seen = new Set<string>();
  const out: string[] = [];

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
    if (builtin.has(key)) continue;
    // Walk/built-ins already cover junk trees (e.g. node_modules/foo).
    const firstSeg = key.split('/')[0] ?? '';
    if (firstSeg && builtin.has(firstSeg)) continue;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(line);
  }

  return out;
}
