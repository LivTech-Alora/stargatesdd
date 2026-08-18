import type { SpecialistId, StatusReport } from '../domain/types.js';
import type { RepoDiscovery, TelemetrySink } from '../domain/ports.js';
import { readIndexJob, reconcileInterruptedJob } from '../domain/index-job.js';
import {
  readActiveContext,
  resolveActiveContextPath,
  summarizeActiveContext,
} from '../domain/active-context.js';
import { SqliteArtifactStore } from '../infrastructure/sqlite/artifact-store.js';
import { SqliteTelemetrySink } from '../infrastructure/telemetry/telemetry-sink.js';

const SQLITE_LOCK_HINT =
  'Another process holds the SQLite index open (often a second MCP host). ' +
  'Close duplicate StarGate MCP sessions, then retry index.';

/** Operator hint when `indexJob.error` looks like SQLite lock contention. */
export function hintForIndexJobError(error: string | undefined): string | undefined {
  if (!error) return undefined;
  const lower = error.toLowerCase();
  if (
    lower.includes('database is locked') ||
    lower.includes('database table is locked') ||
    lower.includes('sqlite_busy') ||
    lower.includes('sqlite_locked')
  ) {
    return SQLITE_LOCK_HINT;
  }
  return undefined;
}

/**
 * Lexical product-cut status: index readiness + durable job (ADR-0020).
 * Does not probe Ollama/messIA or expose embedding-queue / semanticReady (DEFER).
 */
export class StatusUseCase {
  constructor(
    private discovery: RepoDiscovery,
    private store: SqliteArtifactStore,
    private telemetry: TelemetrySink,
  ) {}

  async execute(
    workspaceRoot: string,
    extraRoots: string[] = [],
    options: { skipNestedGit?: boolean } = {},
  ): Promise<StatusReport> {
    const repos = this.discovery.discover(workspaceRoot, extraRoots, options);
    const repoStatuses = repos.map((r) => {
      reconcileInterruptedJob(r.path);
      const job = readIndexJob(r.path);
      const hint = hintForIndexJobError(job?.error);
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
            ...(hint ? { hint } : {}),
          }
        : undefined;

      if (!r.hasIndex) {
        return {
          path: r.path,
          specialists: r.specialists.map((s) => s.id),
          fileCount: 0,
          artifactCount: 0,
          lexicalReady: false,
          ...(r.mounts?.length ? { mounts: r.mounts } : {}),
          indexJob,
        };
      }
      this.store.open(r.path);
      const stats = this.store.getRepoStats(r.path);
      return {
        path: r.path,
        indexVersion: this.store.getIndexVersion(r.path),
        lastIndexed: this.store.getMeta(r.path, 'last_indexed'),
        specialists: stats.specialists as SpecialistId[],
        fileCount: stats.fileCount,
        artifactCount: stats.artifactCount,
        lexicalReady: stats.artifactCount > 0 || stats.fileCount > 0,
        ...(r.mounts?.length ? { mounts: r.mounts } : {}),
        indexJob,
      };
    });

    const telemetryStatus =
      this.telemetry instanceof SqliteTelemetrySink ? this.telemetry.getStatus() : undefined;

    const activeContextPath = resolveActiveContextPath();
    const activeContext = summarizeActiveContext(
      readActiveContext(activeContextPath),
      activeContextPath,
    );

    return {
      workspaceRoot,
      repos: repoStatuses,
      ...(activeContext ? { activeContext } : {}),
      telemetry: telemetryStatus,
    };
  }
}
