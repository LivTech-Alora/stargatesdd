import type { ReportSearchEventRow, ReportSearchResult, ReportSearchSummary } from './report-search.js';

export type CompareSearchFormat = 'json' | 'md';

export type GoldenCompareStatus =
  | 'improved'
  | 'regressed'
  | 'unchanged_pass'
  | 'unchanged_fail'
  | 'added'
  | 'removed';

export interface GoldenCompareRow {
  goldenId: string;
  specialist: string | null;
  expectedPath: string | null;
  beforeHit: boolean | null;
  afterHit: boolean | null;
  beforeTopPaths: string[];
  afterTopPaths: string[];
  status: GoldenCompareStatus;
}

export interface CompareSearchSummary {
  before: Pick<ReportSearchSummary, 'eventCount' | 'expectedPathHitRate' | 'avgDurationMs'>;
  after: Pick<ReportSearchSummary, 'eventCount' | 'expectedPathHitRate' | 'avgDurationMs'>;
  improved: number;
  regressed: number;
  unchangedPass: number;
  unchangedFail: number;
  added: number;
  removed: number;
}

export interface CompareSearchResult {
  summary: CompareSearchSummary;
  goldens: GoldenCompareRow[];
}

function topPathsFromPayload(payload: Record<string, unknown>, max = 5): string[] {
  const topHits = Array.isArray(payload.topHits) ? payload.topHits : [];
  const paths: string[] = [];
  for (const hit of topHits) {
    if (!hit || typeof hit !== 'object') continue;
    const path = (hit as { path?: unknown }).path;
    if (typeof path === 'string' && path) paths.push(path);
    if (paths.length >= max) break;
  }
  return paths;
}

function expectedPathHit(payload: Record<string, unknown>): boolean | null {
  const expected = payload.expectedPath;
  if (typeof expected !== 'string' || !expected) return null;
  const needle = expected.replace(/\\/g, '/').toLowerCase();
  return topPathsFromPayload(payload).some((p) =>
    p.replace(/\\/g, '/').toLowerCase().includes(needle),
  );
}

/** Latest event per goldenId (report exports are newest-first). */
export function indexEventsByGoldenId(
  events: ReportSearchEventRow[],
): Map<string, ReportSearchEventRow> {
  const map = new Map<string, ReportSearchEventRow>();
  for (const e of events) {
    const id = e.payload.goldenId;
    if (typeof id !== 'string' || !id) continue;
    if (!map.has(id)) map.set(id, e);
  }
  return map;
}

function statusFor(
  beforeHit: boolean | null,
  afterHit: boolean | null,
): GoldenCompareStatus {
  if (beforeHit === null && afterHit !== null) return 'added';
  if (beforeHit !== null && afterHit === null) return 'removed';
  if (beforeHit === true && afterHit === false) return 'regressed';
  if (beforeHit === false && afterHit === true) return 'improved';
  if (beforeHit === true && afterHit === true) return 'unchanged_pass';
  return 'unchanged_fail';
}

/**
 * Structured before/after dump from two `report search` JSON results.
 * Lexical A/B only — no LLM scoring.
 */
export function compareSearchReports(
  before: ReportSearchResult,
  after: ReportSearchResult,
): CompareSearchResult {
  const beforeMap = indexEventsByGoldenId(before.events);
  const afterMap = indexEventsByGoldenId(after.events);
  const ids = [...new Set([...beforeMap.keys(), ...afterMap.keys()])].sort();

  const goldens: GoldenCompareRow[] = [];
  let improved = 0;
  let regressed = 0;
  let unchangedPass = 0;
  let unchangedFail = 0;
  let added = 0;
  let removed = 0;

  for (const goldenId of ids) {
    const b = beforeMap.get(goldenId);
    const a = afterMap.get(goldenId);
    const beforeHit = b ? expectedPathHit(b.payload) : null;
    const afterHit = a ? expectedPathHit(a.payload) : null;
    const status = statusFor(beforeHit, afterHit);
    if (status === 'improved') improved += 1;
    else if (status === 'regressed') regressed += 1;
    else if (status === 'unchanged_pass') unchangedPass += 1;
    else if (status === 'unchanged_fail') unchangedFail += 1;
    else if (status === 'added') added += 1;
    else if (status === 'removed') removed += 1;

    const expectedPath =
      (typeof a?.payload.expectedPath === 'string' && a.payload.expectedPath) ||
      (typeof b?.payload.expectedPath === 'string' && b.payload.expectedPath) ||
      null;

    goldens.push({
      goldenId,
      specialist: a?.specialist ?? b?.specialist ?? null,
      expectedPath,
      beforeHit,
      afterHit,
      beforeTopPaths: b ? topPathsFromPayload(b.payload) : [],
      afterTopPaths: a ? topPathsFromPayload(a.payload) : [],
      status,
    });
  }

  return {
    summary: {
      before: {
        eventCount: before.summary.eventCount,
        expectedPathHitRate: before.summary.expectedPathHitRate,
        avgDurationMs: before.summary.avgDurationMs,
      },
      after: {
        eventCount: after.summary.eventCount,
        expectedPathHitRate: after.summary.expectedPathHitRate,
        avgDurationMs: after.summary.avgDurationMs,
      },
      improved,
      regressed,
      unchangedPass,
      unchangedFail,
      added,
      removed,
    },
    goldens,
  };
}

function pct(rate: number | null): string {
  if (rate == null) return 'n/a';
  return `${(rate * 100).toFixed(0)}%`;
}

export function formatCompareSearchMd(result: CompareSearchResult): string {
  const { summary, goldens } = result;
  const lines: string[] = [
    '# Search telemetry A/B compare',
    '',
    `- Before hit rate: ${pct(summary.before.expectedPathHitRate)} (${summary.before.eventCount} events)`,
    `- After hit rate: ${pct(summary.after.expectedPathHitRate)} (${summary.after.eventCount} events)`,
    `- Improved: ${summary.improved} · Regressed: ${summary.regressed} · Pass: ${summary.unchangedPass} · Fail: ${summary.unchangedFail}`,
    '',
    '| goldenId | status | before hit | after hit | before top | after top |',
    '|----------|--------|------------|-----------|------------|-----------|',
  ];
  for (const g of goldens) {
    const beforeTop = g.beforeTopPaths.slice(0, 3).join(' · ') || '—';
    const afterTop = g.afterTopPaths.slice(0, 3).join(' · ') || '—';
    lines.push(
      `| ${g.goldenId} | ${g.status} | ${g.beforeHit ?? '—'} | ${g.afterHit ?? '—'} | ${beforeTop} | ${afterTop} |`,
    );
  }
  lines.push('');
  return lines.join('\n');
}

export function formatCompareSearch(
  result: CompareSearchResult,
  format: CompareSearchFormat,
): string {
  if (format === 'md') return formatCompareSearchMd(result);
  return JSON.stringify(result, null, 2);
}

/** Accept a full report JSON object (or already-typed result). */
export function asReportSearchResult(raw: unknown): ReportSearchResult {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Compare input must be a report search JSON object');
  }
  const obj = raw as Partial<ReportSearchResult>;
  if (!obj.summary || !Array.isArray(obj.events)) {
    throw new Error('Compare input missing summary/events (use `report search --format json`)');
  }
  return obj as ReportSearchResult;
}
