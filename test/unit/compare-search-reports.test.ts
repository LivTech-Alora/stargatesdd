import { describe, it, expect } from 'vitest';
import {
  compareSearchReports,
  formatCompareSearchMd,
  indexEventsByGoldenId,
} from '../../src/application/compare-search-reports.js';
import { parseReportCompareArgs } from '../../src/adapters/cli/report-compare.js';
import type { ReportSearchEventRow, ReportSearchResult } from '../../src/application/report-search.js';

function event(
  partial: Partial<ReportSearchEventRow> & { payload: Record<string, unknown> },
): ReportSearchEventRow {
  return {
    id: partial.id ?? 1,
    ts: partial.ts ?? '2026-07-28T12:00:00.000Z',
    specialist: partial.specialist ?? 'code',
    repo: partial.repo ?? '/repo',
    durationMs: partial.durationMs ?? 10,
    payload: partial.payload,
  };
}

function report(events: ReportSearchEventRow[], hitRate: number | null): ReportSearchResult {
  return {
    workspaceRoot: '/ws',
    dbPath: '/ws/.StarGate-SDD/telemetry.sqlite',
    summary: {
      eventCount: events.length,
      bySpecialist: {},
      byGoldenId: {},
      avgDurationMs: 10,
      expectedPathHitRate: hitRate,
    },
    events,
  };
}

describe('compare-search-reports', () => {
  it('indexes latest event per goldenId', () => {
    const map = indexEventsByGoldenId([
      event({ id: 2, payload: { goldenId: 'T1', topHits: [{ path: 'a.md' }] } }),
      event({ id: 1, payload: { goldenId: 'T1', topHits: [{ path: 'b.md' }] } }),
    ]);
    expect(map.get('T1')?.id).toBe(2);
  });

  it('marks improved / regressed / unchanged goldens', () => {
    const before = report(
      [
        event({
          payload: {
            goldenId: 'T1',
            expectedPath: 'README.md',
            topHits: [{ path: 'docs/other.md' }],
          },
        }),
        event({
          specialist: 'code',
          payload: {
            goldenId: 'C1',
            expectedPath: 'src/search.ts',
            topHits: [{ path: 'src/search.ts' }],
          },
        }),
        event({
          payload: {
            goldenId: 'T2',
            expectedPath: 'guide.md',
            topHits: [{ path: 'guide.md' }],
          },
        }),
      ],
      0.67,
    );
    const after = report(
      [
        event({
          payload: {
            goldenId: 'T1',
            expectedPath: 'README.md',
            topHits: [{ path: 'README.md' }],
          },
        }),
        event({
          specialist: 'code',
          payload: {
            goldenId: 'C1',
            expectedPath: 'src/search.ts',
            topHits: [{ path: 'src/other.ts' }],
          },
        }),
        event({
          payload: {
            goldenId: 'T2',
            expectedPath: 'guide.md',
            topHits: [{ path: 'guide.md' }],
          },
        }),
      ],
      0.67,
    );

    const cmp = compareSearchReports(before, after);
    expect(cmp.summary.improved).toBe(1);
    expect(cmp.summary.regressed).toBe(1);
    expect(cmp.summary.unchangedPass).toBe(1);
    expect(cmp.goldens.find((g) => g.goldenId === 'T1')?.status).toBe('improved');
    expect(cmp.goldens.find((g) => g.goldenId === 'C1')?.status).toBe('regressed');
    expect(cmp.goldens.find((g) => g.goldenId === 'T2')?.status).toBe('unchanged_pass');
  });

  it('formats markdown with hit-rate summary', () => {
    const cmp = compareSearchReports(
      report(
        [
          event({
            payload: {
              goldenId: 'T1',
              expectedPath: 'README.md',
              topHits: [{ path: 'README.md' }],
            },
          }),
        ],
        1,
      ),
      report(
        [
          event({
            payload: {
              goldenId: 'T1',
              expectedPath: 'README.md',
              topHits: [{ path: 'README.md' }],
            },
          }),
        ],
        1,
      ),
    );
    const md = formatCompareSearchMd(cmp);
    expect(md).toContain('# Search telemetry A/B compare');
    expect(md).toContain('T1');
    expect(md).toContain('unchanged_pass');
  });
});

describe('parseReportCompareArgs', () => {
  it('parses before/after/format', () => {
    expect(
      parseReportCompareArgs([
        '--before',
        'runs/before.json',
        '--after',
        'runs/after.json',
        '--format',
        'md',
      ]),
    ).toEqual({
      format: 'md',
      before: 'runs/before.json',
      after: 'runs/after.json',
    });
  });

  it('requires --before and --after', () => {
    expect(() => parseReportCompareArgs([])).toThrow(/--before/);
    expect(() => parseReportCompareArgs(['--before', 'a.json'])).toThrow(/--after/);
  });
});
