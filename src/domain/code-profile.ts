import { discoveryPathKey, loadDiscoveryConfig, type DiscoveryConfigLoadResult } from './discovery-config.js';

/**
 * Code profile for one repo (ADR-0057, ADR-0058), resolved from location:
 * 1. `codeProfile` of the `discovery.json` unit that declares this repo
 * 2. the folder-name hint of an enabled plugin (`folderProfile`)
 * 3. undefined (default languages)
 */
export function resolveRepoCodeProfile(
  repoRoot: string,
  deps: {
    loadDiscovery?: (cwd: string) => DiscoveryConfigLoadResult;
    folderProfile?: (repoRoot: string) => string | undefined;
  } = {},
): string | undefined {
  const load = deps.loadDiscovery ?? ((cwd: string) => loadDiscoveryConfig({ cwd }));
  const discovery = load(repoRoot);
  if (discovery.status === 'resolved') {
    const key = discoveryPathKey(repoRoot);
    const unit = discovery.config.units.find((u) => discoveryPathKey(u.path) === key);
    if (unit?.codeProfile) return unit.codeProfile;
  }
  return deps.folderProfile?.(repoRoot);
}
