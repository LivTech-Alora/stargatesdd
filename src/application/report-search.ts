import fs from 'node:fs';
import Database from 'better-sqlite3';
import { telemetryDbPath } from '../domain/config.js';
import type { TelemetrySink } from '../domain/ports.js';

export type ReportSearchFormat = 'json' | 'md';

export interface ReportSearchOptions {
  workspaceRoot: string;
  format: ReportSearchFormat;
  since?: string;
  mode?: string;
  specialist?: string;
  runLabel?: string;
  limit?: number;
}

export interface ReportSearchEventRow {
  id: number;
  ts: string;
  specialist: string | null;
  repo: string | null;
  durationMs: number | null;
  payload: Record<string, unknown>;
}

export interface ReportSearchSummary {
  eventCount: number;
  bySpecialist: Record<string, number>;
  byGoldenId: Record<string, number>;
  avgDurationMs: number | null;
  /** Fraction of tagged events whose topHits path contains expectedPath. */
  expectedPathHitRate: number | null;
}

export interface ReportSearchResult {
  workspaceRoot: string;
  dbPath: string;
  summary: ReportSearchSummary;
  events: ReportSearchEventRow[];
}

interface DbEventRow {
  id: number;
  ts: string;
  specialist: string | null;
  repo: string | null;
  duration_ms: number | null;
  payload_json: string | null;
}

function parsePayload(raw: string | null): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function pathMatchesExpected(payload: Record<string, unknown>): boolean | null {
  const expected = payload.expectedPath;
  if (typeof expected !== 'string' || !expected) return null;
  const topHits = payload.topHits;
  if (!Array.isArray(topHits)) return false;
  const needle = expected.replace(/\\/g, '/').toLowerCase();
  return topHits.some((hit) => {
    if (!hit || typeof hit !== 'object') return false;
    const path = (hit as { path?: unknown }).path;
    if (typeof path !== 'string') return false;
    return path.replace(/\\/g, '/').toLowerCase().includes(needle);
  });
}

export function summarizeSearchEvents(events: ReportSearchEventRow[]): ReportSearchSummary {
  const bySpecialist: Record<string, number> = {};
  const byGoldenId: Record<string, number> = {};
  let durationSum = 0;
  let durationN = 0;
  let expectedTagged = 0;
  let expectedHits = 0;

  for (const e of events) {
    const specialistKey = e.specialist ?? 'unknown';
    bySpecialist[specialistKey] = (bySpecialist[specialistKey] ?? 0) + 1;

    const goldenId = e.payload.goldenId;
    if (typeof goldenId === 'string' && goldenId) {
      byGoldenId[goldenId] = (byGoldenId[goldenId] ?? 0) + 1;
    }

    if (typeof e.durationMs === 'number') {
      durationSum += e.durationMs;
      durationN += 1;
    }

    const match = pathMatchesExpected(e.payload);
    if (match !== null) {
      expectedTagged += 1;
      if (match) expectedHits += 1;
    }
  }

  return {
    eventCount: events.length,
    bySpecialist,
    byGoldenId,
    avgDurationMs: durationN ? durationSum / durationN : null,
    expectedPathHitRate: expectedTagged ? expectedHits / expectedTagged : null,
  };
}

