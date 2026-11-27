-- StarGate-SDD per-repository index schema (v1)

PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS artifacts (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  name         TEXT NOT NULL,
  type         TEXT NOT NULL,
  source       TEXT NOT NULL,
  path         TEXT NOT NULL,
  description  TEXT,
  tags         TEXT,
  body         TEXT NOT NULL,
  metadata     TEXT,
  content_hash TEXT NOT NULL,
  indexed_at   TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(path, name, source)
);

CREATE INDEX IF NOT EXISTS idx_artifacts_name ON artifacts(name);
CREATE INDEX IF NOT EXISTS idx_artifacts_path ON artifacts(path);
CREATE INDEX IF NOT EXISTS idx_artifacts_source ON artifacts(source);
-- name+source composite: writeBatch selectByName (name=? AND source='code') must not
-- pick idx_artifacts_source alone (catastrophic on large alora-plus indexes).
CREATE INDEX IF NOT EXISTS idx_artifacts_name_source ON artifacts(name, source);

CREATE TABLE IF NOT EXISTS edges (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  source_id   INTEGER NOT NULL,
  target_id   INTEGER,
  target_name TEXT NOT NULL,
  relation    TEXT NOT NULL,
  source      TEXT NOT NULL DEFAULT 'explicit',
  FOREIGN KEY (source_id) REFERENCES artifacts(id) ON DELETE CASCADE,
  FOREIGN KEY (target_id) REFERENCES artifacts(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_edges_source ON edges(source_id);
CREATE INDEX IF NOT EXISTS idx_edges_target ON edges(target_id);
CREATE INDEX IF NOT EXISTS idx_edges_target_name ON edges(target_name);

CREATE TABLE IF NOT EXISTS embeddings (
  artifact_id INTEGER PRIMARY KEY,
  provider    TEXT NOT NULL,
  model       TEXT NOT NULL,
  dim         INTEGER NOT NULL,
  vector      BLOB NOT NULL,
  FOREIGN KEY (artifact_id) REFERENCES artifacts(id) ON DELETE CASCADE
);

CREATE VIRTUAL TABLE IF NOT EXISTS artifacts_fts USING fts5(
  name,
  description,
  tags,
  body,
  path,
  source,
  content='artifacts',
  content_rowid='id',
  tokenize='porter unicode61'
);

CREATE TRIGGER IF NOT EXISTS artifacts_ai AFTER INSERT ON artifacts BEGIN
  INSERT INTO artifacts_fts(rowid, name, description, tags, body, path, source)
  VALUES (new.id, new.name, new.description, new.tags, new.body, new.path, new.source);
END;

CREATE TRIGGER IF NOT EXISTS artifacts_ad AFTER DELETE ON artifacts BEGIN
  INSERT INTO artifacts_fts(artifacts_fts, rowid, name, description, tags, body, path, source)
  VALUES ('delete', old.id, old.name, old.description, old.tags, old.body, old.path, old.source);
END;

CREATE TRIGGER IF NOT EXISTS artifacts_au AFTER UPDATE ON artifacts BEGIN
  INSERT INTO artifacts_fts(artifacts_fts, rowid, name, description, tags, body, path, source)
  VALUES ('delete', old.id, old.name, old.description, old.tags, old.body, old.path, old.source);
  INSERT INTO artifacts_fts(rowid, name, description, tags, body, path, source)
  VALUES (new.id, new.name, new.description, new.tags, new.body, new.path, new.source);
END;

CREATE TABLE IF NOT EXISTS text_files (
  path      TEXT PRIMARY KEY,
  mtime     INTEGER NOT NULL,
  size      INTEGER NOT NULL,
  fts_rowid INTEGER
);

CREATE VIRTUAL TABLE IF NOT EXISTS text_fts USING fts5(
  path,
  content,
  tokenize='porter unicode61'
);

CREATE TABLE IF NOT EXISTS file_state (
  path         TEXT PRIMARY KEY,
  content_hash TEXT NOT NULL,
  mtime        INTEGER NOT NULL,
  size         INTEGER,
  specialist   TEXT NOT NULL,
  indexed_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS embedding_queue (
  artifact_id INTEGER PRIMARY KEY,
  state       TEXT NOT NULL DEFAULT 'pending',
  attempts    INTEGER NOT NULL DEFAULT 0,
  last_error  TEXT,
  enqueued_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT,
  FOREIGN KEY (artifact_id) REFERENCES artifacts(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_embedding_queue_state ON embedding_queue(state);

CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS cache (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS index_jobs (
  id           TEXT PRIMARY KEY,
  status       TEXT NOT NULL,
  started_at   TEXT NOT NULL,
  finished_at  TEXT,
  files_parsed INTEGER DEFAULT 0,
  artifacts    INTEGER DEFAULT 0,
  pending_emb  INTEGER DEFAULT 0,
  done_emb     INTEGER DEFAULT 0,
  failed_emb   INTEGER DEFAULT 0
);
