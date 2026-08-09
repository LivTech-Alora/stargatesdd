import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { z } from 'zod';
import { indexDirForRepo, indexJobLockPath, indexJobPath } from './config.js';

/** Durable index job states (ADR-0020 Phase 1). */
export type IndexJobState = 'running' | 'interrupted' | 'completed' | 'failed';

export const IndexJobRecordSchema = z.object({
  jobId: z.string().min(1),
  state: z.enum(['running', 'interrupted', 'completed', 'failed']),
  startedAt: z.string().min(1),
  updatedAt: z.string().min(1),
  finishedAt: z.string().optional(),
  pid: z.number().int().positive().optional(),
  specialistIds: z.array(z.string()).optional(),
  full: z.boolean().optional(),
  error: z.string().optional(),
  filesTotal: z.number().int().nonnegative().optional(),
  filesParsed: z.number().int().nonnegative().optional(),
});

export type IndexJobRecord = z.infer<typeof IndexJobRecordSchema>;

const LockFileSchema = z.object({
  jobId: z.string().min(1),
  pid: z.number().int().positive(),
  acquiredAt: z.string().min(1),
});

type LockFile = z.infer<typeof LockFileSchema>;

export class IndexJobBusyError extends Error {
  readonly code = 'index_job_busy';

  constructor(
    message: string,
    readonly existing: IndexJobRecord | null,
  ) {
    super(message);
    this.name = 'IndexJobBusyError';
  }
}

function nowIso(): string {
  return new Date().toISOString();
}

function ensureIndexDir(repoPath: string): void {
  const dir = indexDirForRepo(repoPath);
  fs.mkdirSync(dir, { recursive: true });
}

/** True when `pid` is still alive in this OS (best-effort). */
export function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    // EPERM: process exists but we cannot signal it.
    return code === 'EPERM';
  }
}

export function readIndexJob(repoPath: string): IndexJobRecord | null {
  const filePath = indexJobPath(repoPath);
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '')) as unknown;
    const parsed = IndexJobRecordSchema.safeParse(raw);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function writeIndexJob(repoPath: string, record: IndexJobRecord): void {
  ensureIndexDir(repoPath);
  const tmp = `${indexJobPath(repoPath)}.tmp`;
  const payload = `${JSON.stringify(record, null, 2)}\n`;
  fs.writeFileSync(tmp, payload, 'utf8');
  fs.renameSync(tmp, indexJobPath(repoPath));
}

function readLock(repoPath: string): LockFile | null {
  const lockPath = indexJobLockPath(repoPath);
  try {
    if (!fs.existsSync(lockPath)) return null;
    const raw = JSON.parse(fs.readFileSync(lockPath, 'utf8').replace(/^\uFEFF/, '')) as unknown;
    const parsed = LockFileSchema.safeParse(raw);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function releaseLock(repoPath: string): void {
  const lockPath = indexJobLockPath(repoPath);
  try {
    if (fs.existsSync(lockPath)) fs.unlinkSync(lockPath);
  } catch {
    // best-effort
  }
}

/**
 * If a lock exists but its PID is dead (or lock is corrupt), mark the job
 * interrupted and clear the stale lock. Returns the interrupted record when
 * a stale running job was reconciled.
 *
 * Orphan reclaim: when the durable job is already `completed` or `failed`,
 * clear any leftover lock even if the lock PID is still alive (long-lived MCP).
 * Never rewrite a terminal job to `interrupted`.
 */
export function reconcileInterruptedJob(repoPath: string): IndexJobRecord | null {
  const lock = readLock(repoPath);
  if (!lock) {
    const job = readIndexJob(repoPath);
    if (job?.state === 'running') {
      const interrupted: IndexJobRecord = {
        ...job,
        state: 'interrupted',
        updatedAt: nowIso(),
        finishedAt: nowIso(),
      };
      writeIndexJob(repoPath, interrupted);
      return interrupted;
    }
    return null;
  }

  const job = readIndexJob(repoPath);
  // Terminal durable job + leftover lock (same or different jobId) → reclaim.
  // Alive MCP PID must not block reclaim when the job already finished.
  if (job?.state === 'completed' || job?.state === 'failed') {
    releaseLock(repoPath);
    return null;
  }

  if (isProcessAlive(lock.pid)) return null;

  const interrupted: IndexJobRecord = job
    ? {
        ...job,
        state: 'interrupted',
        updatedAt: nowIso(),
        finishedAt: nowIso(),
      }
    : {
        jobId: lock.jobId,
        state: 'interrupted',
        startedAt: lock.acquiredAt,
        updatedAt: nowIso(),
        finishedAt: nowIso(),
        pid: lock.pid,
      };
  writeIndexJob(repoPath, interrupted);
  releaseLock(repoPath);
  return interrupted;
}

export interface BeginIndexJobOptions {
  specialistIds?: string[];
  full?: boolean;
  /** Override PID (tests). Defaults to `process.pid`. */
  pid?: number;
  /** Override job id (tests). */
  jobId?: string;
}

/**
 * Acquire the single-writer lock and persist a `running` job record.
 * Throws {@link IndexJobBusyError} when another live process holds the lock.
 */
export function beginIndexJob(
  repoPath: string,
  options: BeginIndexJobOptions = {},
): IndexJobRecord {
  reconcileInterruptedJob(repoPath);

  const lockPath = indexJobLockPath(repoPath);
  const existingLock = readLock(repoPath);
  if (existingLock && isProcessAlive(existingLock.pid)) {
    const existingJob = readIndexJob(repoPath);
    if (existingJob?.state === 'completed' || existingJob?.state === 'failed') {
      // Defense: reconcile should have cleared this; reclaim if unlink was silent-fail.
      releaseLock(repoPath);
    } else {
      throw new IndexJobBusyError(
        `Index job already running for repo (pid ${existingLock.pid}, job ${existingLock.jobId})`,
        existingJob,
      );
    }
  }
  if (existingLock && fs.existsSync(lockPath)) {
    // Stale lock that reconcile missed — clear and continue.
    releaseLock(repoPath);
  }

  ensureIndexDir(repoPath);
  const jobId = options.jobId ?? randomUUID();
  const pid = options.pid ?? process.pid;
  const startedAt = nowIso();
  const lock: LockFile = { jobId, pid, acquiredAt: startedAt };

  try {
    fs.writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`, {
      encoding: 'utf8',
      flag: 'wx',
    });
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'EEXIST') {
      const again = readLock(repoPath);
      if (again && isProcessAlive(again.pid)) {
        const againJob = readIndexJob(repoPath);
        if (againJob?.state === 'completed' || againJob?.state === 'failed') {
          releaseLock(repoPath);
        } else {
          throw new IndexJobBusyError(
            `Index job already running for repo (pid ${again.pid}, job ${again.jobId})`,
            againJob,
          );
        }
      } else {
        // Race: stale lock appeared — reclaim once.
        releaseLock(repoPath);
      }
      try {
        fs.writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`, {
          encoding: 'utf8',
          flag: 'wx',
        });
      } catch {
        throw new IndexJobBusyError(
          'Index job lock contended; retry later',
          readIndexJob(repoPath),
        );
      }
    } else {
      throw err;
    }
  }

  const record: IndexJobRecord = {
    jobId,
    state: 'running',
    startedAt,
    updatedAt: startedAt,
    pid,
    specialistIds: options.specialistIds,
    full: options.full,
  };
  try {
    writeIndexJob(repoPath, record);
  } catch (err) {
    // Lock was acquired (`wx` succeeded) — do not leave an orphan lock.
    releaseLock(repoPath);
    throw err;
  }
  return record;
}

