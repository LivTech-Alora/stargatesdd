/**
 * Parent-owned satellite mounts (ADR-0032).
 *
 * Distinct from `extraRoots` / `STARGATE_EXTRA_ROOTS` (sibling index units).
 * Mounts are extra walk roots written into the **parent** sqlite only.
 *
 * Path identity: `mount/<id>/<rel-within-mount>` (posix). Does not collide with
 * normal parent-relative paths unless the parent tree has a top-level `mount/` dir.
 *
 * Satellite path examples (AloraBP, AloraDL, …) are operator/fixture config only —
 * never hardcoded product defaults.
 */
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { mountsConfigPath } from './config.js';
import { isTextExcludedPath } from './text-exclude-config.js';

export const MOUNT_PATH_PREFIX = 'mount/';

const WalkRootSchema = z.object({
  /** Stable label used in indexed path prefix `mount/<id>/…`. */
  id: z.string().min(1).optional(),
  /** Absolute or relative filesystem path of the satellite tree. */
  path: z.string().min(1),
  /** Exclude prefixes relative to this mount root (posix). */
  excludePathPrefixes: z.array(z.string()).optional(),
});

export const MountsConfigSchema = z.object({
  walkRoots: z.array(WalkRootSchema).default([]),
  /** Global exclude prefixes applied to each mount's relative path. */
  excludePathPrefixes: z.array(z.string()).optional(),
  /** ADR-0053: discovery.json inputHash this file was generated from. */
  sourceHash: z.string().optional(),
});

export type MountsConfigFile = z.infer<typeof MountsConfigSchema>;

export type ResolvedMount = {
  id: string;
  /** Absolute filesystem path. */
  path: string;
  excludePathPrefixes: string[];
};

export type MountsConfig = {
  walkRoots: ResolvedMount[];
};

export type MountDescriptor = {
  id: string;
  path: string;
};

const cache = new Map<string, { mtimeMs: number; config: MountsConfig }>();

function resolveAbs(p: string): string {
  return path.resolve(p);
}

function toPosix(p: string): string {
  return p.replace(/\\/g, '/');
}

function sanitizeMountId(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/\\/g, '/')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'mount';
}

function defaultIdFromPath(absPath: string): string {
  return sanitizeMountId(path.basename(resolveAbs(absPath)));
}

function ensureUniqueIds(roots: ResolvedMount[]): ResolvedMount[] {
  const seen = new Map<string, number>();
  return roots.map((r) => {
    const base = r.id;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    if (n === 1) return r;
    return { ...r, id: `${base}-${n}` };
  });
}

/** Encode a path relative to a mount root into the parent-index identity. */
export function encodeMountPath(mountId: string, relWithinMount: string): string {
  const id = sanitizeMountId(mountId);
  let rel = relWithinMount.replace(/\\/g, '/').replace(/^(\.\/)+/, '');
  if (rel.startsWith('/')) rel = rel.slice(1);
  return rel ? `${MOUNT_PATH_PREFIX}${id}/${rel}` : `${MOUNT_PATH_PREFIX}${id}`;
}

/** Decode a stored mount path; null when not mount-encoded. */
export function decodeMountPath(
  storedPath: string,
): { mountId: string; rel: string } | null {
  const norm = storedPath.replace(/\\/g, '/');
  if (!norm.startsWith(MOUNT_PATH_PREFIX)) return null;
  const rest = norm.slice(MOUNT_PATH_PREFIX.length);
  const slash = rest.indexOf('/');
  if (slash <= 0) {
    if (!rest) return null;
    return { mountId: rest, rel: '' };
  }
  return { mountId: rest.slice(0, slash), rel: rest.slice(slash + 1) };
}

export function isMountStoredPath(storedPath: string): boolean {
  return storedPath.replace(/\\/g, '/').startsWith(MOUNT_PATH_PREFIX);
}

/** True when absPath is under root (case-insensitive on Windows). */
export function isPathUnderRoot(absPath: string, root: string): boolean {
  const a = resolveAbs(absPath);
  const r = resolveAbs(root);
  const sep = path.sep;
  if (process.platform === 'win32') {
    const al = a.toLowerCase();
    const rl = r.toLowerCase();
    return al === rl || al.startsWith(`${rl}${sep}`) || al.startsWith(`${rl}/`);
  }
  return a === r || a.startsWith(`${r}${sep}`);
}

/**
 * Map an absolute file path to the indexed path identity for a parent repo.
 * Mount files → `mount/<id>/…`; in-tree → parent-relative posix.
 */
export function toIndexedPath(
  parentRepo: string,
  absFile: string,
  mounts: readonly ResolvedMount[],
): string {
  const abs = resolveAbs(absFile);
  for (const m of mounts) {
    if (!isPathUnderRoot(abs, m.path)) continue;
    const rel = toPosix(path.relative(m.path, abs));
    if (rel.startsWith('..')) continue;
    return encodeMountPath(m.id, rel);
  }
  return toPosix(path.relative(resolveAbs(parentRepo), abs));
}

