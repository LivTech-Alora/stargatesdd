import type { NeighborHit } from '../domain/types.js';
import type { RetrievalEngine, TelemetrySink } from '../domain/ports.js';
import { clampNeighborsHops } from '../domain/neighbors-hops.js';
import { SqliteArtifactStore } from '../infrastructure/sqlite/artifact-store.js';

export class NeighborsUseCase {
  constructor(
    private retrieval: RetrievalEngine,
    private store: SqliteArtifactStore,
    private telemetry: TelemetrySink,
  ) {}

  async execute(
    repoPath: string,
    artifactId: string,
    options: {
      limit?: number;
      relation?: string;
      direction?: 'out' | 'in' | 'both';
      hops?: number;
    } = {},
  ): Promise<{ ok: true; neighbors: NeighborHit[] }> {
    const start = Date.now();
    this.store.open(repoPath);
    const hops = clampNeighborsHops(options.hops);
    const neighbors = await this.retrieval.neighbors(repoPath, artifactId, {
      ...options,
      hops,
    });

    this.telemetry.record({
      type: 'retrieval',
      ts: new Date().toISOString(),
      repo: repoPath,
      durationMs: Date.now() - start,
      payload: { stage: 'neighbors', artifactId, count: neighbors.length, hops },
    });

    return { ok: true, neighbors };
  }
}
