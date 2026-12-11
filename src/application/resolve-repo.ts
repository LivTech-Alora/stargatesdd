import fs from 'node:fs';
import path from 'node:path';
import type { RepoRequiredError } from '../domain/types.js';
import { repoName, resolveRepoPath, toPosix } from '../infrastructure/utils.js';

export type ResolveRepoResult =
  | { ok: true; repoPath: string }
  | RepoRequiredError;

/** Path-only units suffice for matching; name/hasIndex enrich error payloads when present. */
export type ResolveRepoUnit = {
  path: string;
  name?: string;
  hasIndex?: boolean;
};

function sameRepoPath(a: string, b: string): boolean {
  const left = resolveRepoPath(a);
  const right = resolveRepoPath(b);
  return process.platform === 'win32'
    ? left.toLowerCase() === right.toLowerCase()
    : left === right;
}

function pathKey(p: string): string {
  const abs = resolveRepoPath(p);
  return process.platform === 'win32' ? abs.toLowerCase() : abs;
}

/** True when `candidate` is a strict subdirectory of `unit` (not the unit itself). */
export function isNestedUnderUnit(candidate: string, unit: string): boolean {
  const child = pathKey(candidate);
  const parent = pathKey(unit);
  if (child === parent) return false;
  const prefix = parent.endsWith(path.sep) ? parent : parent + path.sep;
  return child.startsWith(prefix);
}

function isNestedUnderAnyUnit(
  candidate: string,
  discovered: readonly ResolveRepoUnit[],
): boolean {
  return discovered.some((d) => isNestedUnderUnit(candidate, d.path));
}

function isExistingDirectory(abs: string): boolean {
  try {
    return fs.statSync(abs).isDirectory();
  } catch {
    return false;
  }
}

function repoList(discovered: readonly ResolveRepoUnit[]) {
  return discovered.map((d) => ({
    path: toPosix(d.path),
    name: d.name ?? repoName(d.path),
    hasIndex: d.hasIndex ?? false,
  }));
}

/**
 * Resolve a single search repo. Never silently fans out across multiple repos.
 * - Explicit `repo` matching a discovered unit → use it
 * - Explicit absolute `repo` that exists as a directory and is not nested under a
 *   discovered unit → accept (CLI/MCP may pass a companion not in the resolved roots)
 * - Explicit `repo` nested under a discovered unit or otherwise unknown → repo_unknown
 * - Exactly one discovered repo → use it
 * - Multiple without `repo` → structured repo_required error
 */
export function resolveSearchRepo(
  discovered: readonly ResolveRepoUnit[],
  repo?: string,
): ResolveRepoResult {
  if (repo) {
    const match = discovered.find((d) => sameRepoPath(d.path, repo));
    if (match) {
      return { ok: true, repoPath: resolveRepoPath(match.path) };
    }

    const abs = resolveRepoPath(repo);
    // Accept an absolute path to an existing unit root even when not discovered
    // (e.g. CLI run outside the epic folder). Reject invented nested companions.
    if (
      path.isAbsolute(repo) &&
      isExistingDirectory(abs) &&
      !isNestedUnderAnyUnit(abs, discovered)
    ) {
      return { ok: true, repoPath: abs };
    }

    return {
      ok: false,
      error: 'repo_unknown',
      message:
        `Unknown repo "${toPosix(abs)}". Pass an exact path from stargate_discover, or an absolute path to an existing indexed unit (do not invent or nest companion roots).`,
      repos: repoList(discovered),
    };
  }

  if (discovered.length === 1) {
    return { ok: true, repoPath: resolveRepoPath(discovered[0]!.path) };
  }

  if (discovered.length === 0) {
    return {
      ok: false,
      error: 'repo_required',
      message:
        'No repositories discovered. Call stargate_discover, then pass repo explicitly or open a workspace root.',
      repos: [],
    };
  }

  return {
    ok: false,
    error: 'repo_required',
    message:
      'Multiple repositories found. Call stargate_discover for the exact paths, then pass repo explicitly — silent cross-repo fan-out is disabled.',
    repos: repoList(discovered),
  };
}
