import fs from 'node:fs';
import { z } from 'zod';
import { textExcludeConfigPath } from './config.js';

export const TextExcludeConfigSchema = z.object({
  pathPrefixes: z.array(z.string()),
  /** ADR-0053: discovery.json inputHash this seed was generated from. */
  sourceHash: z.string().optional(),
});

export type TextExcludeConfig = z.infer<typeof TextExcludeConfigSchema>;

/**
 * Always-on junk folder names (path segments), applied to text and code collect.
 * Matched case-insensitively anywhere in the repo-relative path (`bin`, `foo/bin/…`,
 * `…/bin/…`). Not a full `.gitignore` parser — setup may seed simple root
 * `.gitignore` dirs into `text-exclude.json` (ADR-0043); walk-time gitignore remains deferred.
 */
export const BUILTIN_TEXT_EXCLUDE_SEGMENTS: readonly string[] = [
  '.vs',
  '.vscode',
  '.cursor',
  '.git',
  '.idea',
  'node_modules',
  'packages', // NuGet restore tree (ADR-0042); mirrors indexing.ignoreDirs
  'bin',
  'obj',
];

const cache = new Map<string, { mtimeMs: number; prefixes: string[] }>();

function normalizeRepoRelativePath(repoRelativePath: string): string {
  let posix = repoRelativePath.replace(/\\/g, '/').replace(/^(\.\/)+/, '');
  if (posix.startsWith('/')) posix = posix.slice(1);
  return posix;
}

function normalizePrefix(prefix: string): string {
  let posix = prefix.replace(/\\/g, '/').replace(/^(\.\/)+/, '');
  if (posix.startsWith('/')) posix = posix.slice(1);
  return posix;
}

function matchesExcludedSegment(normPath: string, segment: string): boolean {
  if (!segment) return false;
  if (normPath === segment) return true;
  if (normPath.startsWith(`${segment}/`)) return true;
  if (normPath.includes(`/${segment}/`)) return true;
  if (normPath.endsWith(`/${segment}`)) return true;
  return false;
}

/**
 * Merge built-in segments with per-repo prefixes (additive; first wins on
 * case-insensitive duplicate keys so built-ins keep canonical spelling).
 */
export function mergeTextExcludePrefixes(
  repoPrefixes: readonly string[],
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of [...BUILTIN_TEXT_EXCLUDE_SEGMENTS, ...repoPrefixes]) {
    const key = normalizePrefix(raw).toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(normalizePrefix(raw));
  }
  return out;
}

/**
 * True when `repoRelativePath` matches a built-in junk segment or any configured
 * exclusion prefix. Case-insensitive; normalizes Windows backslashes and leading
 * `./` before matching. Repo prefixes stay path-prefix matches; built-ins are
 * path-segment matches (so nested `Project/bin/Debug` is excluded).
 */
export function isTextExcludedPath(
  repoRelativePath: string,
  prefixes: readonly string[],
): boolean {
  const normPath = normalizeRepoRelativePath(repoRelativePath).toLowerCase();
  for (const seg of BUILTIN_TEXT_EXCLUDE_SEGMENTS) {
    if (matchesExcludedSegment(normPath, seg.toLowerCase())) return true;
  }
  if (!prefixes.length) return false;
  for (const raw of prefixes) {
    const prefix = normalizePrefix(raw).toLowerCase();
    if (!prefix) continue;
    // Skip built-ins already handled as segments (avoid double work / prefix-only miss).
    if (
      BUILTIN_TEXT_EXCLUDE_SEGMENTS.some((s) => s.toLowerCase() === prefix)
    ) {
      continue;
    }
    if (normPath === prefix || normPath.startsWith(`${prefix}/`)) {
      return true;
    }
  }
  return false;
}

/**
 * Load exclusion prefixes: built-in junk segments always, plus per-repo
 * `<repo>/.StarGate-SDD/text-exclude.json` (additive merge).
 * Used by text collect, code collect (ADR-0029), re-index purge, and ranking.
 * Missing or invalid file → built-ins only.
 */
export function loadTextExcludePrefixes(repoPath: string): string[] {
  const filePath = textExcludeConfigPath(repoPath);
  try {
    if (!fs.existsSync(filePath)) {
      return mergeTextExcludePrefixes([]);
    }
    const stat = fs.statSync(filePath);
    const cached = cache.get(filePath);
    if (cached && cached.mtimeMs === stat.mtimeMs) {
      return mergeTextExcludePrefixes(cached.prefixes);
    }

    const content = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
    const raw = JSON.parse(content) as unknown;
    const parsed = TextExcludeConfigSchema.safeParse(raw);
    if (!parsed.success) {
      console.warn(
        `[StarGate] Invalid text-exclude.json at ${filePath}; using built-in exclusions only`,
      );
      return mergeTextExcludePrefixes([]);
    }
    const prefixes = parsed.data.pathPrefixes;
    cache.set(filePath, { mtimeMs: stat.mtimeMs, prefixes });
    return mergeTextExcludePrefixes(prefixes);
  } catch {
    console.warn(
      `[StarGate] Failed to load text-exclude.json at ${filePath}; using built-in exclusions only`,
    );
    return mergeTextExcludePrefixes([]);
  }
}

/** Test helper — clears the in-process loader cache. */
export function clearTextExcludeCache(): void {
  cache.clear();
}
