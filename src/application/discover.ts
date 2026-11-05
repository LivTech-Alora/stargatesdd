import type { DiscoverOptions, RepoDiscovery } from '../domain/ports.js';
import type { RepoDescriptor } from '../domain/types.js';

export class DiscoverUseCase {
  constructor(private discovery: RepoDiscovery) {}

  execute(
    workspaceRoot: string,
    extraRoots?: string[],
    options?: DiscoverOptions,
  ): RepoDescriptor[] {
    return this.discovery.discover(workspaceRoot, extraRoots, options);
  }
}
