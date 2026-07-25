-- StarGate-SDD workspace telemetry schema (v1)

PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS events (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  type         TEXT NOT NULL,
  ts           TEXT NOT NULL,
  session_id   TEXT,
  tool         TEXT,
  repo         TEXT,
  specialist   TEXT,
  duration_ms  INTEGER,
  payload_json TEXT
);

CREATE INDEX IF NOT EXISTS idx_events_type ON events(type);
CREATE INDEX IF NOT EXISTS idx_events_ts ON events(ts);

CREATE TABLE IF NOT EXISTS queries (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  query_hash   TEXT NOT NULL,
  query_text   TEXT NOT NULL,
  mode         TEXT,
  repos        TEXT,
  result_count INTEGER,
  ts           TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS answers (
  id                    INTEGER PRIMARY KEY AUTOINCREMENT,
  query_id              INTEGER,
  answer_text           TEXT,
  generation_provider   TEXT,
  generation_model      TEXT,
  retrieval_latency_ms  INTEGER,
  total_latency_ms      INTEGER,
  ts                    TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (query_id) REFERENCES queries(id)
);

CREATE TABLE IF NOT EXISTS provider_calls (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  provider    TEXT NOT NULL,
  model       TEXT,
  kind        TEXT NOT NULL,
  tokens      INTEGER,
  latency_ms  INTEGER,
  success     INTEGER NOT NULL,
  error       TEXT,
  ts          TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS index_runs (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  repos        TEXT,
  files        INTEGER,
  embedded     INTEGER,
  failed       INTEGER,
  resumed      INTEGER DEFAULT 0,
  ts           TEXT NOT NULL DEFAULT (datetime('now'))
);
