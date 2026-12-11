import fs from 'node:fs';
import path from 'node:path';
import { indexDbPath, type StarGateConfig } from '../../domain/config.js';
import {
  beginIndexJob,
  completeIndexJob,
  failIndexJob,
  updateIndexJobProgress,
  withIndexJobExclusive,
} from '../../domain/index-job.js';
import type { IndexProgress, SpecialistId } from '../../domain/types.js';
import type { Specialist, TelemetrySink } from '../../domain/ports.js';
import { isTextExcludedPath, loadTextExcludePrefixes } from '../../domain/text-exclude-config.js';
import { INDEX_VERSION, SqliteArtifactStore } from '../sqlite/artifact-store.js';
import { seedTicketIndex } from '../basecache/seed-init.js';
import { EmbeddingQueueProcessor } from './embedding-queue.js';
import type { IndexProgressReport } from './progress-log.js';
import { orderSpecialistsCheapFirst } from '../discovery/repo-discovery.js';
import {
  hashContent,
  isIgnoredDir,
  decodeText,
  TEXT_DECODER_VERSION,
  resolveRepoPath,
  toPosix,
} from '../utils.js';

/** Stored in file_state for NUL-byte skips so warm walks can short-circuit without re-reading. */
export const BINARY_FILE_SENTINEL = '__stargate_binary__';

export type WalkedFile = {
  abs: string;
  rel: string;
  hash: string;
  mtime: number;
  size: number;
};

export type WalkFilesResult = {
  files: WalkedFile[];
  walkMs: number;
  hashMs: number;
  hashedCount: number;
  skippedOversize: number;
  skippedBinary: number;
};

