import type { IndexProgress } from '../domain/types.js';
import type { RepoDiscovery } from '../domain/ports.js';
import { IndexOrchestrator } from '../infrastructure/indexing/index-orchestrator.js';

export class IndexUseCase {
  constructor(
    private orchestrator: IndexOrchestrator,
    private discovery: RepoDiscovery,
  ) {}

  async execute(
    workspaceRoot: string,
    options: {
      repos?: string[];
      /** Sibling roots when MCP/tool resolution yields multiple units (ADR-0016). */
      extraRoots?: string[];
      full?: boolean;
      resumeEmbeddings?: boolean;
      specialistIds?: string[];
    } = {},
  ): Promise<IndexProgress[]> {
    const repos = options.repos?.length
      ? options.repos
      : this.discovery.discover(workspaceRoot, options.extraRoots).map((r) => r.path);

    const results: IndexProgress[] = [];
    for (const repo of repos) {
      results.push(
        await this.orchestrator.indexRepo(repo, {
          full: options.full,
          resumeEmbeddings: options.resumeEmbeddings,
          specialistIds: options.specialistIds,
        }),
      );
    }
    return results;
  }
}
