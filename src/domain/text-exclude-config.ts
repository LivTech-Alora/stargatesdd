import fs from 'node:fs';
import { z } from 'zod';
import { textExcludeConfigPath } from './config.js';

export const TextExcludeConfigSchema = z.object({
  pathPrefixes: z.array(z.string()),
});

export type TextExcludeConfig = z.infer<typeof TextExcludeConfigSchema>;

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

/**
 * True when `repoRelativePath` matches any configured exclusion prefix.
 * Case-insensitive; normalizes Windows backslashes and leading `./` before matching.
 */
export function isTextExcludedPath(
  repoRelativePath: string,
  prefixes: readonly string[],
): boolean {
  if (!prefixes.length) return false;
  const normPath = normalizeRepoRelativePath(repoRelativePath).toLowerCase();
  for (const raw of prefixes) {
    const prefix = normalizePrefix(raw).toLowerCase();
    if (!prefix) continue;
    if (normPath === prefix || normPath.startsWith(`${prefix}/`)) {
      return true;
    }
  }
  return false;
}

/**
 * Load per-repo exclusion prefixes from `<repo>/.StarGate-SDD/text-exclude.json`.
 * Used by text collect, code collect (ADR-0029), re-index purge, and ranking.
 * Missing or invalid file → empty list (index all paths).
 */
export function loadTextExcludePrefixes(repoPath: string): string[] {
  const filePath = textExcludeConfigPath(repoPath);
  try {
    if (!fs.existsSync(filePath)) return [];
    const stat = fs.statSync(filePath);
    const cached = cache.get(filePath);
    if (cached && cached.mtimeMs === stat.mtimeMs) return cached.prefixes;

    const content = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
    const raw = JSON.parse(content) as unknown;
    const parsed = TextExcludeConfigSchema.safeParse(raw);
    if (!parsed.success) {
      console.warn(
        `[StarGate] Invalid text-exclude.json at ${filePath}; using empty exclusions`,
      );
      return [];
    }
    const prefixes = parsed.data.pathPrefixes;
    cache.set(filePath, { mtimeMs: stat.mtimeMs, prefixes });
    return prefixes;
  } catch {
    console.warn(
      `[StarGate] Failed to load text-exclude.json at ${filePath}; using empty exclusions`,
    );
    return [];
  }
}

/** Test helper — clears the in-process loader cache. */
export function clearTextExcludeCache(): void {
  cache.clear();
}
