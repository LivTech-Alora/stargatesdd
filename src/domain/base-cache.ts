import os from 'node:os';
import path from 'node:path';
import { STARGATE_HOME_DIR } from './plugin-selection.js';

/**
 * ADR-0063 Phase 2: cache of per-release base indexes under
 * `~/.stargate/base-index/<repo>/<sha>/`, so a new ticket clone of the same
 * repo can seed from one instead of indexing cold (Phase 3).
 */
export const BASE_CACHE_DIR = 'base-index';
export const BASE_INDEX_FILE = 'index.sqlite';
export const BASE_MANIFEST_FILE = 'base-manifest.json';

export interface BaseCacheDeps {
  homedir?: () => string;
}

export interface BaseManifest {
  /** Cache key — the repo identity the base was built for, not necessarily the folder name. */
  repoName: string;
  /** Release SHA the base was built at. */
  sha: string;
  /** Folder name baked into each code artifact body when the base was built (ADR-0063 decision 3). */
  sourceFolderName: string;
  indexVersion: string;
  /** ADR-0064 `meta.text_decoder` of the running build that made this base. */
  textDecoder: string;
  /** Per-specialist `parse_fingerprint:<id>` recorded when the base was made. */
  fingerprints: Record<string, string>;
  createdAt: string;
}

export function baseCacheRoot(deps: BaseCacheDeps = {}): string {
  return path.join((deps.homedir ?? os.homedir)(), STARGATE_HOME_DIR, BASE_CACHE_DIR);
}

export function baseRepoDir(repoName: string, deps: BaseCacheDeps = {}): string {
  return path.join(baseCacheRoot(deps), repoName);
}

export function baseDir(repoName: string, sha: string, deps: BaseCacheDeps = {}): string {
  return path.join(baseRepoDir(repoName, deps), sha);
}

export function baseIndexPath(repoName: string, sha: string, deps: BaseCacheDeps = {}): string {
  return path.join(baseDir(repoName, sha, deps), BASE_INDEX_FILE);
}

export function baseManifestPath(repoName: string, sha: string, deps: BaseCacheDeps = {}): string {
  return path.join(baseDir(repoName, sha, deps), BASE_MANIFEST_FILE);
}
