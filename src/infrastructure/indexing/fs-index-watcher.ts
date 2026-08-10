/**
 * MCP FS watcher → debounced incremental reindex (ADR-0040 / ADR-0042).
 * Uses Node fs.watch (no chokidar). Injectable watch API for unit tests.
 */

import fs from 'node:fs';
import path from 'node:path';
import { INDEX_DIR } from '../../domain/config.js';
import { resolveRepoPath, toPosix } from '../utils.js';

export type WatchEventKind = 'rename' | 'change';

export type FsWatchHandle = {
  close(): void;
  on?(event: 'error', listener: (err: Error) => void): void;
};

export type FsWatchFn = (
  target: string,
  options: { recursive?: boolean },
  listener: (eventType: WatchEventKind | string, filename: string | null | Buffer) => void,
) => FsWatchHandle;

export type FsIndexWatcherOptions = {
  /** Absolute index-unit roots to watch. */
  roots: string[];
  ignoreDirs: string[];
  debounceMs: number;
  /** Called with unique owning unit paths after debounce settles. */
  onDirtyRepos: (repos: string[]) => Promise<void>;
  log?: (line: string) => void;
  watchFn?: FsWatchFn;
};

/**
 * Map a changed absolute path to the longest matching index-unit root.
 * Returns null when the path is outside all units.
 */
export function resolveUnitForChangedPath(
  changedPath: string,
  unitPaths: string[],
): string | null {
  const abs = toPosix(resolveRepoPath(changedPath)).toLowerCase();
  let best: string | null = null;
  let bestLen = -1;
  for (const unit of unitPaths) {
    const root = toPosix(resolveRepoPath(unit)).replace(/\/+$/, '');
    const key = root.toLowerCase();
    if (abs === key || abs.startsWith(`${key}/`)) {
      if (key.length > bestLen) {
        best = root;
        bestLen = key.length;
      }
    }
  }
  return best;
}

/** True when any path segment matches an ignore dir name (case-insensitive). */
export function pathHasIgnoredSegment(relOrAbs: string, ignoreDirs: string[]): boolean {
  if (!ignoreDirs.length) return false;
  const ignoreLower = ignoreDirs.map((d) => d.toLowerCase());
  const parts = toPosix(relOrAbs).split('/').filter(Boolean);
  for (const part of parts) {
    if (ignoreLower.includes(part.toLowerCase())) return true;
  }
  return false;
}

/**
 * Index write artifacts that must never re-trigger watch reindex (ADR-0042).
 * Covers basename-only Windows watch reports that omit `.StarGate-SDD/`.
 */
export function isIndexArtifactBasename(fileName: string): boolean {
  const base = path.basename(fileName).toLowerCase();
  if (!base) return false;
  if (base === 'index-job.json' || base === 'index-job.lock') return true;
  // index.sqlite, index.sqlite-wal, index.sqlite-shm, index.sqlite-journal, …
  if (base === 'index.sqlite' || base.startsWith('index.sqlite')) return true;
  return false;
}

/**
 * True when a changed path should not enqueue a watch reindex.
 * Combines ignore-dir segments (incl. `.StarGate-SDD`, `packages`, `node_modules`)
 * with index artifact basenames.
 */
