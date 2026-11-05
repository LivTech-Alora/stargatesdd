import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { SqliteArtifactStore } from '../../src/infrastructure/sqlite/artifact-store.js';
import { tempDir } from '../helpers.js';
import {
  CliListError,
  formatListText,
  parseCliListArgs,
  LIST_HARD_CAP,
  resolveListRepoPath,
} from '../../src/adapters/cli/list.js';

describe('parseCliListArgs', () => {
  it('applies defaults', () => {
    expect(parseCliListArgs([])).toEqual({
      repoPath: undefined,
      kind: 'files',
      limit: 100,
      offset: 0,
      prefix: undefined,
      json: false,
    });
  });

  it('parses positional repo and flags', () => {
    expect(
      parseCliListArgs([
        'C:/Repos/MyRepo',
        '--kind',
        'artifacts',
        '--limit',
        '25',
        '--offset',
        '10',
        '--prefix',
        'src/',
        '--json',
      ]),
    ).toEqual({
      repoPath: 'C:/Repos/MyRepo',
      kind: 'artifacts',
      limit: 25,
      offset: 10,
      prefix: 'src/',
      json: true,
    });
  });

  it('caps --limit at hard max', () => {
    expect(parseCliListArgs(['--limit', '99999']).limit).toBe(LIST_HARD_CAP);
  });

  it('rejects unknown kind', () => {
    expect(() => parseCliListArgs(['--kind', 'edges'])).toThrow(CliListError);
  });
});

describe('resolveListRepoPath', () => {
  it('uses first discover unit when no path given', () => {
    const r = resolveListRepoPath([
      { path: 'C:/a', hasIndex: true },
      { path: 'C:/b', hasIndex: false },
    ]);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.repoPath.toLowerCase()).toContain('a');
      expect(r.hasIndex).toBe(true);
    }
  });

  it('errors when nothing discovered', () => {
    const r = resolveListRepoPath([]);
    expect(r.ok).toBe(false);
  });

  it('accepts absolute existing path outside discover (hasIndex from sqlite)', () => {
    const ws = tempDir('stargate-cli-list-ws-');
    const companion = tempDir('stargate-cli-list-companion-');
    fs.mkdirSync(path.join(companion, '.StarGate-SDD'), { recursive: true });
    fs.writeFileSync(path.join(companion, '.StarGate-SDD', 'index.sqlite'), '');
    const r = resolveListRepoPath([{ path: ws, hasIndex: true }], companion);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.repoPath.toLowerCase()).toBe(path.resolve(companion).toLowerCase());
      expect(r.hasIndex).toBe(true);
    }
  });
});

describe('listIndexed + formatListText', () => {
  it('lists file_state paths with pagination header', () => {
    const store = new SqliteArtifactStore();
    const repo = tempDir('stargate-cli-list-');
    store.open(repo);
    store.setFileStatesBatch(repo, [
      { path: 'src/a.ts', contentHash: 'h1', specialist: 'code', mtime: 1, size: 10 },
      { path: 'src/b.ts', contentHash: 'h2', specialist: 'code', mtime: 2, size: 20 },
      { path: 'docs/readme.md', contentHash: 'h3', specialist: 'text', mtime: 3, size: 30 },
    ]);

    const page = store.listIndexed(repo, { kind: 'files', limit: 2, offset: 0, prefix: 'src/' });
    expect(page.total).toBe(2);
    expect(page.items.map((i) => i.path)).toEqual(['src/a.ts', 'src/b.ts']);

    const text = formatListText({
      repo,
      kind: 'files',
      total: page.total,
      offset: 0,
      limit: 2,
      items: page.items,
    });
    expect(text).toContain('showing 1–2 of 2');
    expect(text).toContain('src/a.ts');

    store.close(repo);
  });
});
