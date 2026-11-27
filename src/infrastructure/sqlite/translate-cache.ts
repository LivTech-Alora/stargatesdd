import fs from 'node:fs';
import { ensureIndexDir } from '../../domain/index-dir.js';
import path from 'node:path';
import Database from 'better-sqlite3';
import { INDEX_DIR } from '../../domain/config.js';
import { resolveRepoPath } from '../utils.js';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS translate_cache (
  query_hash TEXT PRIMARY KEY,
  source_text TEXT NOT NULL,
  translated_text TEXT NOT NULL,
  model TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

/**
 * Workspace-level persistent cache for query-time translations (KISS SQLite).
 * Path: <workspace>/.StarGate-SDD/translate-cache.sqlite
 */
export class SqliteTranslateCache {
  private db: Database.Database | null = null;

  constructor(private workspaceRoot: string) {}

  private ensureDb(): Database.Database {
    if (this.db) return this.db;
    const root = resolveRepoPath(this.workspaceRoot);
    const dir = path.join(root, INDEX_DIR);
    ensureIndexDir(dir);
    const dbFile = path.join(dir, 'translate-cache.sqlite');
    this.db = new Database(dbFile);
    this.db.pragma('journal_mode = WAL');
    this.db.exec(SCHEMA);
    return this.db;
  }

  get(queryHash: string): { text: string; model: string } | undefined {
    try {
      const row = this.ensureDb()
        .prepare('SELECT translated_text, model FROM translate_cache WHERE query_hash = ?')
        .get(queryHash) as { translated_text: string; model: string } | undefined;
      if (!row) return undefined;
      return { text: row.translated_text, model: row.model };
    } catch {
      return undefined;
    }
  }

  set(queryHash: string, sourceText: string, translatedText: string, model: string): void {
    try {
      this.ensureDb()
        .prepare(`
          INSERT INTO translate_cache(query_hash, source_text, translated_text, model, updated_at)
          VALUES (?, ?, ?, ?, datetime('now'))
          ON CONFLICT(query_hash) DO UPDATE SET
            translated_text = excluded.translated_text,
            model = excluded.model,
            updated_at = datetime('now')
        `)
        .run(queryHash, sourceText, translatedText, model);
    } catch {
      // best-effort
    }
  }

  close(): void {
    this.db?.close();
    this.db = null;
  }
}
