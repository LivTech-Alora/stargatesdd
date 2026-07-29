import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  FilesystemRepoDiscovery,
  defaultIndexSpecialistIds,
  scoreCodeSpecialist,
  scoreTextSpecialist,
} from '../../src/infrastructure/discovery/repo-discovery.js';
import type { Specialist } from '../../src/domain/ports.js';
import { createTestContext, tempDir } from '../helpers.js';

const IGNORE = ['node_modules', '.git', 'dist', 'build', '.StarGate-SDD'];

const specialists: Specialist[] = [
  {
    id: 'code',
    capabilities: { lexical: true, semantic: true, graph: true },
    detect: scoreCodeSpecialist,
    collect: async () => ({ artifacts: [], edges: [] }),
    searchRankedResult: async () => ({ hits: [] }),
  },
  {
    id: 'text',
    capabilities: { lexical: true, semantic: false, graph: false },
    detect: scoreTextSpecialist,
    collect: async () => ({ artifacts: [], edges: [] }),
    searchRankedResult: async () => ({ hits: [] }),
  },
];

function writeFile(abs: string, content: string): void {
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
}

describe('defaultIndexSpecialistIds (ADR-0016 Phase 4)', () => {
  const temps: string[] = [];

  afterEach(() => {
    for (const t of temps.splice(0)) {
      fs.rmSync(t, { recursive: true, force: true });
    }
  });

  function discovery(): FilesystemRepoDiscovery {
    return new FilesystemRepoDiscovery(specialists, IGNORE);
  }

  it('always includes text for a docs-only folder', () => {
    const docs = fs.mkdtempSync(path.join(os.tmpdir(), 'sg-idx-docs-'));
    temps.push(docs);
    writeFile(path.join(docs, 'README.md'), '# docs only');

    const repo = discovery().discover(docs)[0]!;
    expect(defaultIndexSpecialistIds(repo)).toEqual(['text']);
  });

  it('includes text and code for a code+docs repo', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sg-idx-both-'));
    temps.push(root);
    writeFile(path.join(root, 'package.json'), '{}');
    writeFile(path.join(root, 'src', 'main.ts'), 'export const x = 1');
    writeFile(path.join(root, 'README.md'), '# app');

    const repo = discovery().discover(root)[0]!;
    expect(defaultIndexSpecialistIds(repo)).toEqual(['code', 'text']);
  });

  it('still forces text when only code scores above threshold', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sg-idx-code-'));
    temps.push(root);
    writeFile(path.join(root, 'package.json'), '{}');
    // Enough source files for code score >= 10; no text extensions → text detect = 5
    for (let i = 0; i < 12; i++) {
      writeFile(path.join(root, 'src', `f${i}.ts`), `export const n${i} = ${i}`);
    }

    const repo = discovery().discover(root)[0]!;
    const textScore = repo.specialists.find((s) => s.id === 'text')?.score ?? 0;
    expect(textScore).toBeLessThan(10);
    expect(defaultIndexSpecialistIds(repo)).toEqual(['code', 'text']);
  });
});

describe('IndexUseCase default specialistIds', () => {
  it('indexes text by default on a docs-only unit (grep corpus)', async () => {
    const docs = tempDir('sg-idx-default-docs-');
    writeFile(path.join(docs, 'guide.md'), 'stargate-default-text-marker');
    const ctx = createTestContext({ workspaceRoot: docs, embeddingsEnabled: false });
    await ctx.index.execute(docs, { repos: [docs], resumeEmbeddings: false });

    const grep = await ctx.grep.execute([docs], 'stargate-default-text-marker', { limit: 5 });
    expect(grep.results.length).toBeGreaterThan(0);

    const manifest = JSON.parse(
      fs.readFileSync(path.join(docs, '.StarGate-SDD', 'manifest.json'), 'utf8'),
    ) as { specialists: string[] };
    expect(manifest.specialists).toContain('text');
    expect(manifest.specialists).not.toContain('code');

    // Status must report text even though text lives in text_files, not artifacts.source
    const stats = ctx.store.getRepoStats(docs);
    expect(stats.specialists).toContain('text');
    const status = await ctx.status.execute(docs);
    expect(status.repos[0]?.specialists).toContain('text');
  });

  it('honors explicit specialistIds override (code only)', async () => {
    const root = tempDir('sg-idx-spec-');
    writeFile(path.join(root, 'package.json'), '{}');
    writeFile(path.join(root, 'src', 'a.ts'), 'export function helloWorld() { return 1 }');
    writeFile(path.join(root, 'notes.md'), 'zzuniqdocmarker999');
    const ctx = createTestContext({ workspaceRoot: root, embeddingsEnabled: false });
    await ctx.index.execute(root, {
      repos: [root],
      resumeEmbeddings: false,
      specialistIds: ['code'],
    });

    const textHits = ctx.retrieval.textFtsSearch(root, 'zzuniqdocmarker999', 5);
    expect(textHits.length).toBe(0);

    const manifest = JSON.parse(
      fs.readFileSync(path.join(root, '.StarGate-SDD', 'manifest.json'), 'utf8'),
    ) as { specialists: string[] };
    expect(manifest.specialists).toEqual(['code']);
  });
});
