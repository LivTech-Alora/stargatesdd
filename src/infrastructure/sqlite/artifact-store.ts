import fs from 'node:fs';
import { ensureIndexDir } from '../../domain/index-dir.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import type { ArtifactRecord, EdgeRecord, TextSnippetRecord } from '../../domain/types.js';
import { EmbeddingSpaceMismatchError } from '../../domain/errors.js';
import { indexDbPath, indexDirForRepo, manifestPath } from '../../domain/config.js';
import { hashContent, resolveRepoPath, toPosix } from '../utils.js';
import type { ArtifactStore } from '../../domain/ports.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');

interface Manifest {
  version: string;
  repoPath: string;
  specialists: string[];
  indexVersion: string;
  createdAt: string;
  updatedAt: string;
}

const INDEX_VERSION = '1.0.0';

/** Prefer unique structural types when resolving edge targets by name (ADR-0026). */
const PREFERRED_TARGET_TYPES = new Set([
  'class',
  'interface',
  'struct',
  'enum',
  'record',
  'binding',
]);

/** Prefer unique SQL object kinds when resolving against source=db (ADR-0035 Phase 3). */
const PREFERRED_DB_TARGET_TYPES = new Set([
  'table',
  'procedure',
  'function',
  'view',
]);

/**
 * Resolve an artifact id by name when unambiguous.
 * Exactly one code artifact → use it; else exactly one preferred-type hit → use that; else null.
 */
export function resolveUnambiguousArtifactId(
  candidates: Array<{ id: number; type: string }>,
): number | null {
  if (candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0]!.id;
  const preferred = candidates.filter((c) => PREFERRED_TARGET_TYPES.has(c.type));
  if (preferred.length === 1) return preferred[0]!.id;
  return null;
}

/**
 * Resolve an unambiguous db artifact id (ADR-0035 name-join for calls-sql* / FK).
 * Same shape as code resolve; preferred types are SQL object kinds.
 */
export function resolveUnambiguousDbArtifactId(
  candidates: Array<{ id: number; type: string }>,
): number | null {
  if (candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0]!.id;
  const preferred = candidates.filter((c) => PREFERRED_DB_TARGET_TYPES.has(c.type));
  if (preferred.length === 1) return preferred[0]!.id;
  return null;
}

export class SqliteArtifactStore implements ArtifactStore {
  private dbs = new Map<string, Database.Database>();

  open(repoPath: string): void {
    const root = resolveRepoPath(repoPath);
    const dir = indexDirForRepo(root);
    ensureIndexDir(dir);
    const dbFile = indexDbPath(root);
    if (this.dbs.has(root)) return;
    const db = new Database(dbFile);
    db.pragma('journal_mode = WAL');
    db.pragma('busy_timeout = 10000');
    db.pragma('synchronous = NORMAL');
    db.exec(SCHEMA);
    this.ensureFileStateSizeColumn(db);
    this.ensureTextFtsRowidColumn(db);
    this.dbs.set(root, db);
    this.ensureManifest(root, []);
  }

