import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import { parseWatchDebounceMsEnv, parseWatchEnabledEnv } from '../../src/domain/config.js';
import {
  FsIndexWatcher,
  isIndexArtifactBasename,
  pathHasIgnoredSegment,
  resolveUnitForChangedPath,
  shouldIgnoreWatchPath,
  type FsWatchFn,
  type FsWatchHandle,
} from '../../src/infrastructure/indexing/fs-index-watcher.js';
import { loadConfig } from '../../src/domain/config.js';
import { tempDir } from '../helpers.js';

describe('ADR-0040 FS watcher helpers', () => {
  it('maps changed path to longest matching unit root', () => {
    const base = tempDir('watch-map-');
    const a = path.join(base, 'a');
    const nested = path.join(a, 'nested');
    const b = path.join(base, 'b');
    fs.mkdirSync(nested, { recursive: true });
    fs.mkdirSync(b, { recursive: true });

    expect(resolveUnitForChangedPath(path.join(a, 'src', 'x.ts'), [a, b])).toBe(
      a.replace(/\\/g, '/'),
    );
    expect(resolveUnitForChangedPath(path.join(nested, 'f.ts'), [a, nested])).toBe(
      nested.replace(/\\/g, '/'),
    );
    expect(resolveUnitForChangedPath(path.join(base, 'other', 'x.ts'), [a, b])).toBeNull();
  });

  it('detects ignore dir segments (case-insensitive)', () => {
    expect(pathHasIgnoredSegment('src/node_modules/pkg/index.js', ['node_modules', '.git'])).toBe(
      true,
    );
    expect(pathHasIgnoredSegment('src/.StarGate-SDD/index.sqlite', ['.StarGate-SDD'])).toBe(true);
    expect(pathHasIgnoredSegment('src/.stargate-sdd/index.sqlite', ['.StarGate-SDD'])).toBe(true);
    expect(pathHasIgnoredSegment('packages/Ninject/lib/net45/Ninject.dll', ['packages'])).toBe(
      true,
    );
    expect(pathHasIgnoredSegment('src/app/foo.ts', ['node_modules', '.git'])).toBe(false);
  });

  it('detects index artifact basenames (ADR-0042)', () => {
    expect(isIndexArtifactBasename('index.sqlite')).toBe(true);
    expect(isIndexArtifactBasename('index.sqlite-wal')).toBe(true);
    expect(isIndexArtifactBasename('index.sqlite-shm')).toBe(true);
    expect(isIndexArtifactBasename('index-job.json')).toBe(true);
    expect(isIndexArtifactBasename('index-job.lock')).toBe(true);
    expect(isIndexArtifactBasename('foo.ts')).toBe(false);
  });

  it('shouldIgnoreWatchPath covers INDEX_DIR and basename-only artifacts', () => {
    const root = tempDir('watch-ignore-');
    const ignores = ['node_modules', 'packages', '.StarGate-SDD', '.git'];
    expect(
      shouldIgnoreWatchPath(path.join(root, '.StarGate-SDD', 'index.sqlite'), ignores, root),
    ).toBe(true);
    expect(shouldIgnoreWatchPath(path.join(root, 'index.sqlite-wal'), ignores, root)).toBe(true);
    expect(shouldIgnoreWatchPath(path.join(root, 'packages', 'x.dll'), ignores, root)).toBe(true);
    expect(shouldIgnoreWatchPath(path.join(root, 'src', 'App.cs'), ignores, root)).toBe(false);
  });

  it('parses STARGATE_WATCH env (default on)', () => {
    expect(parseWatchEnabledEnv(undefined)).toBe(true);
    expect(parseWatchEnabledEnv('')).toBe(true);
    expect(parseWatchEnabledEnv('0')).toBe(false);
    expect(parseWatchEnabledEnv('false')).toBe(false);
    expect(parseWatchEnabledEnv('off')).toBe(false);
    expect(parseWatchEnabledEnv('1')).toBe(true);
    expect(parseWatchEnabledEnv('yes')).toBe(true);
  });

  it('parses debounce ms with fallback', () => {
    expect(parseWatchDebounceMsEnv(undefined)).toBe(1500);
    expect(parseWatchDebounceMsEnv('250')).toBe(250);
    expect(parseWatchDebounceMsEnv('nope')).toBe(1500);
  });

  it('loadConfig respects STARGATE_WATCH and debounce env', () => {
    const prevWatch = process.env.STARGATE_WATCH;
    const prevDebounce = process.env.STARGATE_WATCH_DEBOUNCE_MS;
    try {
      process.env.STARGATE_WATCH = '0';
      process.env.STARGATE_WATCH_DEBOUNCE_MS = '900';
      const cfg = loadConfig();
      expect(cfg.watch.enabled).toBe(false);
      expect(cfg.watch.debounceMs).toBe(900);
    } finally {
      if (prevWatch === undefined) delete process.env.STARGATE_WATCH;
      else process.env.STARGATE_WATCH = prevWatch;
      if (prevDebounce === undefined) delete process.env.STARGATE_WATCH_DEBOUNCE_MS;
      else process.env.STARGATE_WATCH_DEBOUNCE_MS = prevDebounce;
    }
  });

  it('default ignoreDirs include packages and .StarGate-SDD (ADR-0042)', () => {
    const cfg = loadConfig();
    expect(cfg.indexing.ignoreDirs).toContain('packages');
    expect(cfg.indexing.ignoreDirs).toContain('.StarGate-SDD');
    expect(cfg.indexing.ignoreDirs).toContain('node_modules');
  });
});