export function updateIndexJobProgress(
  repoPath: string,
  jobId: string,
  patch: { filesTotal?: number; filesParsed?: number },
): IndexJobRecord | null {
  const current = readIndexJob(repoPath);
  if (!current || current.jobId !== jobId || current.state !== 'running') return current;
  const next: IndexJobRecord = {
    ...current,
    ...patch,
    updatedAt: nowIso(),
  };
  writeIndexJob(repoPath, next);
  return next;
}

function finishJob(
  repoPath: string,
  jobId: string,
  state: 'completed' | 'failed',
  error?: string,
): IndexJobRecord | null {
  const current = readIndexJob(repoPath);
  if (!current || current.jobId !== jobId) {
    releaseLock(repoPath);
    return current;
  }
  const finishedAt = nowIso();
  const next: IndexJobRecord = {
    ...current,
    state,
    updatedAt: finishedAt,
    finishedAt,
    error: state === 'failed' ? (error ?? 'index failed') : undefined,
  };
  writeIndexJob(repoPath, next);
  releaseLock(repoPath);
  return next;
}

export function completeIndexJob(repoPath: string, jobId: string): IndexJobRecord | null {
  return finishJob(repoPath, jobId, 'completed');
}

export function failIndexJob(
  repoPath: string,
  jobId: string,
  error: string,
): IndexJobRecord | null {
  return finishJob(repoPath, jobId, 'failed', error);
}

/** True when the durable record needs resume (Phase 2+). */
export function needsIndexResume(repoPath: string): boolean {
  reconcileInterruptedJob(repoPath);
  const job = readIndexJob(repoPath);
  return job?.state === 'interrupted';
}

function repoKey(repoPath: string): string {
  return repoPath.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

/** In-process queue: serialize index jobs for the same repo (ADR-0020 — queue vs reject). */
const inProcessChains = new Map<string, Promise<unknown>>();

/**
 * Run `fn` exclusively for this repo within the current process.
 * Cross-process contention still uses the lock file ({@link beginIndexJob}).
 */
export async function withIndexJobExclusive<T>(
  repoPath: string,
  fn: () => Promise<T>,
): Promise<T> {
  const key = repoKey(repoPath);
  const prev = inProcessChains.get(key) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = prev.catch(() => undefined).then(() => gate);
  inProcessChains.set(key, chained);
  await prev.catch(() => undefined);
  try {
    return await fn();
  } finally {
    release();
    if (inProcessChains.get(key) === chained) {
      inProcessChains.delete(key);
    }
  }
}
