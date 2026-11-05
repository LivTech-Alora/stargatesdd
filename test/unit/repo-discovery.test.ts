import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Specialist } from '../../src/domain/ports.js';
import {
  FilesystemRepoDiscovery,
  scoreTextSpecialist,
} from '../../src/infrastructure/discovery/repo-discovery.js';
import { indexDbPath } from '../../src/domain/config.js';
import { toPosix } from '../../src/infrastructure/utils.js';

const IGNORE = ['node_modules', '.git', 'dist', 'build', '.StarGate-SDD'];

const stubSpecialists: Specialist[] = [
  {
    id: 'text',
    capabilities: { lexical: true, semantic: false, graph: false },
    detect: scoreTextSpecialist,
    collect: async () => ({ artifacts: [], edges: [] }),
    searchRankedResult: async () => ({ hits: [] }),
  },
];

function mkTemp(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function writeFile(abs: string, content: string): void {
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
}

function touchGit(dir: string): void {
  fs.mkdirSync(path.join(dir, '.git'), { recursive: true });
}

describe('FilesystemRepoDiscovery (ADR-0016 Phase 3)', () => {
  const temps: string[] = [];

  afterEach(() => {
    for (const t of temps.splice(0)) {
      fs.rmSync(t, { recursive: true, force: true });
    }
  });

  function discovery(): FilesystemRepoDiscovery {
    return new FilesystemRepoDiscovery(stubSpecialists, IGNORE);
  }

  it('expands nested .git under a single parent root', () => {
    const parent = mkTemp('sg-disc-parent-');
    temps.push(parent);
    const nestedA = path.join(parent, 'repo-a');
    const nestedB = path.join(parent, 'nested', 'repo-b');
    fs.mkdirSync(nestedA, { recursive: true });
    fs.mkdirSync(nestedB, { recursive: true });
    touchGit(nestedA);
    touchGit(nestedB);
    writeFile(path.join(nestedA, 'readme.md'), 'a');
    writeFile(path.join(nestedB, 'readme.md'), 'b');

    const repos = discovery().discover(parent);
    expect(repos).toHaveLength(3);
    expect(repos.some((r) => toPosix(r.path) === toPosix(nestedA))).toBe(true);
    expect(repos.some((r) => toPosix(r.path) === toPosix(nestedB))).toBe(true);
    expect(repos.some((r) => toPosix(r.path) === toPosix(parent))).toBe(true);
  });

  it('does not expand nested .git when extraRoots are supplied (multi-root)', () => {
    const parent = mkTemp('sg-disc-multi-');
    temps.push(parent);
    const docs = path.join(parent, 'docs');
    const app = path.join(parent, 'app');
    const hiddenClone = path.join(docs, 'vendor-clone');
    fs.mkdirSync(docs, { recursive: true });
    fs.mkdirSync(app, { recursive: true });
    fs.mkdirSync(hiddenClone, { recursive: true });
    touchGit(app);
    touchGit(hiddenClone);
    writeFile(path.join(docs, 'guide.md'), 'docs only');
    writeFile(path.join(app, 'main.ts'), 'export const x = 1');
    writeFile(path.join(hiddenClone, 'lib.ts'), 'hidden');

    const repos = discovery().discover(docs, [app]);
    expect(repos).toHaveLength(2);
    expect(repos.map((r) => toPosix(r.path)).sort()).toEqual(
      [toPosix(docs), toPosix(app)].sort(),
    );
    expect(repos.some((r) => toPosix(r.path) === toPosix(hiddenClone))).toBe(false);
  });

  it('treats a docs folder without .git as a first-class unit', () => {
    const docs = mkTemp('sg-disc-docs-');
    temps.push(docs);
    writeFile(path.join(docs, 'README.md'), '# docs');

    const repos = discovery().discover(docs);
    expect(repos).toHaveLength(1);
    expect(toPosix(repos[0]!.path)).toBe(toPosix(docs));
    expect(repos[0]!.hasIndex).toBe(false);
    expect(repos[0]!.specialists.some((s) => s.id === 'text')).toBe(true);
  });

  it('does not duplicate a nested clone already listed as an extraRoot', () => {
    const parent = mkTemp('sg-disc-dedup-');
    temps.push(parent);
    const nested = path.join(parent, 'clone');
    fs.mkdirSync(nested, { recursive: true });
    touchGit(nested);
    writeFile(path.join(nested, 'a.md'), 'x');

    // Multi-root path: parent + nested as extraRoot → no expansion, no dup
    const repos = discovery().discover(parent, [nested]);
    expect(repos).toHaveLength(2);
    const paths = repos.map((r) => toPosix(r.path).toLowerCase());
    expect(new Set(paths).size).toBe(2);
  });

  it('reports hasIndex per unit independently', () => {
    const ws = mkTemp('sg-disc-idx-');
    temps.push(ws);
    const withIndex = path.join(ws, 'indexed');
    const without = path.join(ws, 'plain');
    fs.mkdirSync(withIndex, { recursive: true });
    fs.mkdirSync(without, { recursive: true });
    writeFile(path.join(withIndex, 'a.md'), 'i');
    writeFile(path.join(without, 'b.md'), 'p');
    fs.mkdirSync(path.dirname(indexDbPath(withIndex)), { recursive: true });
    fs.writeFileSync(indexDbPath(withIndex), '');

    const repos = discovery().discover(withIndex, [without]);
    const indexed = repos.find((r) => toPosix(r.path) === toPosix(withIndex));
    const plain = repos.find((r) => toPosix(r.path) === toPosix(without));
    expect(indexed?.hasIndex).toBe(true);
    expect(indexed?.indexPath).toBe(toPosix(indexDbPath(withIndex)));
    expect(plain?.hasIndex).toBe(false);
    expect(plain?.indexPath).toBeUndefined();
  });

  it('does not expand nested .git when skipNestedGit is set (ADR-0053 contract)', () => {
    const parent = mkTemp('sg-disc-skip-git-');
    temps.push(parent);
    const nestedA = path.join(parent, 'repo-a');
    fs.mkdirSync(nestedA, { recursive: true });
    touchGit(nestedA);
    writeFile(path.join(nestedA, 'readme.md'), 'a');
    writeFile(path.join(parent, 'root.md'), 'r');

    const repos = discovery().discover(parent, [], { skipNestedGit: true });
    expect(repos).toHaveLength(1);
    expect(toPosix(repos[0]!.path)).toBe(toPosix(parent));
  });
});