export function formatSearchReportMd(result: ReportSearchResult): string {
  const { summary, events } = result;
  const lines: string[] = [
    '# Search telemetry report',
    '',
    `- Workspace: \`${result.workspaceRoot}\``,
    `- DB: \`${result.dbPath}\``,
    `- Events: ${summary.eventCount}`,
    `- Avg duration (ms): ${summary.avgDurationMs == null ? 'n/a' : summary.avgDurationMs.toFixed(1)}`,
    `- Expected-path hit rate: ${
      summary.expectedPathHitRate == null
        ? 'n/a'
        : `${(summary.expectedPathHitRate * 100).toFixed(0)}%`
    }`,
    '',
    '## By specialist',
    '',
  ];
  for (const [k, v] of Object.entries(summary.bySpecialist)) {
    lines.push(`- ${k}: ${v}`);
  }
  if (!Object.keys(summary.bySpecialist).length) lines.push('- (none)');

  lines.push('', '## By goldenId', '');
  for (const [k, v] of Object.entries(summary.byGoldenId)) {
    lines.push(`- ${k}: ${v}`);
  }
  if (!Object.keys(summary.byGoldenId).length) lines.push('- (none)');

  lines.push('', '## Events', '');
  for (const e of events) {
    const query = typeof e.payload.query === 'string' ? e.payload.query : '';
    const mode = typeof e.payload.mode === 'string' ? e.payload.mode : '';
    const runLabel = typeof e.payload.runLabel === 'string' ? e.payload.runLabel : '';
    const goldenId = typeof e.payload.goldenId === 'string' ? e.payload.goldenId : '';
    const topHits = Array.isArray(e.payload.topHits) ? e.payload.topHits : [];
    const paths = topHits
      .map((h) => {
        if (!h || typeof h !== 'object') return '';
        const p = (h as { path?: unknown }).path;
        return typeof p === 'string' ? p : '';
      })
      .filter(Boolean)
      .slice(0, 5);
    lines.push(
      `### #${e.id} ${e.ts} · ${e.specialist ?? '?'} · ${mode}${runLabel ? ` · ${runLabel}` : ''}${goldenId ? ` · ${goldenId}` : ''}`,
    );
    lines.push(`- query: ${query}`);
    lines.push(`- durationMs: ${e.durationMs ?? 'n/a'}`);
    lines.push(`- top paths: ${paths.length ? paths.join(' | ') : '(none)'}`);
    lines.push('');
  }

  return lines.join('\n').trimEnd() + '\n';
}

export function formatSearchReport(
  result: ReportSearchResult,
  format: ReportSearchFormat,
): string {
  if (format === 'md') return formatSearchReportMd(result);
  return JSON.stringify(result, null, 2);
}

/**
 * Read retrieval events from workspace telemetry.sqlite (events-only).
 * Optionally flush a live sink first so buffered MCP events are visible.
 */
export async function reportSearch(
  options: ReportSearchOptions,
  sink?: TelemetrySink,
): Promise<ReportSearchResult> {
  if (sink?.flush) {
    await sink.flush();
  }

  const dbPath = telemetryDbPath(options.workspaceRoot);
  if (!fs.existsSync(dbPath)) {
    return {
      workspaceRoot: options.workspaceRoot,
      dbPath,
      summary: {
        eventCount: 0,
        bySpecialist: {},
        byGoldenId: {},
        avgDurationMs: null,
        expectedPathHitRate: null,
      },
      events: [],
    };
  }

  const limit = options.limit ?? 100;
  const clauses = [`type = 'retrieval'`];
  const params: unknown[] = [];

  if (options.since) {
    clauses.push('ts >= ?');
    params.push(options.since);
  }
  if (options.specialist) {
    clauses.push('specialist = ?');
    params.push(options.specialist);
  }
  if (options.mode) {
    clauses.push(`json_extract(payload_json, '$.mode') = ?`);
    params.push(options.mode);
  }
  if (options.runLabel) {
    clauses.push(`json_extract(payload_json, '$.runLabel') = ?`);
    params.push(options.runLabel);
  }

  const sql = `
    SELECT id, ts, specialist, repo, duration_ms, payload_json
    FROM events
    WHERE ${clauses.join(' AND ')}
    ORDER BY id DESC
    LIMIT ?
  `;
  params.push(limit);

  const db = new Database(dbPath, { readonly: true, fileMustExist: true });
  try {
    const rows = db.prepare(sql).all(...params) as DbEventRow[];
    const events: ReportSearchEventRow[] = rows.map((r) => ({
      id: r.id,
      ts: r.ts,
      specialist: r.specialist,
      repo: r.repo,
      durationMs: r.duration_ms,
      payload: parsePayload(r.payload_json),
    }));
    return {
      workspaceRoot: options.workspaceRoot,
      dbPath,
      summary: summarizeSearchEvents(events),
      events,
    };
  } finally {
    db.close();
  }
}
