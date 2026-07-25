import type { RepoDiscovery } from '../domain/ports.js';
import type { RepoDescriptor } from '../domain/types.js';

export class DiscoverUseCase {
  constructor(private discovery: RepoDiscovery) {}

  execute(workspaceRoot: string, extraRoots?: string[]): RepoDescriptor[] {
    return this.discovery.discover(workspaceRoot, extraRoots);
  }
}
