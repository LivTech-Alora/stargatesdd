import type { NeighborHit } from '../domain/types.js';
import type { RetrievalEngine, TelemetrySink } from '../domain/ports.js';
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
    } = {},
  ): Promise<{ ok: true; neighbors: NeighborHit[] }> {
    const start = Date.now();
    this.store.open(repoPath);
    const neighbors = await this.retrieval.neighbors(repoPath, artifactId, options);

    this.telemetry.record({
      type: 'retrieval',
      ts: new Date().toISOString(),
      repo: repoPath,
      durationMs: Date.now() - start,
      payload: { stage: 'neighbors', artifactId, count: neighbors.length },
    });

    return { ok: true, neighbors };
  }
}
