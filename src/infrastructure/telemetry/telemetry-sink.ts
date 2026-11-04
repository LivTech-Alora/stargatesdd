import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import type { StarGateConfig } from '../../domain/config.js';
import type { TelemetryEvent, TelemetryStatus } from '../../domain/types.js';
import type { TelemetrySink } from '../../domain/ports.js';
import { telemetryDbPath, INDEX_DIR } from '../../domain/config.js';
import { resolveRepoPath } from '../utils.js';
import { locationHome } from '../../domain/index-unit.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA = fs.readFileSync(path.join(__dirname, '../sqlite/telemetry-schema.sql'), 'utf8');

export class NullTelemetrySink implements TelemetrySink {
  record(_event: TelemetryEvent): void {}
}

export class InMemoryTelemetrySink implements TelemetrySink {
  events: TelemetryEvent[] = [];
  record(event: TelemetryEvent): void {
    this.events.push(event);
  }
}

export class SqliteTelemetrySink implements TelemetrySink {
  private buffer: TelemetryEvent[] = [];
  private db: Database.Database | null = null;
  private flushTimer: ReturnType<typeof setInterval> | null = null;
  private sessionId = `sess-${Date.now()}`;

  /** `home`: folder whose `.StarGate-SDD/` holds telemetry (default: location of the cwd). */
  constructor(
    private config: StarGateConfig,
    private home: string = locationHome(),
  ) {
    if (config.telemetry.enabled) {
      this.startFlusher();
    }
  }

  private ensureDb(): Database.Database {
    if (this.db) return this.db;
    const ws = resolveRepoPath(this.home);
    const dir = path.join(ws, INDEX_DIR);
    fs.mkdirSync(dir, { recursive: true });
    const dbFile = telemetryDbPath(ws);
    this.db = new Database(dbFile);
    this.db.exec(SCHEMA);
    return this.db;
  }

  record(event: TelemetryEvent): void {
    try {
      this.buffer.push({
        ...event,
        sessionId: event.sessionId ?? this.sessionId,
      });
      if (this.buffer.length >= this.config.telemetry.flushBatchSize) {
        void this.flush();
      }
    } catch {
      // never throw
    }
  }

  private startFlusher(): void {
    this.flushTimer = setInterval(() => {
      void this.flush();
    }, this.config.telemetry.flushIntervalMs);
    if (this.flushTimer.unref) this.flushTimer.unref();
  }

  async flush(): Promise<void> {
    if (!this.buffer.length) return;
    const batch = this.buffer.splice(0, this.config.telemetry.flushBatchSize);
    try {
      const db = this.ensureDb();
      const insert = db.prepare(`
        INSERT INTO events(type, ts, session_id, tool, repo, specialist, duration_ms, payload_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const tx = db.transaction(() => {
        for (const e of batch) {
          insert.run(
            e.type,
            e.ts,
            e.sessionId ?? null,
            e.tool ?? null,
            e.repo ?? null,
            e.specialist ?? null,
            e.durationMs ?? null,
            e.payload ? JSON.stringify(e.payload) : null,
          );

          if (e.type === 'answer' && e.payload) {
            db.prepare(`
              INSERT INTO answers(answer_text, generation_provider, generation_model, retrieval_latency_ms, total_latency_ms)
              VALUES (?, ?, ?, ?, ?)
            `).run(
              e.payload.answerText ?? null,
              e.payload.generationProvider ?? null,
              e.payload.generationModel ?? null,
              e.payload.retrievalLatencyMs ?? null,
              e.payload.totalLatencyMs ?? null,
            );
          }

          if (e.type === 'provider_call' && e.payload) {
            db.prepare(`
              INSERT INTO provider_calls(provider, model, kind, latency_ms, success, error)
              VALUES (?, ?, ?, ?, ?, ?)
            `).run(
              e.payload.provider ?? 'unknown',
              e.payload.model ?? null,
              e.payload.kind ?? 'unknown',
              e.payload.latencyMs ?? null,
              e.payload.success === false ? 0 : 1,
              e.payload.error ?? null,
            );
          }

          if (e.type === 'index_run' && e.payload) {
            db.prepare(`
              INSERT INTO index_runs(repos, files, embedded, failed, resumed)
              VALUES (?, ?, ?, ?, ?)
            `).run(
              e.repo ?? null,
              e.payload.artifactsWritten ?? null,
              e.payload.embeddingsDone ?? null,
              e.payload.embeddingsFailed ?? null,
              e.payload.resumed ? 1 : 0,
            );
          }
        }
      });
      tx();
    } catch {
      // best-effort — drop batch on failure
    }
  }

  getStatus(): TelemetryStatus {
    try {
      const db = this.ensureDb();
      const eventCount = (db.prepare('SELECT COUNT(*) as n FROM events').get() as { n: number }).n;
      const failed = (db.prepare(`SELECT COUNT(*) as n FROM provider_calls WHERE success = 0`).get() as { n: number }).n;
      const total = (db.prepare('SELECT COUNT(*) as n FROM provider_calls').get() as { n: number }).n;
      return {
        eventCount,
        pendingBuffer: this.buffer.length,
        failedProviderRate: total ? failed / total : 0,
      };
    } catch {
      return { eventCount: 0, pendingBuffer: this.buffer.length };
    }
  }

  shutdown(): void {
    if (this.flushTimer) clearInterval(this.flushTimer);
    void this.flush();
    this.db?.close();
  }
}
