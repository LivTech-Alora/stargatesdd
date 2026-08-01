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
 * - Explicit `repo` not in discovered units → repo_unknown (do not open a phantom path)
 * - Exactly one discovered repo → use it
 * - Multiple without `repo` → structured repo_required error
 */
export function resolveSearchRepo(
  discovered: readonly ResolveRepoUnit[],
  repo?: string,
): ResolveRepoResult {
  if (repo) {
    const match = discovered.find((d) => sameRepoPath(d.path, repo));
    if (!match) {
      return {
        ok: false,
        error: 'repo_unknown',
        message:
          `Unknown repo "${toPosix(resolveRepoPath(repo))}". Pass an exact path from stargate_discover (do not invent or nest companion roots).`,
        repos: repoList(discovered),
      };
    }
    return { ok: true, repoPath: resolveRepoPath(match.path) };
  }

  if (discovered.length === 1) {
    return { ok: true, repoPath: resolveRepoPath(discovered[0]!.path) };
  }

  if (discovered.length === 0) {
    return {
      ok: false,
      error: 'repo_required',
      message: 'No repositories discovered. Pass repo explicitly or open a workspace root.',
      repos: [],
    };
  }

  return {
    ok: false,
    error: 'repo_required',
    message:
      'Multiple repositories found. Pass repo explicitly — silent cross-repo fan-out is disabled.',
    repos: repoList(discovered),
  };
}
