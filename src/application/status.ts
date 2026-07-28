import type { StatusReport } from '../domain/types.js';
import type { StarGateConfig } from '../domain/config.js';
import type { EmbeddingProvider, GenerationProvider, RepoDiscovery, TelemetrySink } from '../domain/ports.js';
import { readIndexJob, reconcileInterruptedJob } from '../domain/index-job.js';
import { SqliteArtifactStore } from '../infrastructure/sqlite/artifact-store.js';
import { SqliteTelemetrySink } from '../infrastructure/telemetry/telemetry-sink.js';

export class StatusUseCase {
  constructor(
    private discovery: RepoDiscovery,
    private store: SqliteArtifactStore,
    private embedder: EmbeddingProvider,
    private generator: GenerationProvider,
    private telemetry: TelemetrySink,
    private config: StarGateConfig,
  ) {}

  async execute(workspaceRoot: string, extraRoots: string[] = []): Promise<StatusReport> {
    const repos = this.discovery.discover(workspaceRoot, extraRoots);
    const repoStatuses = repos.map((r) => {
      reconcileInterruptedJob(r.path);
      const job = readIndexJob(r.path);
      const indexJob = job
        ? {
            jobId: job.jobId,
            state: job.state,
            startedAt: job.startedAt,
            updatedAt: job.updatedAt,
            finishedAt: job.finishedAt,
            filesTotal: job.filesTotal,
            filesParsed: job.filesParsed,
            error: job.error,
          }
        : undefined;

      if (!r.hasIndex) {
        return {
          path: r.path,
          specialists: r.specialists.map((s) => s.id),
          fileCount: 0,
          artifactCount: 0,
          embeddingQueue: { pending: 0, done: 0, failed: 0 },
          lexicalReady: false,
          semanticReady: false,
          indexJob,
        };
      }
      this.store.open(r.path);
      const stats = this.store.getRepoStats(r.path);
      const q = this.store.getQueueStats(r.path);
      return {
        path: r.path,
        indexVersion: this.store.getIndexVersion(r.path),
        lastIndexed: this.store.getMeta(r.path, 'last_indexed'),
        specialists: stats.specialists as ('code' | 'text')[],
        fileCount: stats.fileCount,
        artifactCount: stats.artifactCount,
        embeddingQueue: q,
        lexicalReady: stats.artifactCount > 0 || stats.fileCount > 0,
        semanticReady: q.done > 0 && q.pending === 0,
        indexJob,
      };
    });

    const [embedHealth, genHealth] = await Promise.all([
      this.embedder.healthCheck(),
      this.generator.healthCheck(),
    ]);

    const telemetryStatus =
      this.telemetry instanceof SqliteTelemetrySink ? this.telemetry.getStatus() : undefined;

    return {
      workspaceRoot,
      repos: repoStatuses,
      providers: [
        {
          name: this.embedder.name,
          available: embedHealth.available,
          model: embedHealth.model,
          error: embedHealth.error,
        },
        {
          name: this.generator.name,
          available: genHealth.available,
          model: genHealth.model,
          error: genHealth.error,
        },
      ],
      telemetry: telemetryStatus,
    };
  }
}
