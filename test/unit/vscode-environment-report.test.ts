/**
 * Unit tests for VS Code Environment report helpers
 * (path merge, per-folder index roots, totals).
 */
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  annotateIndexUnits,
  candidateRoots,
  folderStatusFromJson,
  formatIndexRootsPlain,
  formatIndexTotalsLine,
  formatMcpHitLabel,
  mergeFolderUnits,
  normalizeRootKey,
  parseStatusRepos,
  parseStatusRoots,
  summarizeIndexTotals,
  telemetryRoots,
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
  it('unions workspace folders and resolved roots, deduped by normalized key', () => {
    const roots = candidateRoots(
      ['C:\\Repo\\alora-plus', 'C:/Repo/aloradatabase'],
      ['c:\\Repo\\alora-plus', 'C:/Repo/workspaces/ALORAMVC-35629'],
    );
    const keys = roots.map(normalizeRootKey);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toContain(normalizeRootKey('C:/Repo/aloradatabase'));
    expect(keys).toContain(normalizeRootKey('C:/Repo/workspaces/ALORAMVC-35629'));
    expect(keys.filter((k) => k === normalizeRootKey('C:/Repo/alora-plus'))).toHaveLength(1);
  });
});

const EPIC_STATUS = {
  workspaceRoot: 'C:/Repo/alora-plus',
  roots: {
    tier: 'discovery_config',
    anchor: 'C:/Repo/workspaces/EPIC',
    discoveryPath: 'C:/Repo/workspaces/EPIC/.StarGate-SDD/discovery.json',
    reason: 'discovery.json found walking up from cwd',
  },
  repos: [
    { path: 'C:/Repo/alora-plus', fileCount: 10, artifactCount: 20, lexicalReady: true },
    { path: 'C:/Repo/aloradatabase', fileCount: 5, artifactCount: 6, lexicalReady: true },
  ],
};

