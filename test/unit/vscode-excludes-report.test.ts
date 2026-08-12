/**
 * Unit tests for Environment panel exclude dump helpers.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  STARGATE_BUILTIN_TEXT_EXCLUDE_SEGMENTS,
  enrichIndexUnitsWithExcludes,
  formatUnitExcludesPlain,
  loadMountsFileView,
  loadTextExcludeFileView,
  looksLikeDatabaseDboMountCandidate,
  mergeMountsWithExcludes,
} from '../../extensions/vscode-stargate-status/src/excludes-report.js';
import type { IndexUnitView } from '../../extensions/vscode-stargate-status/src/environment.js';

const tmpDirs: string[] = [];

function makeRepo(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stargate-excl-panel-'));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const d of tmpDirs.splice(0)) {
    try {
      fs.rmSync(d, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
});

describe('STARGATE_BUILTIN_TEXT_EXCLUDE_SEGMENTS', () => {
  it('includes core junk segments', () => {
    expect(STARGATE_BUILTIN_TEXT_EXCLUDE_SEGMENTS).toContain('node_modules');
    expect(STARGATE_BUILTIN_TEXT_EXCLUDE_SEGMENTS).toContain('bin');
    expect(STARGATE_BUILTIN_TEXT_EXCLUDE_SEGMENTS).toContain('packages');
  });
});

describe('loadTextExcludeFileView / loadMountsFileView', () => {
  it('loads text-exclude and mounts excludes', () => {
    const root = makeRepo();
    const sg = path.join(root, '.StarGate-SDD');
    fs.mkdirSync(sg, { recursive: true });
    fs.writeFileSync(
      path.join(sg, 'text-exclude.json'),
      JSON.stringify({ pathPrefixes: ['Deploy', 'Alora/Logs'] }, null, 2),
    );
    fs.writeFileSync(
      path.join(sg, 'mounts.json'),
      JSON.stringify(
        {
          excludePathPrefixes: ['bin'],
          walkRoots: [
            {
              id: 'AloraBP',
              path: 'C:/Repo/aloraclassic/AloraBP',
              excludePathPrefixes: ['obj'],
            },
          ],
        },
        null,
        2,
      ),
    );

    const tex = loadTextExcludeFileView(root);
    expect(tex.present).toBe(true);
    expect(tex.pathPrefixes).toEqual(['Deploy', 'Alora/Logs']);

    const mounts = loadMountsFileView(root);
    expect(mounts.present).toBe(true);
    expect(mounts.globalExcludePathPrefixes).toEqual(['bin']);
    expect(mounts.walkRoots[0]?.excludePathPrefixes).toEqual(['bin', 'obj']);
  });
});

describe('mergeMountsWithExcludes + enrichIndexUnitsWithExcludes', () => {
  it('attaches excludes and merges mount excludePathPrefixes from mounts.json', () => {
    const root = makeRepo();
    const sg = path.join(root, '.StarGate-SDD');
    fs.mkdirSync(sg, { recursive: true });
    fs.writeFileSync(
      path.join(sg, 'mounts.json'),
      JSON.stringify({
        walkRoots: [
          {
            id: 'AloraBP',
            path: 'C:/Repo/aloraclassic/AloraBP',
            excludePathPrefixes: ['Deploy'],
          },
        ],
      }),
    );

    const units: IndexUnitView[] = [
      {
        root,
        indexSqlite: path.join(root, '.StarGate-SDD', 'index.sqlite'),
        present: false,
        mounts: [{ id: 'AloraBP', path: 'C:/Repo/aloraclassic/AloraBP' }],
      },
    ];
    const enriched = enrichIndexUnitsWithExcludes(units);
    expect(enriched[0]!.excludes?.builtins).toEqual(STARGATE_BUILTIN_TEXT_EXCLUDE_SEGMENTS);
    expect(enriched[0]!.mounts?.[0]?.excludePathPrefixes).toEqual(['Deploy']);
    const plain = formatUnitExcludesPlain(enriched[0]!);
    expect(plain.some((l) => l.includes('Built-in excludes'))).toBe(true);
  });
});

describe('looksLikeDatabaseDboMountCandidate', () => {
  it('flags aloradatabase/dbo paths', () => {
    expect(looksLikeDatabaseDboMountCandidate('C:/Repo/aloradatabase/dbo')).toBe(true);
    expect(looksLikeDatabaseDboMountCandidate('C:\\Repo\\aloradatabase\\dbo\\Tables')).toBe(true);
    expect(looksLikeDatabaseDboMountCandidate('C:/Repo/alora-plus')).toBe(false);
  });
});

describe('mergeMountsWithExcludes status-only', () => {
  it('keeps status mounts when mounts.json empty', () => {
    const merged = mergeMountsWithExcludes(
      [{ id: 'AloraDL', path: 'C:/Repo/aloraclassic/AloraDL' }],
      {
        path: 'x',
        present: false,
        globalExcludePathPrefixes: [],
        walkRoots: [],
      },
    );
    expect(merged).toEqual([{ id: 'AloraDL', path: 'C:/Repo/aloraclassic/AloraDL', excludePathPrefixes: [] }]);
  });
});