/** Resolve a stored indexed path back to an absolute filesystem path. */
export function resolveIndexedPath(
  parentRepo: string,
  storedPath: string,
  mounts: readonly ResolvedMount[],
): string {
  const decoded = decodeMountPath(storedPath);
  if (decoded) {
    const mount = mounts.find((m) => m.id === decoded.mountId);
    if (mount) {
      return decoded.rel
        ? path.join(mount.path, ...decoded.rel.split('/'))
        : mount.path;
    }
  }
  return path.isAbsolute(storedPath)
    ? resolveAbs(storedPath)
    : path.join(resolveAbs(parentRepo), ...storedPath.split('/'));
}

/**
 * True when a stored mount path should be skipped by mount exclude prefixes
 * (global + per-root).
 */
export function isMountExcludedPath(
  storedOrMountRel: string,
  mounts: readonly ResolvedMount[],
): boolean {
  const decoded = decodeMountPath(storedOrMountRel);
  if (!decoded) return false;
  const mount = mounts.find((m) => m.id === decoded.mountId);
  if (!mount) return false;
  return isTextExcludedPath(decoded.rel, mount.excludePathPrefixes);
}

export function mountSkipPredicate(
  mounts: readonly ResolvedMount[],
  textExcludePrefixes: readonly string[],
): (storedRel: string) => boolean {
  return (storedRel: string) => {
    if (isTextExcludedPath(storedRel, textExcludePrefixes)) return true;
    return isMountExcludedPath(storedRel, mounts);
  };
}

/**
 * Load `<parent>/.StarGate-SDD/mounts.json`. Missing/invalid → empty mounts.
 */
export function loadMountsConfig(repoPath: string): MountsConfig {
  const filePath = mountsConfigPath(repoPath);
  try {
    if (!fs.existsSync(filePath)) return { walkRoots: [] };
    const stat = fs.statSync(filePath);
    const cached = cache.get(filePath);
    if (cached && cached.mtimeMs === stat.mtimeMs) return cached.config;

    const content = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
    const raw = JSON.parse(content) as unknown;
    const parsed = MountsConfigSchema.safeParse(raw);
    if (!parsed.success) {
      console.warn(`[StarGate] Invalid mounts.json at ${filePath}; using empty mounts`);
      return { walkRoots: [] };
    }

    const globalExcludes = parsed.data.excludePathPrefixes ?? [];
    const resolved: ResolvedMount[] = [];
    for (const row of parsed.data.walkRoots) {
      const abs = resolveAbs(row.path);
      if (!fs.existsSync(abs)) {
        console.warn(`[StarGate] Mount walk root missing, skipping: ${abs}`);
        continue;
      }
      const id = sanitizeMountId(row.id ?? defaultIdFromPath(abs));
      resolved.push({
        id,
        path: abs,
        excludePathPrefixes: [...globalExcludes, ...(row.excludePathPrefixes ?? [])],
      });
    }
    const config: MountsConfig = { walkRoots: ensureUniqueIds(resolved) };
    cache.set(filePath, { mtimeMs: stat.mtimeMs, config });
    return config;
  } catch {
    console.warn(`[StarGate] Failed to load mounts.json at ${filePath}; using empty mounts`);
    return { walkRoots: [] };
  }
}

/** Test helper — clears the in-process loader cache. */
export function clearMountsCache(): void {
  cache.clear();
}

export function mountsToDescriptors(mounts: MountsConfig): MountDescriptor[] {
  return mounts.walkRoots.map((m) => ({ id: m.id, path: toPosix(m.path) }));
}

/**
 * If `candidatePath` is listed as a walk root of any search parent, return that owner.
 * Used to skip/redirect satellite-alone index while mounted (ADR-0032 ownership).
 */
export function findMountOwner(
  candidatePath: string,
  searchParents: readonly string[],
): { parentRepo: string; mountId: string } | undefined {
  const cand = resolveAbs(candidatePath);
  const candKey = cand.toLowerCase();
  for (const parent of searchParents) {
    const parentAbs = resolveAbs(parent);
    if (parentAbs.toLowerCase() === candKey) continue;
    const mounts = loadMountsConfig(parentAbs);
    for (const m of mounts.walkRoots) {
      if (m.path.toLowerCase() === candKey) {
        return { parentRepo: parentAbs, mountId: m.id };
      }
    }
  }
  return undefined;
}

/** Absolute mount roots claimed by any of the given parent repos. */
export function collectClaimedMountPaths(parentRepos: readonly string[]): Set<string> {
  const out = new Set<string>();
  for (const parent of parentRepos) {
    for (const m of loadMountsConfig(parent).walkRoots) {
      out.add(m.path.toLowerCase());
    }
  }
  return out;
}
