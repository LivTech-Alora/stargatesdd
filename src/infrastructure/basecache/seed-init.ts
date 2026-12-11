/**
 * ADR-0063 Phase 3: seed a ticket clone's index from a cached release base
 * instead of indexing cold. Copies `index.sqlite` only (never `manifest.json`
 * — it stores the source clone's absolute path, decision 2), then rewrites
 * the repo-folder-name label baked into each code artifact body to this
 * clone's own folder name (decision 3). The caller still runs an incremental
 * index afterward; this only seeds the starting point.
 *
 * Base lookup (resolved assumption, ADR "Pending decisions and gaps" — init
 * finds the base by merge base, not by branch name or an explicit flag):
 * a cached base is eligible for `repoPath` when its recorded SHA is an
 * ancestor of `repoPath`'s HEAD, i.e. `git merge-base HEAD <sha> === <sha>`.
 * This is what decision 2's own wording ("whose merge base is a cached SHA")
 * already assumes.
 */
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { indexDbPath, indexDirForRepo } from '../../domain/config.js';
import { ensureIndexDir } from '../../domain/index-dir.js';
import { baseIndexPath, type BaseCacheDeps, type BaseManifest } from '../../domain/base-cache.js';
import { shortRepoName } from '../indexing/embedding-text.js';
import type { SqliteArtifactStore } from '../sqlite/artifact-store.js';
import { isBaseUsable, listBases, type CurrentBuildFingerprint } from './base-cache-store.js';

export interface SeedGitDeps {
  /** Merge-base SHA of HEAD and `candidateSha` in `repoPath`, or undefined if not resolvable. */
  mergeBase?: (repoPath: string, candidateSha: string) => string | undefined;
}

function defaultMergeBase(repoPath: string, candidateSha: string): string | undefined {
  try {
    const out = execFileSync('git', ['merge-base', 'HEAD', candidateSha], {
      cwd: repoPath,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const sha = out.trim();
    return sha || undefined;
  } catch {
    return undefined;
  }
}

/** Newest usable, merge-base-eligible cached base for `repoName`, or undefined. */
export function findUsableBase(
  repoPath: string,
  repoName: string,
  current: CurrentBuildFingerprint,
  deps: BaseCacheDeps & SeedGitDeps = {},
): BaseManifest | undefined {
  const mergeBase = deps.mergeBase ?? defaultMergeBase;
  for (const manifest of listBases(repoName, deps)) {
    if (!isBaseUsable(manifest, current).valid) continue;
    if (mergeBase(repoPath, manifest.sha) === manifest.sha) return manifest;
  }
  return undefined;
}

export interface SeedOptions {
  repoPath: string;
  /** Cache key to look up; defaults to the clone's own folder name. */
  repoName?: string;
  /** Store used to rewrite the repo label after the copy. */
  store: SqliteArtifactStore;
  current: CurrentBuildFingerprint;
}

export interface SeedResult {
  seeded: boolean;
  reason?: string;
  baseSha?: string;
  rewrittenArtifacts?: number;
}

export function seedTicketIndex(opts: SeedOptions, deps: BaseCacheDeps & SeedGitDeps = {}): SeedResult {
  const repoName = opts.repoName ?? shortRepoName(opts.repoPath);
  const destIndex = indexDbPath(opts.repoPath);
  if (fs.existsSync(destIndex)) {
    return { seeded: false, reason: `index already exists at ${destIndex.replace(/\\/g, '/')}` };
  }

  const found = findUsableBase(opts.repoPath, repoName, opts.current, deps);
  if (!found) return { seeded: false, reason: 'no usable cached base for this repo and HEAD' };

  ensureIndexDir(indexDirForRepo(opts.repoPath));
  fs.copyFileSync(baseIndexPath(repoName, found.sha, deps), destIndex);

  const newLabel = shortRepoName(opts.repoPath);
  let rewrittenArtifacts = 0;
  if (newLabel !== found.sourceFolderName) {
    opts.store.open(opts.repoPath);
    rewrittenArtifacts = opts.store.rewriteCodeRepoLabel(opts.repoPath, found.sourceFolderName, newLabel);
  }

  return { seeded: true, baseSha: found.sha, rewrittenArtifacts };
}
