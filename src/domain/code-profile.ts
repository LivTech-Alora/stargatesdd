import path from 'node:path';
import { discoveryPathKey, loadDiscoveryConfig, type DiscoveryConfigLoadResult } from './discovery-config.js';

/** Folder basenames that imply the `alora` code profile when nothing declares one. */
const ALORA_PROFILE_BASENAMES = new Set(['alora-plus']);

/**
 * Code profile for one repo (ADR-0057), resolved from location:
 * 1. `codeProfile` of the `discovery.json` unit that declares this repo
 * 2. `alora` when the repo folder is named `alora-plus`
 * 3. undefined (default languages)
 */
export function resolveRepoCodeProfile(
  repoRoot: string,
  deps: { loadDiscovery?: (cwd: string) => DiscoveryConfigLoadResult } = {},
): string | undefined {
  const load = deps.loadDiscovery ?? ((cwd: string) => loadDiscoveryConfig({ cwd }));
  const discovery = load(repoRoot);
  if (discovery.status === 'resolved') {
    const key = discoveryPathKey(repoRoot);
    const unit = discovery.config.units.find((u) => discoveryPathKey(u.path) === key);
    if (unit?.codeProfile) return unit.codeProfile;
  }
  return defaultCodeProfileForFolder(repoRoot);
}

/** Folder-name heuristic shared by `init` and the code specialist. */
export function defaultCodeProfileForFolder(repoRoot: string): string | undefined {
  const base = path.basename(path.resolve(repoRoot)).toLowerCase();
  return ALORA_PROFILE_BASENAMES.has(base) ? 'alora' : undefined;
}
