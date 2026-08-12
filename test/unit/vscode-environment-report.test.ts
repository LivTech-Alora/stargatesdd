/**
 * Unit tests for VS Code Environment report helpers
 * (path merge, status extras, totals).
 */
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  annotateIndexUnits,
  candidateRoots,
  formatExtraRootsCsv,
  formatIndexTotalsLine,
  normalizeRootKey,
  parseStatusRepos,
  statusCompanionRoots,
  summarizeIndexTotals,
  type IndexUnitView,
} from '../../extensions/vscode-stargate-status/src/environment.js';
import { buildPlainTextReport } from '../../extensions/vscode-stargate-status/src/environment-panel.js';
import type { EnvironmentSnapshot } from '../../extensions/vscode-stargate-status/src/environment.js';

describe('normalizeRootKey', () => {
  it('collapses Windows slash/case variants to one key', () => {
    const a = normalizeRootKey('c:\\Repo\\alora-plus');
    const b = normalizeRootKey('C:/Repo/alora-plus');
    const c = normalizeRootKey('C:\\Repo\\alora-plus\\');
    expect(a).toBe(b);
    expect(a).toBe(normalizeRootKey(path.resolve('C:/Repo/alora-plus')));
    // Trailing slash after resolve may differ by platform; keys still match when both resolved.
    expect(normalizeRootKey(path.resolve(c))).toBe(normalizeRootKey(path.resolve(a)));
  });
});

describe('candidateRoots', () => {
  it('unions workspace, primary, extras, epic and dedupes by normalized key', () => {
    const roots = candidateRoots(
      ['C:\\Repo\\alora-plus', 'C:/Repo/aloradatabase'],
      'C:/Repo/alora-plus',
      ['c:\\Repo\\alora-plus-ui', 'C:/Repo/alora-plus'],
      'C:/Repo/workspaces/ALORAMVC-35629',
    );
    const keys = roots.map(normalizeRootKey);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toContain(normalizeRootKey('C:/Repo/alora-plus'));
    expect(keys).toContain(normalizeRootKey('C:/Repo/aloradatabase'));
    expect(keys).toContain(normalizeRootKey('C:/Repo/alora-plus-ui'));
    expect(keys).toContain(normalizeRootKey('C:/Repo/workspaces/ALORAMVC-35629'));
    expect(keys.filter((k) => k === normalizeRootKey('C:/Repo/alora-plus'))).toHaveLength(1);
  });
});

describe('statusCompanionRoots', () => {
  it('excludes primary and dedupes workspace + active extras', () => {
    const companions = statusCompanionRoots(
      ['C:\\Repo\\alora-plus', 'C:/Repo/aloradatabase'],
      'C:/Repo/alora-plus',
      ['c:\\Repo\\alora-plus-ui', 'C:/Repo/alora-plus'],
    );
    const keys = companions.map(normalizeRootKey);
    expect(keys).not.toContain(normalizeRootKey('C:/Repo/alora-plus'));
    expect(keys).toContain(normalizeRootKey('C:/Repo/aloradatabase'));
    expect(keys).toContain(normalizeRootKey('C:/Repo/alora-plus-ui'));
    expect(formatExtraRootsCsv(companions)).toMatch(/aloradatabase/);
    expect(formatExtraRootsCsv(companions)).not.toMatch(/\\/);
  });
});

describe('parseStatusRepos', () => {
  it('merges slash-variant fallback and status rows without duplicates', () => {
    const fallback = ['c:\\Repo\\alora-plus', 'C:/Repo/aloradatabase'];
    const statusJson = {
      repos: [
        {
          path: 'C:/Repo/alora-plus',
          fileCount: 100,
          artifactCount: 200,
          lexicalReady: true,
        },
        {
          path: 'C:/Repo/aloradatabase',
          fileCount: 10,
          artifactCount: 20,
          lexicalReady: true,
        },
      ],
    };
    const units = parseStatusRepos(statusJson, fallback);
    expect(units).toHaveLength(2);
    const plus = units.find((u) => normalizeRootKey(u.root) === normalizeRootKey('C:/Repo/alora-plus'));
    expect(plus?.fileCount).toBe(100);
    expect(plus?.artifactCount).toBe(200);
    expect(plus?.lexicalReady).toBe(true);
  });

  it('keeps present-only n/a when status omits metrics', () => {
    const units = parseStatusRepos({ repos: [] }, ['C:/Repo/only-present']);
    expect(units).toHaveLength(1);
    expect(units[0]!.fileCount).toBeUndefined();
    expect(units[0]!.artifactCount).toBeUndefined();
  });

  it('parses satellite mounts on a parent unit', () => {
    const units = parseStatusRepos(
      {
        repos: [
          {
            path: 'C:/Repo/alora-plus',
            fileCount: 10,
            artifactCount: 20,
            lexicalReady: true,
            mounts: [
              { id: 'AloraBP', path: 'C:/Repo/aloraclassic/AloraBP' },
              { id: 'AloraDL', path: 'C:/Repo/aloraclassic/AloraDL' },
            ],
          },
        ],
      },
      ['C:/Repo/alora-plus'],
    );
    const plus = units[0]!;
    expect(plus.mounts).toEqual([
      { id: 'AloraBP', path: 'C:/Repo/aloraclassic/AloraBP' },
      { id: 'AloraDL', path: 'C:/Repo/aloraclassic/AloraDL' },
    ]);
  });
});

