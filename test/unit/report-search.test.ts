import { describe, it, expect } from 'vitest';
import {
  formatSearchReportMd,
  summarizeSearchEvents,
  type ReportSearchEventRow,
  type ReportSearchResult,
} from '../../src/application/report-search.js';
import { parseReportSearchArgs } from '../../src/adapters/cli/report-search.js';

function event(
  partial: Partial<ReportSearchEventRow> & { payload: Record<string, unknown> },
): ReportSearchEventRow {
  return {
    id: partial.id ?? 1,
    ts: partial.ts ?? '2026-07-27T12:00:00.000Z',
    specialist: partial.specialist ?? 'code',
    repo: partial.repo ?? '/repo',
    durationMs: partial.durationMs ?? 12,
    payload: partial.payload,
  };
}

describe('report-search formatting', () => {
  it('summarizes by specialist, goldenId, duration, and expectedPathHitRate', () => {
    const events = [
      event({
        id: 1,
        specialist: 'code',
        durationMs: 10,
        payload: {
          goldenId: 'C1',
          expectedPath: 'math',
          topHits: [{ path: 'src/math.ts', name: 'helloWorld', type: 'function', score: 1 }],
        },
      }),
      event({
        id: 2,
        specialist: 'text',
        durationMs: 30,
        payload: {
          goldenId: 'T1',
          expectedPath: 'README',
          topHits: [{ path: 'docs/guide.md', name: 'guide', type: 'markdown', score: 1 }],
        },
      }),
      event({
        id: 3,
        specialist: 'code',
        durationMs: 20,
        payload: {
          goldenId: 'C1',
          topHits: [{ path: 'src/other.ts', name: 'x', type: 'function', score: 1 }],
        },
      }),
    ];

    const summary = summarizeSearchEvents(events);
    expect(summary.eventCount).toBe(3);
    expect(summary.bySpecialist).toEqual({ code: 2, text: 1 });
    expect(summary.byGoldenId).toEqual({ C1: 2, T1: 1 });
    expect(summary.avgDurationMs).toBe(20);
    // Only events with expectedPath: C1 hit, T1 miss → 50%
    expect(summary.expectedPathHitRate).toBe(0.5);
  });

  it('formats markdown with summary and top paths', () => {
    const result: ReportSearchResult = {
      workspaceRoot: '/ws',
      dbPath: '/ws/.StarGate-SDD/telemetry.sqlite',
      summary: {
        eventCount: 1,
        bySpecialist: { code: 1 },
        byGoldenId: { C1: 1 },
        avgDurationMs: 15,
        expectedPathHitRate: 1,
      },
      events: [
        event({
          payload: {
            query: 'helloWorld',
            mode: 'lexical',
            runLabel: 'before',
            goldenId: 'C1',
            topHits: [{ path: 'src/math.ts', name: 'helloWorld', type: 'function', score: 2 }],
          },
        }),
      ],
    };
    const md = formatSearchReportMd(result);
    expect(md).toContain('# Search telemetry report');
    expect(md).toContain('C1: 1');
    expect(md).toContain('src/math.ts');
    expect(md).toContain('helloWorld');
  });
});

describe('parseReportSearchArgs', () => {
  it('parses supported flags', () => {
    const args = parseReportSearchArgs([
      '--format',
      'md',
      '--workspace',
      'C:/ws',
      '--since',
      '2026-07-27T00:00:00',
      '--mode',
      'lexical',
      '--specialist',
      'code',
      '--run-label',
      'before',
      '--limit',
      '25',
    ]);
    expect(args).toEqual({
      format: 'md',
      workspace: 'C:/ws',
      since: '2026-07-27T00:00:00',
      mode: 'lexical',
      specialist: 'code',
      runLabel: 'before',
      limit: 25,
    });
  });
});
