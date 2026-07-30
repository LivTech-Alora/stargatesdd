import fs from 'node:fs';
import path from 'node:path';
import type { StarGateConfig } from '../../domain/config.js';
import {
  beginIndexJob,
  completeIndexJob,
  failIndexJob,
  updateIndexJobProgress,
  withIndexJobExclusive,
} from '../../domain/index-job.js';
import type { IndexProgress } from '../../domain/types.js';
import type { Specialist, TelemetrySink } from '../../domain/ports.js';
import { isTextExcludedPath, loadTextExcludePrefixes } from '../../domain/text-exclude-config.js';
import { SqliteArtifactStore } from '../sqlite/artifact-store.js';
import { EmbeddingQueueProcessor } from './embedding-queue.js';
import { hashContent, isIgnoredDir, resolveRepoPath, toPosix } from '../utils.js';

export class IndexOrchestrator {
  private progress = new Map<string, IndexProgress>();

  constructor(
    private store: SqliteArtifactStore,
    private specialists: Specialist[],
    private embeddingQueue: EmbeddingQueueProcessor,
    private config: StarGateConfig,
    private telemetry: TelemetrySink,
  ) {}

  getProgress(repoPath: string): IndexProgress | undefined {
    return this.progress.get(repoPath);
  }

  async indexRepo(
    repoPath: string,
    options: { full?: boolean; specialistIds?: string[]; resumeEmbeddings?: boolean } = {},
  ): Promise<IndexProgress> {
    const root = resolveRepoPath(repoPath);
    return withIndexJobExclusive(root, () => this.indexRepoLocked(repoPath, root, options));
  }

  private async indexRepoLocked(
    repoPath: string,
    root: string,
    options: { full?: boolean; specialistIds?: string[]; resumeEmbeddings?: boolean },
  ): Promise<IndexProgress> {
    const specialistMap = new Map(this.specialists.map((s) => [s.id, s]));
    const ids = options.specialistIds?.length
      ? options.specialistIds
      : this.specialists.map((s) => s.id);

    const job = beginIndexJob(root, {
      specialistIds: ids,
      full: options.full,
    });
    const batchId = job.jobId;

    const progress: IndexProgress = {
      repoPath,
      batchId,
      filesTotal: 0,
      filesParsed: 0,
      artifactsWritten: 0,
      filesDeleted: 0,
      pathsRemoved: 0,
      embeddingsPending: 0,
      embeddingsDone: 0,
      embeddingsFailed: 0,
      status: 'running',
    };
    this.progress.set(repoPath, progress);

    const start = Date.now();
    try {
      this.store.open(repoPath);

      // Real incremental: walk → content hash → only re-parse dirty files → batch commit
      const walked = this.walkFilesWithHash(root);
      progress.filesTotal = walked.length;
      updateIndexJobProgress(root, job.jobId, { filesTotal: walked.length });
      const existing = this.store.getFileStates(root);

      const textExcludePrefixes = loadTextExcludePrefixes(repoPath);
      const dirty = options.full
        ? walked
        : walked.filter((f) => existing.get(f.rel)?.contentHash !== f.hash);
      const dirtyAbs = dirty.map((f) => f.abs);

      // ADR-0008: drop index rows for files removed from disk
      const walkedSet = new Set(walked.map((f) => f.rel));
      const deletedPaths = [...existing.keys()].filter((p) => !walkedSet.has(p));
      let pathsRemoved = deletedPaths.length
        ? this.store.removeByPaths(root, deletedPaths)
        : 0;
      const excludedPaths = [...existing.keys()].filter((p) =>
        isTextExcludedPath(p, textExcludePrefixes),
      );
      if (excludedPaths.length) {
        pathsRemoved += this.store.removeByPaths(root, excludedPaths);
      }
      progress.filesDeleted = deletedPaths.length;
      progress.pathsRemoved = pathsRemoved;

      let artifactsWritten = 0;
      for (const id of ids) {
        const specialist = specialistMap.get(id as 'code' | 'text');
        if (!specialist) continue;

        if (!options.full && dirtyAbs.length === 0) {
          continue;
        }

        const collected = await specialist.collect(
          repoPath,
          options.full ? { full: true } : { changedPaths: dirtyAbs },
        );
        progress.filesParsed +=
          collected.textSnippets?.length ??
          new Set(collected.artifacts.map((a) => a.path)).size;
        updateIndexJobProgress(root, job.jobId, {
          filesTotal: progress.filesTotal,
          filesParsed: progress.filesParsed,
        });
        const { dirtyIds } = this.store.writeBatch(repoPath, collected, {
          enqueueEmbeddings: this.config.embeddings.enabled,
        });
        artifactsWritten += dirtyIds.length;
      }

      // Stamp file_state for dirty (or all on full) so the next run can skip unchanged files.
      for (const f of dirty) {
        this.store.setFileState(root, f.rel, f.hash, 'index');
      }

      this.store.ensureManifest(repoPath, ids);
      progress.artifactsWritten = artifactsWritten;

      // ADR-0027: repair dangling edges even when incremental skipped writeBatch.
      this.store.backfillUnambiguousTargets(repoPath);

      if (options.resumeEmbeddings !== false && this.config.embeddings.enabled) {
        const emb = await this.embeddingQueue.drain(repoPath);
        progress.embeddingsDone = emb.done;
        progress.embeddingsFailed = emb.failed;
        progress.embeddingsPending = emb.pending;
      } else {
        const q = this.store.getQueueStats(repoPath);
        progress.embeddingsPending = q.pending;
        progress.embeddingsDone = q.done;
        progress.embeddingsFailed = q.failed;
      }

      progress.status = 'completed';
      this.progress.set(repoPath, progress);
      completeIndexJob(root, job.jobId);

      this.telemetry.record({
        type: 'index_run',
        ts: new Date().toISOString(),
        repo: repoPath,
        durationMs: Date.now() - start,
        payload: {
          batchId,
          artifactsWritten,
          filesTotal: progress.filesTotal,
          dirtyFiles: dirty.length,
          filesDeleted: progress.filesDeleted,
          pathsRemoved: progress.pathsRemoved,
          embeddingsPending: progress.embeddingsPending,
          embeddingsDone: progress.embeddingsDone,
          embeddingsFailed: progress.embeddingsFailed,
        },
      });

      return progress;
    } catch (err) {
      progress.status = 'failed';
      this.progress.set(repoPath, progress);
      failIndexJob(root, job.jobId, err instanceof Error ? err.message : String(err));
      throw err;
    }
  }

  /** Walk repo and compute content hashes for incremental dirty detection. */
  walkFilesWithHash(root: string): Array<{ abs: string; rel: string; hash: string }> {
    const out: Array<{ abs: string; rel: string; hash: string }> = [];
    const walk = (dir: string) => {
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entries) {
        const abs = path.join(dir, e.name);
        if (e.isDirectory()) {
          if (isIgnoredDir(e.name, this.config.indexing.ignoreDirs)) continue;
          walk(abs);
        } else if (e.isFile()) {
          try {
            const content = fs.readFileSync(abs);
            const rel = toPosix(path.relative(root, abs));
            out.push({ abs, rel, hash: hashContent(content.toString('utf8')) });
          } catch {
            // skip unreadable
          }
        }
      }
    };
    walk(root);
    return out;
  }
}