describe('annotateIndexUnits', () => {
  it('tags primary/extra/epic and sorts primary first', () => {
    const units = annotateIndexUnits(
      [
        {
          root: 'C:/Repo/aloradatabase',
          indexSqlite: 'x',
          present: true,
        },
        {
          root: 'C:/Repo/alora-plus',
          indexSqlite: 'y',
          present: true,
          mounts: [{ id: 'AloraBP', path: 'C:/Repo/aloraclassic/AloraBP' }],
        },
        {
          root: 'C:/Repo/workspaces/EPIC',
          indexSqlite: 'z',
          present: true,
        },
      ],
      {
        primaryRoot: 'C:/Repo/alora-plus',
        extraRoots: ['C:/Repo/aloradatabase', 'C:/Repo/alora-central-documentation'],
        epicRoot: 'C:/Repo/workspaces/EPIC',
        workspaceFolders: [],
      },
    );
    expect(units[0]!.roles).toContain('primary');
    expect(units[0]!.inActiveContext).toBe(true);
    expect(units[0]!.mounts?.[0]?.id).toBe('AloraBP');
    expect(units.find((u) => u.root.includes('aloradatabase'))?.roles).toContain('extra');
    expect(units.find((u) => u.root.includes('EPIC'))?.roles).toContain('epic');
  });
});

describe('index totals', () => {
  it('sums defined metrics and reports withMetrics/total', () => {
    const units: IndexUnitView[] = [
      {
        root: 'a',
        indexSqlite: 'a/.StarGate-SDD/index.sqlite',
        present: true,
        fileCount: 100,
        artifactCount: 200,
      },
      {
        root: 'b',
        indexSqlite: 'b/.StarGate-SDD/index.sqlite',
        present: true,
        fileCount: 50,
        artifactCount: 75,
      },
      {
        root: 'c',
        indexSqlite: 'c/.StarGate-SDD/index.sqlite',
        present: true,
      },
    ];
    expect(summarizeIndexTotals(units)).toEqual({
      fileCount: 150,
      artifactCount: 275,
      withMetrics: 2,
      total: 3,
    });
    expect(formatIndexTotalsLine(units)).toBe(
      'Totals: 150 files, 275 artifacts across 2/3 roots with status',
    );
  });
});

describe('buildPlainTextReport totals', () => {
  it('includes totals line under Index / status', () => {
    const snap = {
      traffic: 'green',
      registered: true,
      mcpHits: [],
      doctorOk: true,
      doctorDetail: 'ok',
      doctorFull: 'ok',
      home: 'C:/Repo/StarGate-SDD',
      cliNode: null,
      activeContext: {
        path: 'C:/Users/x/.stargate/active-context.json',
        epicRoot: 'C:/Repo/workspaces/EPIC',
        primaryRoot: 'C:/Repo/alora-plus',
        extraRoots: ['C:/Repo/aloradatabase', 'C:/Repo/alora-central-documentation'],
        activatedAt: '2026-08-09T00:00:00.000Z',
        source: 'verify-stargate',
        codeProfile: 'alora',
        ageLabel: '3d ago',
        raw: null,
      },
      indexUnits: [
        {
          root: 'C:/Repo/alora-plus',
          indexSqlite: 'C:/Repo/alora-plus/.StarGate-SDD/index.sqlite',
          present: true,
          fileCount: 10,
          artifactCount: 20,
          lexicalReady: true,
          roles: ['primary'],
          inActiveContext: true,
          mounts: [
            { id: 'AloraBP', path: 'C:/Repo/aloraclassic/AloraBP' },
            { id: 'AloraDL', path: 'C:/Repo/aloraclassic/AloraDL' },
          ],
        },
        {
          root: 'C:/Repo/aloradatabase',
          indexSqlite: 'C:/Repo/aloradatabase/.StarGate-SDD/index.sqlite',
          present: true,
          roles: ['extra'],
          inActiveContext: true,
        },
      ],
      statusJson: null,
      statusRaw: null,
      statusError: null,
      telemetry: { state: 'missing', pathsTried: [], message: 'No telemetry yet' },
      tools: [],
      resolvedAt: '2026-08-08T00:00:00.000Z',
    } as unknown as EnvironmentSnapshot;

    const report = buildPlainTextReport(snap);
    expect(report).toContain('Totals: 10 files, 20 artifacts across 1/2 roots with status');
    expect(report).toContain('[PRIMARY]');
    expect(report).toContain('MOUNT `AloraBP`');
    expect(report).toContain('alora-central-documentation');
    expect(report).toContain('no global shared index');
    expect(report.match(/alora-plus/g)?.length).toBeGreaterThanOrEqual(1);
  });
});