describe('parseStatusRoots / folderStatusFromJson', () => {
  it('reads tier, anchor, discoveryPath and reason from status.roots', () => {
    expect(parseStatusRoots(EPIC_STATUS)).toEqual(EPIC_STATUS.roots);
    expect(parseStatusRoots({ repos: [] })).toBeNull();
    expect(parseStatusRoots(null)).toBeNull();
  });

  it('collects workspaceRoot and unit roots for one folder run', () => {
    const view = folderStatusFromJson('C:/Repo/workspaces/EPIC', EPIC_STATUS, '{}', null);
    expect(view.roots?.tier).toBe('discovery_config');
    expect(normalizeRootKey(view.workspaceRoot!)).toBe(normalizeRootKey('C:/Repo/alora-plus'));
    expect(view.unitRoots.map(normalizeRootKey)).toEqual([
      normalizeRootKey('C:/Repo/alora-plus'),
      normalizeRootKey('C:/Repo/aloradatabase'),
    ]);
  });

  it('keeps the error and no units when status failed', () => {
    const view = folderStatusFromJson('C:/Repo/broken', null, null, 'status exit 1');
    expect(view.roots).toBeNull();
    expect(view.unitRoots).toEqual([]);
    expect(formatIndexRootsPlain([view]).join('\n')).toContain('status failed: status exit 1');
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

describe('annotateIndexUnits / mergeFolderUnits', () => {
  it('marks units returned by a folder run as in scope and sorts them first', () => {
    const epic = folderStatusFromJson('C:/Repo/workspaces/EPIC', EPIC_STATUS, '{}', null);
    const empty = folderStatusFromJson('C:/Repo/scratch', { repos: [] }, '{}', null);
    const units = annotateIndexUnits(mergeFolderUnits([empty, epic]), [empty, epic]);

    expect(units).toHaveLength(3);
    expect(units[0]!.inScope).toBe(true);
    expect(units[1]!.inScope).toBe(true);
    const probe = units.find((u) => normalizeRootKey(u.root) === normalizeRootKey('C:/Repo/scratch'));
    expect(probe?.inScope).toBe(false);
    expect(units[2]).toBe(probe);
    const db = units.find((u) => u.root.includes('aloradatabase'));
    expect(db?.fileCount).toBe(5);
    expect(db?.scopeFolders?.map(normalizeRootKey)).toEqual([
      normalizeRootKey('C:/Repo/workspaces/EPIC'),
    ]);
  });

  it('dedupes a unit returned by two folders and lists both folders', () => {
    const a = folderStatusFromJson('C:/Repo/workspaces/EPIC', EPIC_STATUS, '{}', null);
    const b = folderStatusFromJson(
      'C:/Repo/alora-plus',
      { workspaceRoot: 'C:/Repo/alora-plus', repos: [{ path: 'c:\\Repo\\alora-plus' }] },
      '{}',
      null,
    );
    const units = annotateIndexUnits(mergeFolderUnits([a, b]), [a, b]);
    const plus = units.filter((u) => normalizeRootKey(u.root) === normalizeRootKey('C:/Repo/alora-plus'));
    expect(plus).toHaveLength(1);
    expect(plus[0]!.scopeFolders).toHaveLength(2);
    expect(plus[0]!.fileCount).toBe(10);
  });

  it('looks for telemetry under each resolved workspaceRoot (folder when status failed)', () => {
    const a = folderStatusFromJson('C:/Repo/workspaces/EPIC', EPIC_STATUS, '{}', null);
    const b = folderStatusFromJson('C:/Repo/broken', null, null, 'boom');
    expect(telemetryRoots([a, b]).map(normalizeRootKey)).toEqual([
      normalizeRootKey('C:/Repo/alora-plus'),
      normalizeRootKey('C:/Repo/broken'),
    ]);
  });
});

describe('formatMcpHitLabel', () => {
  it('labels project-scope entries as legacy with the setup removal hint', () => {
    const label = formatMcpHitLabel({
      scope: 'legacy-project',
      path: 'C:/Repo/alora-plus/.mcp.json',
      bagKey: 'mcpServers',
    });
    expect(label).toMatch(/^legacy project:/);
    expect(label).toContain('npx github:LivTech-Alora/stargatesdd setup');
    expect(
      formatMcpHitLabel({ scope: 'user', path: 'C:/Users/x/.claude.json', bagKey: 'mcpServers' }),
    ).toMatch(/^user:/);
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
  it('includes index roots and totals line under Index / status', () => {
    const epic = folderStatusFromJson('C:/Repo/workspaces/EPIC', EPIC_STATUS, '{"repos":[]}', null);
    const snap = {
      traffic: 'green',
      registered: true,
      mcpHits: [],
      doctorOk: true,
      doctorDetail: 'ok',
      doctorFull: 'ok',
      home: 'C:/Users/x/.stargate/app/current',
      cliNode: null,
      folderStatuses: [epic],
      indexUnits: [
        {
          root: 'C:/Repo/alora-plus',
          indexSqlite: 'C:/Repo/alora-plus/.StarGate-SDD/index.sqlite',
          present: true,
          fileCount: 10,
          artifactCount: 20,
          lexicalReady: true,
          inScope: true,
          scopeFolders: ['C:/Repo/workspaces/EPIC'],
          mounts: [
            { id: 'AloraBP', path: 'C:/Repo/aloraclassic/AloraBP' },
            { id: 'AloraDL', path: 'C:/Repo/aloraclassic/AloraDL' },
          ],
        },
        {
          root: 'C:/Repo/aloradatabase',
          indexSqlite: 'C:/Repo/aloradatabase/.StarGate-SDD/index.sqlite',
          present: true,
          inScope: true,
          scopeFolders: ['C:/Repo/workspaces/EPIC'],
        },
      ],
      telemetry: { state: 'missing', pathsTried: [], message: 'No telemetry yet' },
      tools: [],
      resolvedAt: '2026-08-08T00:00:00.000Z',
    } as unknown as EnvironmentSnapshot;

    const report = buildPlainTextReport(snap);
    expect(report).toContain('Totals: 10 files, 20 artifacts across 1/2 roots with status');
    expect(report).toContain('## Index roots');
    expect(report).toContain('tier discovery_config — discovery.json found walking up from cwd');
    expect(report).toContain('discovery: C:/Repo/workspaces/EPIC/.StarGate-SDD/discovery.json');
    expect(report).toContain('[IN SCOPE]');
    expect(report).toContain('MOUNT `AloraBP`');
    expect(report).toContain('### Raw status JSON');
    expect(report).toContain('no global shared index');
    expect(report.match(/alora-plus/g)?.length).toBeGreaterThanOrEqual(1);
  });
});
