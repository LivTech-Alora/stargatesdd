import type { IndexProgress, SpecialistId } from '../domain/types.js';
import type { RepoDiscovery } from '../domain/ports.js';
import { needsIndexResume, readIndexJob } from '../domain/index-job.js';
import { findMountOwner } from '../domain/mounts-config.js';
import { defaultIndexSpecialistIds } from '../infrastructure/discovery/repo-discovery.js';
import { IndexOrchestrator } from '../infrastructure/indexing/index-orchestrator.js';
import type { IndexProgressReport } from '../infrastructure/indexing/progress-log.js';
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
      /** ADR-0030: force edge target_id backfill without dirty code writes. */
      repairTargets?: boolean;
      onProgress?: (report: IndexProgressReport) => void;
    } = {},
  ): Promise<IndexProgress[]> {
    const discovered = this.discovery.discover(workspaceRoot, options.extraRoots ?? []);
    const repos = options.repos?.length
      ? options.repos
      : discovered.map((r) => r.path);

    const byPath = new Map(
      discovered.map((r) => [resolveRepoPath(r.path).toLowerCase(), r] as const),
    );

    // Ownership: search parents = discovered units + workspace root + STARGATE_WORKSPACE_ROOT.
    const ownershipParents = [
      ...discovered.map((r) => r.path),
      workspaceRoot,
      ...(process.env.STARGATE_WORKSPACE_ROOT ? [process.env.STARGATE_WORKSPACE_ROOT] : []),
    ];

    const results: IndexProgress[] = [];
    for (const repo of repos) {
      const owner = findMountOwner(repo, ownershipParents);
      if (owner) {
        console.warn(
          `[StarGate] Skipping index of ${resolveRepoPath(repo)}: mounted as '${owner.mountId}' by ${owner.parentRepo}. Index the parent instead.`,
        );
        continue;
      }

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
          repairTargets: options.repairTargets,
          onProgress: options.onProgress,
        }),
      );
    }
    return results;
  }

  /**
   * Resume interrupted lexical index jobs (ADR-0020 Phase 2).
   * Embedding drain is intentionally off (`resumeEmbeddings: false`).
   */
  async resumeInterrupted(
    workspaceRoot: string,
    options: {
      repos?: string[];
      extraRoots?: string[];
      onProgress?: (report: IndexProgressReport) => void;
    } = {},
  ): Promise<IndexProgress[]> {
    const discovered = this.discovery.discover(workspaceRoot, options.extraRoots ?? []);
    const filter = options.repos?.length
      ? new Set(options.repos.map((r) => resolveRepoPath(r).toLowerCase()))
      : null;

    const results: IndexProgress[] = [];
    for (const desc of discovered) {
      const key = resolveRepoPath(desc.path).toLowerCase();
      if (filter && !filter.has(key)) continue;
      if (!needsIndexResume(desc.path)) continue;

      const job = readIndexJob(desc.path);
      const fromJob = job?.specialistIds?.filter(Boolean) as SpecialistId[] | undefined;
      const specialistIds =
        fromJob && fromJob.length > 0 ? fromJob : defaultIndexSpecialistIds(desc);

      results.push(
        await this.orchestrator.indexRepo(desc.path, {
          full: job?.full,
          specialistIds,
          resumeEmbeddings: false,
          onProgress: options.onProgress,
        }),
      );
    }
    return results;
  }
}
