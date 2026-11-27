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
  loadTextExcludeFileView,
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

describe('loadTextExcludeFileView', () => {
  it('loads text-exclude prefixes and ignores a leftover mounts.json', () => {
    const root = makeRepo();
    const sg = path.join(root, '.StarGate-SDD');
    fs.mkdirSync(sg, { recursive: true });
    fs.writeFileSync(
      path.join(sg, 'text-exclude.json'),
      JSON.stringify({ pathPrefixes: ['Deploy', 'Alora/Logs'] }, null, 2),
    );
    fs.writeFileSync(
      path.join(sg, 'mounts.json'),
      JSON.stringify({ walkRoots: [{ id: 'AloraBP', path: 'C:/Repo/aloraclassic/AloraBP' }] }),
    );

    const tex = loadTextExcludeFileView(root);
    expect(tex.present).toBe(true);
    expect(tex.pathPrefixes).toEqual(['Deploy', 'Alora/Logs']);
  });
});

describe('enrichIndexUnitsWithExcludes', () => {
  it('attaches builtins and text-exclude and does not advertise mounts', () => {
    const root = makeRepo();
    const sg = path.join(root, '.StarGate-SDD');
    fs.mkdirSync(sg, { recursive: true });
    fs.writeFileSync(
      path.join(sg, 'text-exclude.json'),
      JSON.stringify({ pathPrefixes: ['Deploy'] }),
    );
    fs.writeFileSync(
      path.join(sg, 'mounts.json'),
      JSON.stringify({ walkRoots: [{ id: 'AloraBP', path: 'C:/Repo/aloraclassic/AloraBP' }] }),
    );

    const units: IndexUnitView[] = [
      {
        root,
        indexSqlite: path.join(root, '.StarGate-SDD', 'index.sqlite'),
        present: false,
      },
    ];
    const enriched = enrichIndexUnitsWithExcludes(units);
    expect(enriched[0]!.excludes?.builtins).toEqual(STARGATE_BUILTIN_TEXT_EXCLUDE_SEGMENTS);
    expect(enriched[0]!.excludes?.textExclude.pathPrefixes).toEqual(['Deploy']);
    expect(enriched[0]).not.toHaveProperty('mounts');
    expect(enriched[0]!.excludes).not.toHaveProperty('mountsFile');
    const plain = formatUnitExcludesPlain(enriched[0]!).join('\n');
    expect(plain).toContain('Built-in excludes');
    expect(plain).toContain('Deploy');
    expect(plain).not.toMatch(/mounts\.json|MOUNT/i);
  });
});
