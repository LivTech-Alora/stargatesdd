import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import {
  FsIndexWatcher,
  parseWatchDebounceMsEnv,
  parseWatchEnabledEnv,
  pathHasIgnoredSegment,
  resolveUnitForChangedPath,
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

  it('detects ignore dir segments', () => {
    expect(pathHasIgnoredSegment('src/node_modules/pkg/index.js', ['node_modules', '.git'])).toBe(
      true,
    );
    expect(pathHasIgnoredSegment('src/.StarGate-SDD/index.sqlite', ['.StarGate-SDD'])).toBe(true);
    expect(pathHasIgnoredSegment('src/app/foo.ts', ['node_modules', '.git'])).toBe(false);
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

    await new Promise((r) => setTimeout(r, 90));

    expect(dirtyCalls).toHaveLength(1);
    expect(dirtyCalls[0]).toEqual([root.replace(/\\/g, '/')]);

    watcher.stop();
  });

  it('coalesces flush while a reindex is in flight', async () => {
    const root = tempDir('watch-coalesce-');
    fs.mkdirSync(path.join(root, 'src'), { recursive: true });

    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const dirtyCalls: string[][] = [];

    const watcher = new FsIndexWatcher({
      roots: [root],
      ignoreDirs: ['.git'],
      debounceMs: 20,
      watchFn: () => ({ close: () => undefined }),
      log: () => undefined,
      onDirtyRepos: async (repos) => {
        dirtyCalls.push(repos);
        await gate;
      },
    });
    watcher.start();

    watcher.notifyChange(path.join(root, 'one.ts'));
    await new Promise((r) => setTimeout(r, 50));
    expect(dirtyCalls).toHaveLength(1);

    watcher.notifyChange(path.join(root, 'two.ts'));
    release();
    await new Promise((r) => setTimeout(r, 80));

    expect(dirtyCalls.length).toBeGreaterThanOrEqual(2);
    expect(dirtyCalls[1]).toEqual([root.replace(/\\/g, '/')]);
    watcher.stop();
  });
});
