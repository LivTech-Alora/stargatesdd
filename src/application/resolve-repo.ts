import type { RepoDescriptor, RepoRequiredError } from '../domain/types.js';
import { resolveRepoPath, toPosix } from '../infrastructure/utils.js';

export type ResolveRepoResult =
  | { ok: true; repoPath: string }
  | RepoRequiredError;

/**
 * Resolve a single search repo. Never silently fans out across multiple repos.
 * - Explicit `repo` → use it
 * - Exactly one discovered repo → use it
 * - Multiple without `repo` → structured repo_required error
 */
export function resolveSearchRepo(
  discovered: RepoDescriptor[],
  repo?: string,
): ResolveRepoResult {
  if (repo) {
    const target = resolveRepoPath(repo);
    const match = discovered.find((d) => resolveRepoPath(d.path) === target);
    return { ok: true, repoPath: match ? resolveRepoPath(match.path) : target };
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
    repos: discovered.map((d) => ({
      path: toPosix(d.path),
      name: d.name,
      hasIndex: d.hasIndex,
    })),
  };
}
