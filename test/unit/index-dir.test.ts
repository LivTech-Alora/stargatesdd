import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { INDEX_DIR } from '../../src/domain/config.js';
import { ensureIndexDir, INDEX_DIR_GITIGNORE } from '../../src/domain/index-dir.js';
import { SqliteArtifactStore } from '../../src/infrastructure/sqlite/artifact-store.js';

const dirs: string[] = [];
function repo(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sg-index-dir-'));
  dirs.push(dir);
  expect(spawnSync('git', ['init', '-q'], { cwd: dir }).status).toBe(0);
  fs.writeFileSync(path.join(dir, '.gitignore'), 'bin/\n');
  return dir;
}
function status(dir: string): string {
  return spawnSync('git', ['status', '--porcelain', '--untracked-files=all'], { cwd: dir, encoding: 'utf8' }).stdout;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('ensureIndexDir', () => {
  it('writes a self-ignoring .gitignore once and leaves the repo .gitignore alone', () => {
    const dir = repo();
    const indexDir = path.join(dir, INDEX_DIR);
    ensureIndexDir(indexDir);
    fs.writeFileSync(path.join(indexDir, 'index.sqlite'), 'x');
    ensureIndexDir(indexDir);
    expect(fs.readFileSync(path.join(indexDir, '.gitignore'), 'utf8')).toBe(INDEX_DIR_GITIGNORE);
    expect(fs.readFileSync(path.join(dir, '.gitignore'), 'utf8')).toBe('bin/\n');
    expect(status(dir)).not.toContain(INDEX_DIR);
  });

  it('keeps an existing .gitignore in the index folder', () => {
    const dir = repo();
    const indexDir = path.join(dir, INDEX_DIR);
    fs.mkdirSync(indexDir);
    fs.writeFileSync(path.join(indexDir, '.gitignore'), 'custom\n');
    ensureIndexDir(indexDir);
    expect(fs.readFileSync(path.join(indexDir, '.gitignore'), 'utf8')).toBe('custom\n');
  });

  it('uses the injected fs when given one', () => {
    const files = new Map<string, string>();
    const made: string[] = [];
    ensureIndexDir('/virtual/.StarGate-SDD', {
      existsSync: (p) => files.has(p) || made.includes(p),
      mkdirSync: (p) => { made.push(p); },
      writeFileSync: (p, data) => { files.set(p, data); },
    });
    expect(made).toEqual(['/virtual/.StarGate-SDD']);
    expect([...files.values()]).toEqual([INDEX_DIR_GITIGNORE]);
  });

  it('is applied when the index store opens a repo', () => {
    const dir = repo();
    const store = new SqliteArtifactStore();
    store.open(dir);
    store.close(dir);
    expect(fs.readFileSync(path.join(dir, INDEX_DIR, '.gitignore'), 'utf8')).toBe(INDEX_DIR_GITIGNORE);
    expect(status(dir)).not.toContain(INDEX_DIR);
  });
});
