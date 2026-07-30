import { describe, it, expect } from 'vitest';
import Database from 'better-sqlite3';
import { SqliteArtifactStore } from '../../src/infrastructure/sqlite/artifact-store.js';
import { indexDbPath } from '../../src/domain/config.js';
import { tempDir } from '../helpers.js';

describe('artifacts name+source index (writeBatch selectByName)', () => {
  it('open creates composite index; EXPLAIN prefers name/name_source over source-only', () => {
    const store = new SqliteArtifactStore();
    const repo = tempDir('stargate-name-src-idx-');
    store.open(repo);

    const db = new Database(indexDbPath(repo));
    const indexes = (
      db.prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'artifacts'`).all() as Array<{
        name: string;
      }>
    ).map((r) => r.name);
    expect(indexes).toContain('idx_artifacts_name_source');

    // Skew data so a source-only plan looks tempting without the composite.
    const insert = db.prepare(
      `INSERT INTO artifacts(name, type, source, path, body, content_hash)
       VALUES (?, 'method', ?, ?, 'body', ?)`,
    );
    const tx = db.transaction(() => {
      for (let i = 0; i < 200; i++) {
        insert.run(`CodeSym${i}`, 'code', `src/Code${i}.cs`, `h-code-${i}`);
      }
      for (let i = 0; i < 20; i++) {
        insert.run(`TextSym${i}`, 'text', `docs/Doc${i}.md`, `h-text-${i}`);
      }
    });
    tx();

    const plan = db
      .prepare(
        `EXPLAIN QUERY PLAN SELECT id, type FROM artifacts WHERE name = ? AND source = 'code'`,
      )
      .all('CodeSym42') as Array<{ detail: string }>;
    const detail = plan.map((r) => r.detail).join('\n');

    expect(detail).toMatch(/idx_artifacts_name(_source)?/);
    expect(detail).not.toMatch(/USING (?:COVERING )?INDEX idx_artifacts_source\b/);

    db.close();
    store.close(repo);
  });
});