describe('FsIndexWatcher debounce + ignore', () => {
  it('debounces dirty units and skips ignored paths', async () => {
    const root = tempDir('watch-debounce-');
    fs.mkdirSync(path.join(root, 'src'), { recursive: true });

    const watchFn: FsWatchFn = (_target, _opts, _listener) => {
      const handle: FsWatchHandle = { close: vi.fn() };
      return handle;
    };

    const dirtyCalls: string[][] = [];
    const watcher = new FsIndexWatcher({
      roots: [root],
      ignoreDirs: ['node_modules', '.StarGate-SDD', '.git'],
      debounceMs: 40,
      watchFn,
      log: () => undefined,
      onDirtyRepos: async (repos) => {
        dirtyCalls.push(repos);
      },
    });
    watcher.start();

    watcher.notifyChange(path.join(root, 'src', 'a.ts'));
    watcher.notifyChange(path.join(root, 'src', 'b.ts'));
    watcher.notifyChange(path.join(root, 'node_modules', 'x', 'index.js'));
    watcher.notifyChange(path.join(root, '.StarGate-SDD', 'index.sqlite'));
    watcher.notifyChange(path.join(root, 'packages', 'Ninject', 'Ninject.dll'));
    // Basename-only sqlite sidecars (Windows watch quirk) must not dirty.
    watcher.notifyChange(path.join(root, 'index.sqlite-wal'));
    watcher.notifyChange(path.join(root, 'index-job.lock'));

    await new Promise((r) => setTimeout(r, 90));

    expect(dirtyCalls).toHaveLength(1);
    expect(dirtyCalls[0]).toEqual([root.replace(/\\/g, '/')]);

    watcher.stop();
  });

  it('does not reindex when only index artifacts change (ADR-0042 cascade)', async () => {
    const root = tempDir('watch-cascade-');
    fs.mkdirSync(path.join(root, 'src'), { recursive: true });

    const dirtyCalls: string[][] = [];
    const watcher = new FsIndexWatcher({
      roots: [root],
      ignoreDirs: ['node_modules', 'packages', '.StarGate-SDD', '.git'],
      debounceMs: 40,
      watchFn: () => ({ close: () => undefined }),
      log: () => undefined,
      onDirtyRepos: async (repos) => {
        dirtyCalls.push(repos);
      },
    });
    watcher.start();

    watcher.notifyChange(path.join(root, '.StarGate-SDD', 'index.sqlite'));
    watcher.notifyChange(path.join(root, '.StarGate-SDD', 'index-job.json'));
    watcher.notifyChange(path.join(root, 'index.sqlite-shm'));

    await new Promise((r) => setTimeout(r, 90));

    expect(dirtyCalls).toHaveLength(0);
    watcher.stop();
  });

  it('setRoots closes old watchers and opens only new roots (ADR-0048 Phase 4)', () => {
    const a = tempDir('watch-setroots-a-');
    const b = tempDir('watch-setroots-b-');
    fs.mkdirSync(path.join(a, 'src'), { recursive: true });
    fs.mkdirSync(path.join(b, 'src'), { recursive: true });

    const closes: string[] = [];
    const opens: string[] = [];
    const watchFn: FsWatchFn = (target, _opts, _listener) => {
      opens.push(String(target));
      const handle: FsWatchHandle = {
        close: () => {
          closes.push(String(target));
        },
      };
      return handle;
    };

    const watcher = new FsIndexWatcher({
      roots: [a],
      ignoreDirs: ['.git'],
      debounceMs: 20,
      watchFn,
      log: () => undefined,
      onDirtyRepos: async () => undefined,
    });
    watcher.start();
    expect(opens).toHaveLength(1);
    const norm = (p: string) => p.replace(/\\/g, '/').toLowerCase();
    expect(watcher.snapshot().roots.map(norm)).toEqual([norm(a)]);

    watcher.setRoots([b]);
    expect(closes).toHaveLength(1);
    expect(opens).toHaveLength(2);
    const roots = watcher.snapshot().roots.map(norm);
    expect(roots).toEqual([norm(b)]);
    expect(roots).not.toContain(norm(a));

    watcher.stop();
  });
});