type FileStateRow = {
  contentHash: string;
  specialist: string;
  mtime: number;
  size: number | null;
};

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
    options: {
      full?: boolean;
      specialistIds?: string[];
      resumeEmbeddings?: boolean;
      /** ADR-0030: run target_id backfill even when no code batch was written. */
      repairTargets?: boolean;
      onProgress?: (report: IndexProgressReport) => void;
    } = {},
  ): Promise<IndexProgress> {
    const root = resolveRepoPath(repoPath);
    return withIndexJobExclusive(root, () => this.indexRepoLocked(repoPath, root, options));
  }

  private async indexRepoLocked(
    repoPath: string,
    root: string,
    options: {
      full?: boolean;
      specialistIds?: string[];
      resumeEmbeddings?: boolean;
      repairTargets?: boolean;
      onProgress?: (report: IndexProgressReport) => void;
    },
  ): Promise<IndexProgress> {
    const specialistMap = new Map(this.specialists.map((s) => [s.id, s]));
    const rawIds = options.specialistIds?.length
      ? options.specialistIds
      : this.specialists.map((s) => s.id);
    // ADR-0050: text before code/db so lexical search is usable sooner within a unit.
    const ids = orderSpecialistsCheapFirst(rawIds);
    const onProgress = options.onProgress;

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
    let walkMs = 0;
    let hashMs = 0;
    let parseMs = 0;
    let writeMs = 0;
    let backfillMs = 0;
    let hashedCount = 0;
    let skippedOversize = 0;
    let skippedBinary = 0;
    let backfillRan = false;

    try {
      // ADR-0063 Phase 3: a fresh clone with no index yet seeds from a cached
      // release base (same repo, ancestor SHA, matching INDEX_VERSION / text
      // decoder / parse fingerprints) instead of indexing cold.
      if (!options.full && !fs.existsSync(indexDbPath(root))) {
        const fingerprints: Record<string, string> = {};
        for (const id of ids) {
          const fp = specialistMap.get(id as SpecialistId)?.parseFingerprint?.(repoPath);
          if (fp !== undefined) fingerprints[id] = fp;
        }
        const seedResult = seedTicketIndex({
          repoPath,
          store: this.store,
          current: { indexVersion: INDEX_VERSION, textDecoder: TEXT_DECODER_VERSION, fingerprints },
        });
        if (seedResult.seeded) {
          onProgress?.({
            phase: 'start',
            repoPath,
            message: `seeded from base ${seedResult.baseSha} (ADR-0063, relabeled ${seedResult.rewrittenArtifacts} artifact(s))`,
          });
        }
      }

      this.store.open(repoPath);
      onProgress?.({
        phase: 'start',
        repoPath,
        message: `starting ${root} (specialists: ${ids.join(',')})`,
      });

      // ADR-0022 / ADR-0029: load excludes before walk so generated churn is not
      // hashed/stamped. Purge alone is not enough — re-stamping excluded paths
      // into file_state made the next warm treat them as dirty again (~85 WebUI).
      const textExcludePrefixes = loadTextExcludePrefixes(repoPath);
      const existing = this.store.getFileStates(root);
      const skipPath = (storedRel: string) => isTextExcludedPath(storedRel, textExcludePrefixes);
      // ADR-0064: unchanged mtime/size skips reading, so a new decoder needs one full re-hash.
      // Only files whose decoded text hashes differently become dirty and are re-parsed.
      const decoderStale = this.store.getMeta(repoPath, 'text_decoder') !== TEXT_DECODER_VERSION;
      if (decoderStale && existing.size > 0 && !options.full) {
        console.error(
          `[StarGate] text decoder changed for ${root}; re-hashing all files once (ADR-0064)`,
        );
      }
      const walkedResult = this.walkFilesWithHash(root, existing, {
        forceHash: !!options.full || decoderStale,
        skipPath,
        onProgress: onProgress
          ? (filesDone, currentPath) => {
              onProgress({
                phase: 'walk',
                repoPath,
                filesDone,
                currentPath,
                message: `walking ${currentPath} (${filesDone} files)`,
              });
            }
          : undefined,
      });
      const walked = walkedResult.files;
      walkMs = walkedResult.walkMs;
      hashMs = walkedResult.hashMs;
      hashedCount = walkedResult.hashedCount;
      skippedOversize = walkedResult.skippedOversize;
      skippedBinary = walkedResult.skippedBinary;

      progress.filesTotal = walked.length;
      updateIndexJobProgress(root, job.jobId, { filesTotal: walked.length });
      onProgress?.({
        phase: 'walk',
        repoPath,
        filesDone: walked.length,
        filesTotal: walked.length,
        message: `walk done — ${walked.length} files (hash ${hashedCount}, skip binary ${skippedBinary})`,
      });

      const dirty = options.full
        ? walked.filter((f) => f.hash !== BINARY_FILE_SENTINEL)
        : walked.filter(
            (f) =>
              f.hash !== BINARY_FILE_SENTINEL &&
              existing.get(f.rel)?.contentHash !== f.hash,
          );
      const dirtyAbs = dirty.map((f) => f.abs);
      // Stamp content-dirty paths and any path whose FS meta must be refreshed
      // (upgrade: size null / old wall-clock mtime). Otherwise warm noops never
      // persist mtime/size and keep content-hashing the whole tree.
      const toStamp = options.full
        ? walked
        : walked.filter((f) => {
            const prev = existing.get(f.rel);
            if (!prev || prev.contentHash !== f.hash) return true;
            if (prev.size == null || prev.mtime !== f.mtime || prev.size !== f.size) {
              return true;
            }
            return false;
          });

      // ADR-0008: drop index rows for files removed from disk.
      // Excluded paths are omitted from the walk, so they look "deleted" here
      // and are purged from artifacts/file_state (same as explicit exclude purge).
      const walkedSet = new Set(walked.map((f) => f.rel));
      const deletedPaths = [...existing.keys()].filter((p) => !walkedSet.has(p));
      let pathsRemoved = deletedPaths.length
        ? this.store.removeByPaths(root, deletedPaths)
        : 0;
      // Belt-and-suspenders if any excluded rows remain (e.g. prior stamp race).
      const excludedPaths = [...existing.keys()].filter(
        (p) => walkedSet.has(p) && skipPath(p),
      );
      if (excludedPaths.length) {
        pathsRemoved += this.store.removeByPaths(root, excludedPaths);
      }
      progress.filesDeleted = deletedPaths.length;
      progress.pathsRemoved = pathsRemoved;

      let artifactsWritten = 0;
      let codeWroteBatch = false;
      let dbWroteBatch = false;
      for (const id of ids) {
        const specialist = specialistMap.get(id as SpecialistId);
        if (!specialist) continue;

        // ADR-0058: content hashes do not see enricher / language changes, so a
        // changed parse fingerprint re-parses every file of this specialist.
        const fingerprintKey = `parse_fingerprint:${id}`;
        const fingerprint = specialist.parseFingerprint?.(repoPath);
        const storedFingerprint =
          fingerprint === undefined ? undefined : this.store.getMeta(repoPath, fingerprintKey);
        const settingsChanged =
          storedFingerprint !== undefined && storedFingerprint !== fingerprint;
        if (settingsChanged && !options.full) {
          console.error(
            `[StarGate] ${id} parse settings changed for ${root} ` +
              `(${storedFingerprint} → ${fingerprint}); re-parsing all files`,
          );
        }
        const fullPass = !!options.full || settingsChanged;

        if (!fullPass && dirtyAbs.length === 0) {
          if (fingerprint !== undefined && storedFingerprint === undefined) {
            this.store.setMeta(repoPath, fingerprintKey, fingerprint);
          }
          continue;
        }

        onProgress?.({
          phase: 'parse',
          repoPath,
          filesTotal: progress.filesTotal,
          filesDone: progress.filesParsed,
          specialistId: id,
          message: `parsing specialist=${id} (${dirtyAbs.length || walked.length} paths)`,
        });
        const parseStart = Date.now();
        const collected = await specialist.collect(
          repoPath,
          fullPass ? { full: true } : { changedPaths: dirtyAbs },
        );
        parseMs += Date.now() - parseStart;
        progress.filesParsed +=
          collected.textSnippets?.length ??
          new Set(collected.artifacts.map((a) => a.path)).size;
        updateIndexJobProgress(root, job.jobId, {
          filesTotal: progress.filesTotal,
          filesParsed: progress.filesParsed,
        });
        onProgress?.({
          phase: 'write',
          repoPath,
          filesTotal: progress.filesTotal,
          filesDone: progress.filesParsed,
          specialistId: id,
          message: `writing specialist=${id} (parsed ${progress.filesParsed})`,
        });
        const writeStart = Date.now();
        const { dirtyIds } = this.store.writeBatch(repoPath, collected, {
          enqueueEmbeddings: this.config.embeddings.enabled,
        });
        writeMs += Date.now() - writeStart;
        artifactsWritten += dirtyIds.length;
        if (fingerprint !== undefined) {
          if (fullPass) {
            const kept = new Set(collected.artifacts.map((a) => toPosix(a.path)));
            const pruned = this.store.pruneSourceOutside(repoPath, id, kept);
            progress.pathsRemoved += pruned;
            if (pruned > 0) codeWroteBatch ||= id === 'code';
          }
          this.store.setMeta(repoPath, fingerprintKey, fingerprint);
        }
        if (id === 'code' && (dirtyIds.length > 0 || settingsChanged)) codeWroteBatch = true;
        if (id === 'db' && dirtyIds.length > 0) dbWroteBatch = true;
      }

      // Stamp file_state (content-dirty + meta refresh) so the next run can short-circuit.
      const stampStart = Date.now();
      this.store.setFileStatesBatch(
        root,
        toStamp.map((f) => ({
          path: f.rel,
          contentHash: f.hash,
          specialist: 'index',
          mtime: f.mtime,
          size: f.size,
        })),
      );
      writeMs += Date.now() - stampStart;
      if (decoderStale) this.store.setMeta(repoPath, 'text_decoder', TEXT_DECODER_VERSION);

      this.store.ensureManifest(repoPath, ids);
      progress.artifactsWritten = artifactsWritten;

      // ADR-0027 / ADR-0030 / ADR-0035: backfill when code or db wrote, full, or explicit repair.
      const shouldBackfill =
        !!options.full || !!options.repairTargets || codeWroteBatch || dbWroteBatch;
      if (shouldBackfill) {
        onProgress?.({
          phase: 'backfill',
          repoPath,
          filesTotal: progress.filesTotal,
          filesDone: progress.filesTotal,
          message: 'backfilling edge targets',
        });
        const backfillStart = Date.now();
        this.store.backfillUnambiguousTargets(repoPath);
        backfillMs = Date.now() - backfillStart;
        backfillRan = true;
      }

      if (options.resumeEmbeddings !== false && this.config.embeddings.enabled) {
        onProgress?.({
          phase: 'embeddings',
          repoPath,
          filesTotal: progress.filesTotal,
          filesDone: progress.filesTotal,
          message: 'draining embedding queue',
        });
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
      onProgress?.({
        phase: 'done',
        repoPath,
        filesTotal: progress.filesTotal,
        filesDone: progress.filesTotal,
        message: `completed ${root} — ${artifactsWritten} artifacts, ${dirty.length} dirty (${Date.now() - start}ms)`,
      });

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
          walkMs,
          hashMs,
          parseMs,
          writeMs,
          backfillMs,
          backfillRan,
          hashedCount,
          skippedOversize,
          skippedBinary,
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

  /**
   * Walk repo for incremental dirty detection (ADR-0030).
   * Stat first; content-hash only when mtime/size missing/mismatch or forceHash (full).
   * Skips oversize and NUL-byte binaries (aligned with text specialist caps).
   * Optional skipPath: omit text-exclude paths from walked/hash/stamp (ADR-0022/0029).
   */
  walkFilesWithHash(
    root: string,
    existing: Map<string, FileStateRow> = new Map(),
    options: {
      forceHash?: boolean;
      skipPath?: (relPosix: string) => boolean;
      onProgress?: (filesDone: number, currentPath: string) => void;
    } = {},
  ): WalkFilesResult {
    const out: WalkedFile[] = [];
    let walkMs = 0;
    let hashMs = 0;
    let hashedCount = 0;
    let skippedOversize = 0;
    let skippedBinary = 0;
    const maxFileSize = this.config.indexing.maxFileSize;
    const forceHash = !!options.forceHash;
    const skipPath = options.skipPath;
    const onProgress = options.onProgress;

    const walkStart = Date.now();

    const pushFile = (abs: string, storedRel: string, stat: fs.Stats) => {
      if (stat.size > maxFileSize) {
        skippedOversize++;
        return;
      }
      if (skipPath?.(storedRel)) return;
      const mtime = Math.floor(stat.mtimeMs);
      const size = stat.size;
      const prev = existing.get(storedRel);
      const metaMatch =
        !forceHash &&
        prev != null &&
        prev.size != null &&
        prev.mtime === mtime &&
        prev.size === size;

      if (metaMatch) {
        out.push({ abs, rel: storedRel, hash: prev.contentHash, mtime, size });
        onProgress?.(out.length, storedRel);
        return;
      }

      const hashStart = Date.now();
      let content: Buffer;
      try {
        content = fs.readFileSync(abs);
      } catch {
        return;
      }
      const decoded = decodeText(content);
      if (!decoded) {
        hashMs += Date.now() - hashStart;
        skippedBinary++;
        out.push({ abs, rel: storedRel, hash: BINARY_FILE_SENTINEL, mtime, size });
        onProgress?.(out.length, storedRel);
        return;
      }
      const hash = hashContent(decoded.text);
      hashMs += Date.now() - hashStart;
      hashedCount++;
      out.push({ abs, rel: storedRel, hash, mtime, size });
      onProgress?.(out.length, storedRel);
    };

    const walkTree = (dir: string, pathFor: (abs: string) => string) => {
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
          if (skipPath) {
            const dirRel = pathFor(abs);
            if (dirRel && skipPath(dirRel)) continue;
          }
          walkTree(abs, pathFor);
        } else if (e.isFile()) {
          let stat: fs.Stats;
          try {
            stat = fs.statSync(abs);
          } catch {
            continue;
          }
          pushFile(abs, pathFor(abs), stat);
        }
      }
    };

    walkTree(root, (abs) => toPosix(path.relative(root, abs)));

    walkMs = Date.now() - walkStart - hashMs;
    if (walkMs < 0) walkMs = 0;

    return { files: out, walkMs, hashMs, hashedCount, skippedOversize, skippedBinary };
  }
}
