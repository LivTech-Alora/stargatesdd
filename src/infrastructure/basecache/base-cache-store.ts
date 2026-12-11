/**
 * ADR-0063 Phase 2: build, list, and remove cached release-base indexes, and
 * decide whether a cached base is usable for the running build (same
 * `INDEX_VERSION`, ADR-0064 `text_decoder`, and per-specialist parse
 * fingerprints — a base built with any of those different is never used).
 */
import fs from 'node:fs';
import {
  baseDir,
  baseIndexPath,
  baseManifestPath,
  baseRepoDir,
  type BaseCacheDeps,
  type BaseManifest,
} from '../../domain/base-cache.js';
import { indexDbPath } from '../../domain/config.js';
import { shortRepoName } from '../indexing/embedding-text.js';
import type { SqliteArtifactStore } from '../sqlite/artifact-store.js';

export class BaseCacheError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BaseCacheError';
  }
}

export interface BuildBaseOptions {
  /** The clone a base is built from — must already have a finished index. */
  repoPath: string;
  sha: string;
  /** Cache key; defaults to the clone's own folder name. */
  repoName?: string;
  /** Already-open store for `repoPath`, used to read its recorded meta. */
  store: SqliteArtifactStore;
  specialistIds: string[];
  now?: () => Date;
}

export function buildBase(opts: BuildBaseOptions, deps: BaseCacheDeps = {}): BaseManifest {
  const repoName = opts.repoName ?? shortRepoName(opts.repoPath);
  const sourceIndexPath = indexDbPath(opts.repoPath);
  if (!fs.existsSync(sourceIndexPath)) {
    throw new BaseCacheError(
      `No index at ${sourceIndexPath.replace(/\\/g, '/')}; index ${opts.repoPath} before building a base.`,
    );
  }
  const fingerprints: Record<string, string> = {};
  for (const id of opts.specialistIds) {
    const fp = opts.store.getMeta(opts.repoPath, `parse_fingerprint:${id}`);
    if (fp !== undefined) fingerprints[id] = fp;
  }
  const manifest: BaseManifest = {
    repoName,
    sha: opts.sha,
    sourceFolderName: shortRepoName(opts.repoPath),
    indexVersion: opts.store.getIndexVersion(opts.repoPath),
    textDecoder: opts.store.getMeta(opts.repoPath, 'text_decoder') ?? '',
    fingerprints,
    createdAt: (opts.now ?? (() => new Date()))().toISOString(),
  };

  // WAL mode leaves recent writes in `-wal` until checkpointed; copying
  // `index.sqlite` alone while it is stale would cache a stale base.
  opts.store.checkpoint(opts.repoPath);

  const dir = baseDir(repoName, opts.sha, deps);
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(sourceIndexPath, baseIndexPath(repoName, opts.sha, deps));
  fs.writeFileSync(baseManifestPath(repoName, opts.sha, deps), JSON.stringify(manifest, null, 2), 'utf8');
  return manifest;
}

/** Newest first (by `createdAt`). A manifest whose file is missing or corrupt is skipped. */
export function listBases(repoName: string, deps: BaseCacheDeps = {}): BaseManifest[] {
  const dir = baseRepoDir(repoName, deps);
  if (!fs.existsSync(dir)) return [];
  const shas = fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);
  const manifests: BaseManifest[] = [];
  for (const sha of shas) {
    const manifestFile = baseManifestPath(repoName, sha, deps);
    if (!fs.existsSync(manifestFile)) continue;
    try {
      manifests.push(JSON.parse(fs.readFileSync(manifestFile, 'utf8')) as BaseManifest);
    } catch {
      continue;
    }
  }
  manifests.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return manifests;
}

export function removeBase(repoName: string, sha: string, deps: BaseCacheDeps = {}): boolean {
  const dir = baseDir(repoName, sha, deps);
  if (!fs.existsSync(dir)) return false;
  fs.rmSync(dir, { recursive: true, force: true });
  return true;
}

export interface CurrentBuildFingerprint {
  indexVersion: string;
  textDecoder: string;
  fingerprints: Record<string, string>;
}

export interface BaseUsability {
  valid: boolean;
  reason?: string;
}

/**
 * Refuse a base whose `INDEX_VERSION`, ADR-0064 `text_decoder`, or any
 * specialist's parse fingerprint recorded on the base differs from the
 * running build's. A specialist absent from the base (not yet enabled when
 * it was built) does not block use.
 */
export function isBaseUsable(manifest: BaseManifest, current: CurrentBuildFingerprint): BaseUsability {
  if (manifest.indexVersion !== current.indexVersion) {
    return {
      valid: false,
      reason: `index_version ${manifest.indexVersion} != ${current.indexVersion}`,
    };
  }
  if (manifest.textDecoder !== current.textDecoder) {
    return {
      valid: false,
      reason: `text_decoder ${manifest.textDecoder} != ${current.textDecoder}`,
    };
  }
  for (const [id, fingerprint] of Object.entries(current.fingerprints)) {
    const baseFingerprint = manifest.fingerprints[id];
    if (baseFingerprint !== undefined && baseFingerprint !== fingerprint) {
      return {
        valid: false,
        reason: `parse_fingerprint:${id} ${baseFingerprint} != ${fingerprint}`,
      };
    }
  }
  return { valid: true };
}