export function shouldIgnoreWatchPath(
  changedPath: string,
  ignoreDirs: string[],
  unitRoot?: string | null,
): boolean {
  const abs = resolveRepoPath(changedPath);
  if (pathHasIgnoredSegment(abs, ignoreDirs)) return true;
  if (isIndexArtifactBasename(abs)) return true;

  if (unitRoot) {
    const rel = path.relative(unitRoot, abs);
    if (rel && pathHasIgnoredSegment(rel, ignoreDirs)) return true;
    // Explicit INDEX_DIR prefix even if ignoreDirs was customized without it.
    const relPosix = toPosix(rel);
    if (
      relPosix === INDEX_DIR ||
      relPosix.toLowerCase().startsWith(`${INDEX_DIR.toLowerCase()}/`)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Debounced per-repo FS watcher for MCP lifetime.
 * Does not own indexing policy — callers pass `onDirtyRepos`.
 */
export class FsIndexWatcher {
  private roots: string[] = [];
  private readonly ignoreDirs: string[];
  private readonly debounceMs: number;
  private readonly onDirtyRepos: (repos: string[]) => Promise<void>;
  private readonly log: (line: string) => void;
  private readonly watchFn: FsWatchFn;
  private handles: FsWatchHandle[] = [];
  private pending = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private flushing = false;
  private stopped = true;
  private flushQueued = false;

  constructor(options: FsIndexWatcherOptions) {
    this.ignoreDirs = [...options.ignoreDirs];
    this.debounceMs = Math.max(0, options.debounceMs);
    this.onDirtyRepos = options.onDirtyRepos;
    this.log = options.log ?? ((line) => console.error(line));
    this.watchFn = options.watchFn ?? (fs.watch as FsWatchFn);
    this.roots = options.roots.map((r) => resolveRepoPath(r));
  }

  snapshot(): { enabled: true; roots: string[]; pendingCount: number; running: boolean } {
    return {
      enabled: true,
      roots: [...this.roots],
      pendingCount: this.pending.size,
      running: !this.stopped,
    };
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.openWatchers();
  }

  /** Replace watched roots (e.g. MCP roots/list_changed). */
  setRoots(roots: string[]): void {
    const next = roots.map((r) => resolveRepoPath(r));
    const prevKey = this.roots.map((r) => r.toLowerCase()).join('|');
    const nextKey = next.map((r) => r.toLowerCase()).join('|');
    this.roots = next;
    if (this.stopped) return;
    this.closeWatchers();
    this.openWatchers();
    if (prevKey !== nextKey) {
      this.log(
        `[StarGate] watch roots updated (${next.length} unit(s); removed units are no longer watched; not day-based sleep)`,
      );
    }
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    this.pending.clear();
    this.closeWatchers();
  }

  /** Test helper: inject a change as if FS emitted it. */
  notifyChange(changedPath: string): void {
    this.handleRawChange(changedPath);
  }

  private openWatchers(): void {
    for (const root of this.roots) {
      if (!fs.existsSync(root)) {
        this.log(`[StarGate] watch skip missing root: ${root}`);
        continue;
      }
      try {
        const handle = this.watchFn(root, { recursive: true }, (eventType, filename) => {
          if (this.stopped) return;
          const name =
            filename == null
              ? null
              : typeof filename === 'string'
                ? filename
                : filename.toString('utf8');
          // On some platforms filename may be null — treat as root-level dirty.
          const changed = name ? path.join(root, name) : root;
          void eventType;
          this.handleRawChange(changed);
        });
        handle.on?.('error', (err) => {
          this.log(`[StarGate] watch error on ${root}: ${err.message}`);
        });
        this.handles.push(handle);
        this.log(`[StarGate] watching ${root}`);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        this.log(`[StarGate] watch failed for ${root}: ${message}`);
      }
    }
  }

  private closeWatchers(): void {
    for (const h of this.handles) {
      try {
        h.close();
      } catch {
        // ignore close races
      }
    }
    this.handles = [];
  }

  private handleRawChange(changedPath: string): void {
    const abs = resolveRepoPath(changedPath);
    const unit = resolveUnitForChangedPath(abs, this.roots);
    if (!unit) return;

    if (shouldIgnoreWatchPath(abs, this.ignoreDirs, unit)) return;

    this.pending.add(toPosix(unit));
    this.scheduleFlush();
  }

  private scheduleFlush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.flush();
    }, this.debounceMs);
  }

  private async flush(): Promise<void> {
    if (this.stopped) return;
    if (this.flushing) {
      this.flushQueued = true;
      return;
    }
    if (this.pending.size === 0) return;

    const repos = [...this.pending];
    this.pending.clear();
    this.flushing = true;
    try {
      this.log(`[StarGate] watch reindex (${repos.length} unit(s)): ${repos.join(', ')}`);
      await this.onDirtyRepos(repos);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.log(`[StarGate] watch reindex failed: ${message}`);
    } finally {
      this.flushing = false;
      if (this.flushQueued || this.pending.size > 0) {
        this.flushQueued = false;
        this.scheduleFlush();
      }
    }
  }
}

/** Parse STARGATE_WATCH — default enabled when unset. */
export function parseWatchEnabledEnv(raw: string | undefined): boolean {
  if (raw === undefined || raw.trim() === '') return true;
  const v = raw.trim().toLowerCase();
  if (v === '0' || v === 'false' || v === 'off' || v === 'no') return false;
  if (v === '1' || v === 'true' || v === 'on' || v === 'yes') return true;
  return true;
}

export function parseWatchDebounceMsEnv(raw: string | undefined, fallback = 1500): number {
  if (raw === undefined || raw.trim() === '') return fallback;
  const n = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return n;
}