  /** ADR-0030: migrate pre-size file_state tables (CREATE IF NOT EXISTS will not alter). */
  private ensureFileStateSizeColumn(db: Database.Database): void {
    const cols = db.prepare('PRAGMA table_info(file_state)').all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === 'size')) {
      db.exec('ALTER TABLE file_state ADD COLUMN size INTEGER');
    }
  }

  /**
   * ADR-0065: link each text_files row to its text_fts rowid. FTS5 cannot index `path`,
   * so deleting by path scans every stored text. One pass over text_fts fills the column,
   * keeps the newest row per path, and drops duplicate or orphan FTS rows. The column itself
   * marks the migration, so migrated and fresh indexes keep identical `meta` rows.
   */
  private ensureTextFtsRowidColumn(db: Database.Database): void {
    const cols = db.prepare('PRAGMA table_info(text_files)').all() as Array<{ name: string }>;
    if (cols.some((c) => c.name === 'fts_rowid')) return;
    db.transaction(() => {
      db.exec('ALTER TABLE text_files ADD COLUMN fts_rowid INTEGER');
      db.exec(`
        CREATE TEMP TABLE text_fts_keep AS
          SELECT path, MAX(rowid) AS fts_rowid FROM text_fts GROUP BY path;
        CREATE INDEX temp.text_fts_keep_path ON text_fts_keep(path);
        UPDATE text_files SET fts_rowid =
          (SELECT k.fts_rowid FROM text_fts_keep k WHERE k.path = text_files.path);
        DELETE FROM text_fts WHERE rowid NOT IN
          (SELECT fts_rowid FROM text_files WHERE fts_rowid IS NOT NULL);
        DROP TABLE temp.text_fts_keep;
      `);
    })();
  }

  close(repoPath: string): void {
    const root = resolveRepoPath(repoPath);
    const db = this.dbs.get(root);
    if (db) {
      db.close();
      this.dbs.delete(root);
    }
  }

  /**
   * Flush the WAL into the main file (ADR-0063 Phase 2): the on-disk
   * `index.sqlite` alone is stale in WAL mode while a connection is open, so
   * a base-cache build must checkpoint before copying it.
   */
  checkpoint(repoPath: string): void {
    this.db(repoPath).pragma('wal_checkpoint(TRUNCATE)');
  }

  private db(repoPath: string): Database.Database {
    const root = resolveRepoPath(repoPath);
    const db = this.dbs.get(root);
    if (!db) throw new Error(`Database not open for ${root}`);
    return db;
  }

  getMeta(repoPath: string, key: string): string | undefined {
    const row = this.db(repoPath).prepare('SELECT value FROM meta WHERE key = ?').get(key) as
      | { value: string }
      | undefined;
    return row?.value;
  }

  setMeta(repoPath: string, key: string, value: string): void {
    this.db(repoPath)
      .prepare('INSERT INTO meta(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run(key, value);
  }

  getIndexVersion(repoPath: string): string {
    return this.getMeta(repoPath, 'index_version') ?? INDEX_VERSION;
  }

  /**
   * ADR-0063 Phase 3: rewrite the repo-folder-name label baked into every
   * code artifact body (`buildEmbeddingText`'s leading `<repo> | ` header,
   * code-specialist.ts:218) after seeding from a cached base built under a
   * different folder name. The `artifacts_au` trigger keeps `artifacts_fts`
   * in sync. Returns the number of rows changed.
   */
  rewriteCodeRepoLabel(repoPath: string, oldLabel: string, newLabel: string): number {
    if (oldLabel === newLabel) return 0;
    const oldPrefix = `${oldLabel} | `;
    const result = this.db(repoPath)
      .prepare(
        `UPDATE artifacts
         SET body = ? || substr(body, ?)
         WHERE source = 'code' AND substr(body, 1, ?) = ?`,
      )
      .run(`${newLabel} | `, oldPrefix.length + 1, oldPrefix.length, oldPrefix);
    return result.changes;
  }

  /**
   * Resolve dangling edges whose target_name maps to an unambiguous artifact.
   * Passes: (1–2) source=code unique / preferred type (ADR-0026);
   * (3–4) source=db unique / preferred SQL type with COLLATE NOCASE (ADR-0035 Phase 3).
   * Safe to run on every index to repair stale DBs that skipped writeBatch.
   */
  backfillUnambiguousTargets(repoPath: string): { resolved: number } {
    const db = this.db(repoPath);
    db.pragma('busy_timeout = 10000');
    const preferredList = [...PREFERRED_TARGET_TYPES].map((t) => `'${t}'`).join(',');
    const preferredDbList = [...PREFERRED_DB_TARGET_TYPES].map((t) => `'${t}'`).join(',');
    const tx = db.transaction(() => {
      db.exec(`DROP TABLE IF EXISTS uniq_name`);
      db.exec(`
        CREATE TEMP TABLE uniq_name AS
        SELECT name, MIN(id) AS id
        FROM artifacts
        WHERE source = 'code'
        GROUP BY name
        HAVING COUNT(*) = 1
      `);

      const r1 = db
        .prepare(
          `
        UPDATE edges
        SET target_id = (SELECT id FROM uniq_name u WHERE u.name = edges.target_name)
        WHERE target_id IS NULL
          AND relation != 'maps-to-table'
          AND EXISTS (SELECT 1 FROM uniq_name u WHERE u.name = edges.target_name)
      `,
        )
        .run();

      db.exec(`DROP TABLE IF EXISTS uniq_preferred`);
      db.exec(`
        CREATE TEMP TABLE uniq_preferred AS
        SELECT name, MIN(id) AS id
        FROM artifacts
        WHERE source = 'code'
          AND type IN (${preferredList})
        GROUP BY name
        HAVING COUNT(*) = 1
      `);

      const r2 = db
        .prepare(
          `
        UPDATE edges
        SET target_id = (SELECT id FROM uniq_preferred u WHERE u.name = edges.target_name)
        WHERE target_id IS NULL
          AND relation != 'maps-to-table'
          AND EXISTS (SELECT 1 FROM uniq_preferred u WHERE u.name = edges.target_name)
      `,
        )
        .run();

      // ADR-0035 Phase 3: join calls-sql* / references-table to db artifacts (case-insensitive).
      db.exec(`DROP TABLE IF EXISTS uniq_db_name`);
      db.exec(`
        CREATE TEMP TABLE uniq_db_name AS
        SELECT MIN(name) AS name, MIN(id) AS id
        FROM artifacts
        WHERE source = 'db'
        GROUP BY name COLLATE NOCASE
        HAVING COUNT(*) = 1
      `);

      const r3 = db
        .prepare(
          `
        UPDATE edges
        SET target_id = (
          SELECT id FROM uniq_db_name u
          WHERE u.name = edges.target_name COLLATE NOCASE
        )
        WHERE target_id IS NULL
          AND EXISTS (
            SELECT 1 FROM uniq_db_name u
            WHERE u.name = edges.target_name COLLATE NOCASE
          )
      `,
        )
        .run();

      db.exec(`DROP TABLE IF EXISTS uniq_db_preferred`);
      db.exec(`
        CREATE TEMP TABLE uniq_db_preferred AS
        SELECT MIN(name) AS name, MIN(id) AS id
        FROM artifacts
        WHERE source = 'db'
          AND type IN (${preferredDbList})
        GROUP BY name COLLATE NOCASE
        HAVING COUNT(*) = 1
      `);

      const r4 = db
        .prepare(
          `
        UPDATE edges
        SET target_id = (
          SELECT id FROM uniq_db_preferred u
          WHERE u.name = edges.target_name COLLATE NOCASE
        )
        WHERE target_id IS NULL
          AND EXISTS (
            SELECT 1 FROM uniq_db_preferred u
            WHERE u.name = edges.target_name COLLATE NOCASE
          )
      `,
        )
        .run();

      db.exec(`DROP TABLE IF EXISTS uniq_name`);
      db.exec(`DROP TABLE IF EXISTS uniq_preferred`);
      db.exec(`DROP TABLE IF EXISTS uniq_db_name`);
      db.exec(`DROP TABLE IF EXISTS uniq_db_preferred`);
      return {
        resolved:
          Number(r1.changes) + Number(r2.changes) + Number(r3.changes) + Number(r4.changes),
      };
    });
    return tx();
  }

  writeBatch(
    repoPath: string,
    batch: {
      artifacts: ArtifactRecord[];
      edges: EdgeRecord[];
      textSnippets?: TextSnippetRecord[];
    },
    options?: { enqueueEmbeddings?: boolean },
  ): { artifactIds: number[]; dirtyIds: number[] } {
    const db = this.db(repoPath);
    const artifactIds: number[] = [];
    const dirtyIds: number[] = [];
    const pathToId = new Map<string, number>();
    /** path+source → names present in this batch (for orphan reconcile). */
    const keepByPathSource = new Map<string, { path: string; source: string; names: Set<string> }>();
    const enqueueEmbeddings = options?.enqueueEmbeddings !== false;

    const dirtyPaths = new Set<string>();
    for (const a of batch.artifacts) dirtyPaths.add(toPosix(a.path));
    for (const e of batch.edges) dirtyPaths.add(toPosix(e.sourcePath));

    const upsertArtifact = db.prepare(`
      INSERT INTO artifacts(name, type, source, path, description, tags, body, metadata, content_hash)
      VALUES (@name, @type, @source, @path, @description, @tags, @body, @metadata, @content_hash)
      ON CONFLICT(path, name, source) DO UPDATE SET
        type = excluded.type,
        description = excluded.description,
        tags = excluded.tags,
        body = excluded.body,
        metadata = excluded.metadata,
        content_hash = excluded.content_hash,
        indexed_at = datetime('now')
    `);

    const selectId = db.prepare(
      'SELECT id FROM artifacts WHERE path = ? AND name = ? AND source = ?',
    );

    const enqueueEmb = enqueueEmbeddings
      ? db.prepare(`
      INSERT INTO embedding_queue(artifact_id, state) VALUES (?, 'pending')
      ON CONFLICT(artifact_id) DO UPDATE SET
        state = CASE WHEN embedding_queue.state = 'done' THEN 'pending' ELSE embedding_queue.state END,
        updated_at = datetime('now')
      WHERE embedding_queue.state != 'failed'
    `)
      : null;

    const selectExisting = db.prepare(
      'SELECT id, content_hash FROM artifacts WHERE path = ? AND name = ? AND source = ?',
    );

    const deleteEdgesForPath = db.prepare(`
      DELETE FROM edges WHERE source_id IN (SELECT id FROM artifacts WHERE path = ?)
    `);

    const selectIdsForPathSource = db.prepare(
      'SELECT id, name FROM artifacts WHERE path = ? AND source = ?',
    );
    const deleteArtifactById = db.prepare('DELETE FROM artifacts WHERE id = ?');

    const tx = db.transaction(() => {
      // ADR-0013 Phase 1: replace edges for dirty paths before re-insert.
      for (const p of dirtyPaths) {
        deleteEdgesForPath.run(p);
      }

      for (const a of batch.artifacts) {
        const relPath = toPosix(a.path);
        const groupKey = `${relPath}\0${a.source}`;
        let group = keepByPathSource.get(groupKey);
        if (!group) {
          group = { path: relPath, source: a.source, names: new Set() };
          keepByPathSource.set(groupKey, group);
        }
        group.names.add(a.name);

        const existing = selectExisting.get(relPath, a.name, a.source) as
          | { id: number; content_hash: string }
          | undefined;

        if (existing && existing.content_hash === a.contentHash) {
          artifactIds.push(existing.id);
          pathToId.set(`${a.path}::${a.name}`, existing.id);
          pathToId.set(`${relPath}::${a.name}`, existing.id);
          continue;
        }

        upsertArtifact.run({
          name: a.name,
          type: a.type,
          source: a.source,
          path: relPath,
          description: a.description ?? null,
          tags: a.tags ? JSON.stringify(a.tags) : null,
          body: a.body,
          metadata: a.metadata ? JSON.stringify(a.metadata) : null,
          content_hash: a.contentHash,
        });
        const row = selectId.get(relPath, a.name, a.source) as { id: number };
        artifactIds.push(row.id);
        dirtyIds.push(row.id);
        pathToId.set(`${a.path}::${a.name}`, row.id);
        pathToId.set(`${relPath}::${a.name}`, row.id);
        enqueueEmb?.run(row.id);
      }

      // ADR-0013 Phase 1: drop intra-file orphans not present in this batch.
      // Cascades embeddings / edges / embedding_queue via FK; FTS via artifacts_ad trigger.
      for (const group of keepByPathSource.values()) {
        const rows = selectIdsForPathSource.all(group.path, group.source) as Array<{
          id: number;
          name: string;
        }>;
        for (const row of rows) {
          if (!group.names.has(row.name)) {
            deleteArtifactById.run(row.id);
          }
        }
      }

      const insertEdge = db.prepare(`
        INSERT INTO edges(source_id, target_id, target_name, relation, source)
        VALUES (?, ?, ?, ?, 'explicit')
      `);

      const selectByPathName = db.prepare(
        `SELECT id FROM artifacts WHERE path = ? AND name = ? AND source IN ('code', 'db')`,
      );
      const selectByName = db.prepare(
        `SELECT id, type FROM artifacts WHERE name = ? AND source = 'code'`,
      );
      const selectByNameDb = db.prepare(
        `SELECT id, type FROM artifacts WHERE name = ? COLLATE NOCASE AND source = 'db'`,
      );
      const backfillDanglingNocase = db.prepare(`
        UPDATE edges SET target_id = ?
        WHERE target_id IS NULL AND target_name = ? COLLATE NOCASE
      `);

      const resolveTargetId = (e: EdgeRecord): number | null => {
        if (e.targetPath) {
          const rawKey = `${e.targetPath}::${e.targetName}`;
          const posixKey = `${toPosix(e.targetPath)}::${e.targetName}`;
          const fromBatch = pathToId.get(rawKey) ?? pathToId.get(posixKey);
          if (fromBatch != null) return fromBatch;
          const row = selectByPathName.get(toPosix(e.targetPath), e.targetName) as
            | { id: number }
            | undefined;
          if (row) return row.id;
        }
        // ADR-0036: maps-to-table must join to source=db tables, never the entity class itself.
        if (e.relation === 'maps-to-table') {
          const dbCandidates = selectByNameDb.all(e.targetName) as Array<{
            id: number;
            type: string;
          }>;
          const tables = dbCandidates.filter((c) => c.type === 'table');
          if (tables.length === 1) return tables[0]!.id;
          return resolveUnambiguousDbArtifactId(dbCandidates);
        }
        const codeCandidates = selectByName.all(e.targetName) as Array<{
          id: number;
          type: string;
        }>;
        const codeId = resolveUnambiguousArtifactId(codeCandidates);
        if (codeId != null) return codeId;
        const dbCandidates = selectByNameDb.all(e.targetName) as Array<{
          id: number;
          type: string;
        }>;
        return resolveUnambiguousDbArtifactId(dbCandidates);
      };

      for (const e of batch.edges) {
        const sourceKey = `${e.sourcePath}::${e.sourceName}`;
        const sourceId =
          pathToId.get(sourceKey) ?? pathToId.get(`${toPosix(e.sourcePath)}::${e.sourceName}`);
        if (!sourceId) continue;
        const targetId = resolveTargetId(e);
        insertEdge.run(sourceId, targetId, e.targetName, e.relation);
      }

      // Backfill previously dangling edges when this batch made a target name unambiguous.
      const namesToBackfill = new Set(batch.artifacts.map((a) => a.name));
      for (const name of namesToBackfill) {
        const dbCandidates = selectByNameDb.all(name) as Array<{ id: number; type: string }>;
        const dbId = resolveUnambiguousDbArtifactId(dbCandidates);
        if (dbId != null) {
          // Prefer db for maps-to-table and any remaining dangling SQL targets.
          backfillDanglingNocase.run(dbId, name);
        }
        const codeCandidates = selectByName.all(name) as Array<{ id: number; type: string }>;
        const codeId = resolveUnambiguousArtifactId(codeCandidates);
        if (codeId != null) {
          // Never attach maps-to-table to a code symbol (ADR-0036).
          db.prepare(
            `
            UPDATE edges SET target_id = ?
            WHERE target_id IS NULL AND target_name = ? AND relation != 'maps-to-table'
          `,
          ).run(codeId, name);
        }
      }

      if (batch.textSnippets?.length) {
        // ADR-0065: delete the previous FTS row by its stored rowid (FTS5 has no path index).
        const upsertText = db.prepare(`
          INSERT INTO text_files(path, mtime, size, fts_rowid) VALUES (?, ?, ?, ?)
          ON CONFLICT(path) DO UPDATE SET
            mtime = excluded.mtime, size = excluded.size, fts_rowid = excluded.fts_rowid
        `);
        const selFtsRowid = db.prepare('SELECT fts_rowid FROM text_files WHERE path = ?');
        const delFts = db.prepare('DELETE FROM text_fts WHERE rowid = ?');
        const insFts = db.prepare('INSERT INTO text_fts(path, content) VALUES (?, ?)');

        for (const t of batch.textSnippets) {
          const p = toPosix(t.path);
          const prev = selFtsRowid.get(p) as { fts_rowid: number | null } | undefined;
          if (prev?.fts_rowid != null) delFts.run(prev.fts_rowid);
          const ftsRowid = insFts.run(p, t.content).lastInsertRowid;
          upsertText.run(p, t.mtime, t.size, ftsRowid);
        }
      }

      this.setMeta(repoPath, 'index_version', INDEX_VERSION);
      this.setMeta(repoPath, 'last_indexed', new Date().toISOString());
    });

    tx();
    return { artifactIds, dirtyIds };
  }

  /**
   * Look up an unambiguous source=db artifact by name (COLLATE NOCASE).
   * Used for ADR-0035 cross-repo calls-sql* neighbor resolution — does not write edges.
   */
  findUnambiguousDbArtifactByName(
    repoPath: string,
    name: string,
  ): { id: number; name: string; type: string; path: string } | null {
    if (!name) return null;
    const root = resolveRepoPath(repoPath);
    const dbPath = indexDbPath(root);
    if (!fs.existsSync(dbPath)) return null;
    this.open(root);
    const db = this.db(root);
    const rows = db
      .prepare(
        `SELECT id, name, type, path FROM artifacts
         WHERE source = 'db' AND name = ? COLLATE NOCASE`,
      )
      .all(name) as Array<{ id: number; name: string; type: string; path: string }>;
    const id = resolveUnambiguousDbArtifactId(rows);
    if (id == null) return null;
    return rows.find((r) => r.id === id) ?? null;
  }

  ensureManifest(repoPath: string, specialists: string[]): void {
    const root = resolveRepoPath(repoPath);
    const mp = manifestPath(root);
    const now = new Date().toISOString();
    let manifest: Manifest;
    if (fs.existsSync(mp)) {
      manifest = JSON.parse(fs.readFileSync(mp, 'utf8')) as Manifest;
      manifest.updatedAt = now;
      manifest.specialists = [...new Set([...manifest.specialists, ...specialists])];
      manifest.indexVersion = this.getIndexVersion(root);
    } else {
      manifest = {
        version: '1',
        repoPath: toPosix(root),
        specialists,
        indexVersion: INDEX_VERSION,
        createdAt: now,
        updatedAt: now,
      };
    }
    fs.writeFileSync(mp, JSON.stringify(manifest, null, 2));
  }

  assertEmbeddingSpace(
    repoPath: string,
    provider: string,
    model: string,
    dim: number,
  ): void {
    const stored = this.getMeta(repoPath, 'embedding_space');
    if (!stored) {
      this.setMeta(repoPath, 'embedding_space', JSON.stringify({ provider, model, dim }));
      return;
    }
    const expected = JSON.parse(stored) as { provider: string; model: string; dim: number };
    if (expected.provider !== provider || expected.model !== model || expected.dim !== dim) {
      throw new EmbeddingSpaceMismatchError(expected, { provider, model, dim });
    }
  }

  upsertEmbedding(
    repoPath: string,
    artifactId: number,
    provider: string,
    model: string,
    dim: number,
    vector: Buffer,
  ): void {
    this.assertEmbeddingSpace(repoPath, provider, model, dim);
    const db = this.db(repoPath);
    db.prepare(`
      INSERT INTO embeddings(artifact_id, provider, model, dim, vector)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(artifact_id) DO UPDATE SET provider = excluded.provider, model = excluded.model, dim = excluded.dim, vector = excluded.vector
    `).run(artifactId, provider, model, dim, vector);
    db.prepare(`
      UPDATE embedding_queue SET state = 'done', updated_at = datetime('now') WHERE artifact_id = ?
    `).run(artifactId);
  }

  markEmbeddingFailed(repoPath: string, artifactId: number, error: string, maxAttempts: number): void {
    const db = this.db(repoPath);
    const row = db.prepare('SELECT attempts FROM embedding_queue WHERE artifact_id = ?').get(artifactId) as
      | { attempts: number }
      | undefined;
    if (!row) return;
    const attempts = row.attempts + 1;
    const state = attempts >= maxAttempts ? 'failed' : 'pending';
    db.prepare(`
      UPDATE embedding_queue SET state = ?, attempts = ?, last_error = ?, updated_at = datetime('now')
      WHERE artifact_id = ?
    `).run(state, attempts, error, artifactId);
  }

  getPendingEmbeddings(
    repoPath: string,
    limit: number,
  ): Array<{
    artifactId: number;
    body: string;
    path: string;
    name: string;
    type: string;
    description: string | null;
    source: string;
  }> {
    const db = this.db(repoPath);
    return db
      .prepare(`
        SELECT a.id as artifactId, a.body, a.path, a.name, a.type, a.description, a.source
        FROM embedding_queue q
        JOIN artifacts a ON a.id = q.artifact_id
        WHERE q.state = 'pending' AND q.attempts < ?
        LIMIT ?
      `)
      .all(limit, limit) as Array<{
      artifactId: number;
      body: string;
      path: string;
      name: string;
      type: string;
      description: string | null;
      source: string;
    }>;
  }

  getFileStates(repoPath: string): Map<
    string,
    { contentHash: string; specialist: string; mtime: number; size: number | null }
  > {
    const db = this.db(repoPath);
    const rows = db
      .prepare('SELECT path, content_hash, specialist, mtime, size FROM file_state')
      .all() as Array<{
      path: string;
      content_hash: string;
      specialist: string;
      mtime: number;
      size: number | null;
    }>;
    const map = new Map<
      string,
      { contentHash: string; specialist: string; mtime: number; size: number | null }
    >();
    for (const r of rows) {
      map.set(r.path, {
        contentHash: r.content_hash,
        specialist: r.specialist,
        mtime: r.mtime,
        size: r.size ?? null,
      });
    }
    return map;
  }

  setFileState(
    repoPath: string,
    filePath: string,
    contentHash: string,
    specialist: string,
    mtime?: number,
    size?: number,
  ): void {
    this.setFileStatesBatch(repoPath, [
      {
        path: filePath,
        contentHash,
        specialist,
        mtime: mtime ?? Date.now(),
        size: size ?? null,
      },
    ]);
  }

  /** ADR-0030: stamp many file_state rows in one transaction. */
  setFileStatesBatch(
    repoPath: string,
    states: Array<{
      path: string;
      contentHash: string;
      specialist: string;
      mtime: number;
      size: number | null;
    }>,
  ): void {
    if (!states.length) return;
    const db = this.db(repoPath);
    const stmt = db.prepare(`
      INSERT INTO file_state(path, content_hash, mtime, size, specialist)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(path) DO UPDATE SET
        content_hash = excluded.content_hash,
        mtime = excluded.mtime,
        size = excluded.size,
        specialist = excluded.specialist,
        indexed_at = datetime('now')
    `);
    const tx = db.transaction(() => {
      for (const s of states) {
        stmt.run(toPosix(s.path), s.contentHash, s.mtime, s.size, s.specialist);
      }
    });
    tx();
  }

  /**
   * Remove indexed data for paths that no longer exist on disk (ADR-0008).
   * Cascades embeddings / edges / embedding_queue via FK; FTS via triggers.
   */
  /**
   * ADR-0058: after a full pass of one source, drop its artifacts on paths that
   * pass no longer produced (e.g. a language left the enabled set). Edges cascade.
   */
  pruneSourceOutside(repoPath: string, source: string, keepPaths: ReadonlySet<string>): number {
    const db = this.db(repoPath);
    const rows = db.prepare('SELECT DISTINCT path FROM artifacts WHERE source = ?').all(source) as Array<{
      path: string;
    }>;
    const stale = rows.map((r) => r.path).filter((p) => !keepPaths.has(p));
    if (!stale.length) return 0;
    const del = db.prepare('DELETE FROM artifacts WHERE source = ? AND path = ?');
    let removed = 0;
    db.transaction(() => {
      for (const p of stale) removed += Number(del.run(source, p).changes);
    })();
    return removed;
  }

  removeByPaths(repoPath: string, paths: string[]): number {
    if (!paths.length) return 0;
    const db = this.db(repoPath);
    const delArtifacts = db.prepare('DELETE FROM artifacts WHERE path = ?');
    const delTextFiles = db.prepare('DELETE FROM text_files WHERE path = ?');
    const selFtsRowid = db.prepare('SELECT fts_rowid FROM text_files WHERE path = ?');
    const delTextFts = db.prepare('DELETE FROM text_fts WHERE rowid = ?');
    const delFileState = db.prepare('DELETE FROM file_state WHERE path = ?');

    let removed = 0;
    const tx = db.transaction(() => {
      for (const raw of paths) {
        const p = toPosix(raw);
        const art = delArtifacts.run(p);
        const fts = selFtsRowid.get(p) as { fts_rowid: number | null } | undefined;
        if (fts?.fts_rowid != null) delTextFts.run(fts.fts_rowid);
        delTextFiles.run(p);
        const st = delFileState.run(p);
        removed += Number(art.changes) + Number(st.changes);
      }
    });
    tx();
    return removed;
  }

  getQueueStats(repoPath: string): { pending: number; done: number; failed: number } {
    const db = this.db(repoPath);
    const rows = db
      .prepare(`SELECT state, COUNT(*) as n FROM embedding_queue GROUP BY state`)
      .all() as Array<{ state: string; n: number }>;
    const stats = { pending: 0, done: 0, failed: 0 };
    for (const r of rows) {
      if (r.state in stats) stats[r.state as keyof typeof stats] = r.n;
    }
    return stats;
  }

  getRepoStats(repoPath: string): {
    fileCount: number;
    artifactCount: number;
    specialists: string[];
  } {
    const db = this.db(repoPath);
    const fileCount = (db.prepare('SELECT COUNT(*) as n FROM file_state').get() as { n: number }).n;
    const artifactCount = (db.prepare('SELECT COUNT(*) as n FROM artifacts').get() as { n: number }).n;
    // Code (and other artifact-backed specialists) live in `artifacts.source`.
    // Text is stored in `text_files` / `text_fts`, not artifacts — include it when present.
    const specs = new Set(
      db
        .prepare('SELECT DISTINCT source FROM artifacts')
        .all()
        .map((r) => (r as { source: string }).source),
    );
    const textFileCount = (
      db.prepare('SELECT COUNT(*) as n FROM text_files').get() as { n: number }
    ).n;
    if (textFileCount > 0) specs.add('text');
    return { fileCount, artifactCount, specialists: [...specs].sort() };
  }

  /**
   * Paginated index listing for operator CLI (`list`).
   * `files` = file_state (what the indexer tracked); `artifacts` / `text` = specialist tables.
   */
  listIndexed(
    repoPath: string,
    opts: {
      kind: 'files' | 'artifacts' | 'text';
      limit: number;
      offset: number;
      prefix?: string;
    },
  ): { total: number; items: Array<Record<string, string | number | null>> } {
    const db = this.db(repoPath);
    const prefix = opts.prefix ? toPosix(opts.prefix) : undefined;
    const like = prefix !== undefined ? `${prefix}%` : undefined;

    if (opts.kind === 'files') {
      const total = (
        like
          ? (db.prepare('SELECT COUNT(*) as n FROM file_state WHERE path LIKE ?').get(like) as {
              n: number;
            })
          : (db.prepare('SELECT COUNT(*) as n FROM file_state').get() as { n: number })
      ).n;
      const items = (
        like
          ? db
              .prepare(
                `SELECT path, specialist, mtime, size FROM file_state
                 WHERE path LIKE ? ORDER BY path LIMIT ? OFFSET ?`,
              )
              .all(like, opts.limit, opts.offset)
          : db
              .prepare(
                `SELECT path, specialist, mtime, size FROM file_state
                 ORDER BY path LIMIT ? OFFSET ?`,
              )
              .all(opts.limit, opts.offset)
      ) as Array<Record<string, string | number | null>>;
      return { total, items };
    }

    if (opts.kind === 'text') {
      const total = (
        like
          ? (db.prepare('SELECT COUNT(*) as n FROM text_files WHERE path LIKE ?').get(like) as {
              n: number;
            })
          : (db.prepare('SELECT COUNT(*) as n FROM text_files').get() as { n: number })
      ).n;
      const items = (
        like
          ? db
              .prepare(
                `SELECT path, mtime, size FROM text_files
                 WHERE path LIKE ? ORDER BY path LIMIT ? OFFSET ?`,
              )
              .all(like, opts.limit, opts.offset)
          : db
              .prepare(
                `SELECT path, mtime, size FROM text_files ORDER BY path LIMIT ? OFFSET ?`,
              )
              .all(opts.limit, opts.offset)
      ) as Array<Record<string, string | number | null>>;
      return { total, items };
    }

    // artifacts
    const total = (
      like
        ? (db.prepare('SELECT COUNT(*) as n FROM artifacts WHERE path LIKE ?').get(like) as {
            n: number;
          })
        : (db.prepare('SELECT COUNT(*) as n FROM artifacts').get() as { n: number })
    ).n;
    const items = (
      like
        ? db
            .prepare(
              `SELECT path, name, type, source FROM artifacts
               WHERE path LIKE ? ORDER BY path, name LIMIT ? OFFSET ?`,
            )
            .all(like, opts.limit, opts.offset)
        : db
            .prepare(
              `SELECT path, name, type, source FROM artifacts
               ORDER BY path, name LIMIT ? OFFSET ?`,
            )
            .all(opts.limit, opts.offset)
    ) as Array<Record<string, string | number | null>>;
    return { total, items };
  }

  static contentHash(content: string): string {
    return hashContent(content);
  }
}

export { INDEX_VERSION };
