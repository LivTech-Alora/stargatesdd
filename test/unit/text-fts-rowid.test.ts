import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { describe, it, expect } from 'vitest';
import { indexDbPath } from '../../src/domain/config.js';
import { SqliteArtifactStore } from '../../src/infrastructure/sqlite/artifact-store.js';
import { createTestContext, tempDir } from '../helpers.js';

interface TextRows {
  files: Array<{ path: string; fts_rowid: number | null }>;
  fts: Array<{ rowid: number; path: string; content: string }>;
}

function readTextRows(repo: string): TextRows {
  const db = new Database(indexDbPath(repo), { readonly: true });
  try {
    return {
      files: db.prepare('SELECT path, fts_rowid FROM text_files ORDER BY path').all() as TextRows['files'],
      fts: db.prepare('SELECT rowid, path, content FROM text_fts ORDER BY path').all() as TextRows['fts'],
    };
  } finally {
    db.close();
  }
}

/** Each text_files row points at exactly one text_fts row with the same path, and the reverse. */
function expectLinked(rows: TextRows): void {
  expect(rows.fts.map((r) => r.path)).toEqual(rows.files.map((r) => r.path));
  const byRowid = new Map(rows.fts.map((r) => [r.rowid, r.path]));
  for (const f of rows.files) {
    expect(f.fts_rowid).not.toBeNull();
    expect(byRowid.get(f.fts_rowid!)).toBe(f.path);
  }
}

describe('text FTS rows keyed by rowid (ADR-0065)', () => {
  it('keeps one FTS row per text file across edit, rename, and delete', async () => {
    const repo = tempDir('stargate-text-fts-rowid-');
    fs.mkdirSync(path.join(repo, 'docs'), { recursive: true });
    fs.writeFileSync(path.join(repo, 'docs', 'a.md'), 'alpha original');
    fs.writeFileSync(path.join(repo, 'docs', 'b.md'), 'bravo original');
    fs.writeFileSync(path.join(repo, 'docs', 'c.md'), 'charlie original');

    const ctx = createTestContext({ workspaceRoot: repo, embeddingsEnabled: false });
    const run = () => ctx.index.execute(repo, { repos: [repo], resumeEmbeddings: false });
    await run();
    expectLinked(readTextRows(repo));

    fs.writeFileSync(path.join(repo, 'docs', 'a.md'), 'alpha edited with a longer body');
    fs.renameSync(path.join(repo, 'docs', 'b.md'), path.join(repo, 'docs', 'b-renamed.md'));
    fs.rmSync(path.join(repo, 'docs', 'c.md'));
    await run();

    const rows = readTextRows(repo);
    expectLinked(rows);
    expect(rows.files.map((r) => r.path)).toEqual(['docs/a.md', 'docs/b-renamed.md']);
    expect(rows.fts.find((r) => r.path === 'docs/a.md')?.content).toBe('alpha edited with a longer body');

    await run();
    expectLinked(readTextRows(repo));
  });

  it('migrates an index without fts_rowid and drops duplicate and orphan FTS rows', async () => {
    const repo = tempDir('stargate-text-fts-migrate-');
    fs.mkdirSync(path.join(repo, 'docs'), { recursive: true });
    fs.writeFileSync(path.join(repo, 'docs', 'a.md'), 'alpha marker');
    fs.writeFileSync(path.join(repo, 'docs', 'b.md'), 'bravo marker');

    const ctx = createTestContext({ workspaceRoot: repo, embeddingsEnabled: false });
    await ctx.index.execute(repo, { repos: [repo], resumeEmbeddings: false });

    // Rebuild the pre-ADR-0065 shape: no fts_rowid column, plus a stale duplicate and an orphan.
    const raw = new Database(indexDbPath(repo));
    raw.exec('ALTER TABLE text_files DROP COLUMN fts_rowid');
    raw.prepare('INSERT INTO text_fts(path, content) VALUES (?, ?)').run('docs/a.md', 'alpha stale duplicate');
    raw.prepare('INSERT INTO text_fts(path, content) VALUES (?, ?)').run('docs/gone.md', 'orphan row');
    const newestA = raw.prepare("SELECT MAX(rowid) AS r FROM text_fts WHERE path = 'docs/a.md'").get() as {
      r: number;
    };
    raw.close();

    const store = new SqliteArtifactStore();
    store.open(repo);
    store.close(repo);

    const rows = readTextRows(repo);
    expectLinked(rows);
    expect(rows.files.map((r) => r.path)).toEqual(['docs/a.md', 'docs/b.md']);
    expect(rows.files.find((r) => r.path === 'docs/a.md')?.fts_rowid).toBe(newestA.r);
  });
});
