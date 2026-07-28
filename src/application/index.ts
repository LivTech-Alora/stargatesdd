import type { IndexProgress, SpecialistId } from '../domain/types.js';
import type { RepoDiscovery } from '../domain/ports.js';
import { defaultIndexSpecialistIds } from '../infrastructure/discovery/repo-discovery.js';
import { IndexOrchestrator } from '../infrastructure/indexing/index-orchestrator.js';
import { resolveRepoPath } from '../infrastructure/utils.js';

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
    const discovered = this.discovery.discover(workspaceRoot, options.extraRoots ?? []);
    const repos = options.repos?.length
      ? options.repos
      : discovered.map((r) => r.path);

    const byPath = new Map(
      discovered.map((r) => [resolveRepoPath(r.path).toLowerCase(), r] as const),
    );

    const results: IndexProgress[] = [];
    for (const repo of repos) {
      let specialistIds = options.specialistIds as SpecialistId[] | undefined;
      if (!specialistIds?.length) {
        const key = resolveRepoPath(repo).toLowerCase();
        const desc = byPath.get(key) ?? this.discovery.discover(repo)[0];
        specialistIds = desc ? defaultIndexSpecialistIds(desc) : ['text'];
      }
      results.push(
        await this.orchestrator.indexRepo(repo, {
          full: options.full,
          resumeEmbeddings: options.resumeEmbeddings,
          specialistIds,
        }),
      );
    }
    return results;
  }
}
