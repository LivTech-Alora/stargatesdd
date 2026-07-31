import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { beforeEach, describe, expect, it } from 'vitest';
import { indexDbPath, indexDirForRepo } from '../../src/domain/config.js';
import { clearMountsCache } from '../../src/domain/mounts-config.js';
import { createTestContext, tempDir } from '../helpers.js';

function writeMounts(
  parent: string,
  walkRoots: Array<{ id: string; path: string }>,
  excludePathPrefixes?: string[],
): void {
  const dir = indexDirForRepo(parent);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'mounts.json'),
    JSON.stringify({ walkRoots, ...(excludePathPrefixes ? { excludePathPrefixes } : {}) }),
  );
}

function artifactPaths(repo: string): string[] {
  const db = new Database(indexDbPath(repo), { readonly: true });
  try {
    return (
      db.prepare('SELECT DISTINCT path FROM artifacts ORDER BY path').all() as Array<{ path: string }>
    ).map((r) => r.path);
  } finally {
    db.close();
  }
}

function textFtsPaths(repo: string): string[] {
  const db = new Database(indexDbPath(repo), { readonly: true });
  try {
    return (db.prepare('SELECT path FROM text_fts ORDER BY path').all() as Array<{ path: string }>).map(
      (r) => r.path,
    );
  } finally {
    db.close();
  }
}

describe('satellite mounts index (ADR-0032)', () => {
  beforeEach(() => {
    clearMountsCache();
  });

  it('indexes mount code into parent sqlite with mount/ path identity', async () => {
    const parent = tempDir('sg-mount-parent-');
    const sat = tempDir('sg-mount-sat-');
    fs.writeFileSync(
      path.join(parent, 'InTree.cs'),
      'public class InTreeService { public void Run() {} }\n',
    );
    fs.writeFileSync(
      path.join(sat, 'ClaimGeneration.vb'),
      'Public Class GenerateClaim_AloraPlus\n  Public Sub GenerateClaimForDS()\n  End Sub\nEnd Class\n',
    );
    writeMounts(parent, [{ id: 'AloraBP', path: sat }]);

    const ctx = createTestContext({
      workspaceRoot: parent,
      embeddingsEnabled: false,
      // alora profile enables vbnet
    });
    // Override code profile via env for this process
    const prev = process.env.STARGATE_CODE_PROFILE;
    process.env.STARGATE_CODE_PROFILE = 'alora';
    try {
      // Recreate context so profile is picked up
      const indexed = createTestContext({ workspaceRoot: parent, embeddingsEnabled: false });
      await indexed.index.execute(parent, {
        repos: [parent],
        specialistIds: ['code', 'text'],
        resumeEmbeddings: false,
        full: true,
      });

      const paths = artifactPaths(parent);
      expect(paths.some((p) => p.includes('InTree.cs'))).toBe(true);
      expect(paths).toContain('mount/AloraBP/ClaimGeneration.vb');

      const search = await indexed.search.execute({
        workspaceRoot: parent,
        query: 'GenerateClaimForDS',
        specialist: 'code',
        repo: parent,
        mode: 'lexical',
        limit: 10,
      });
      expect(search.ok).toBe(true);
      if (search.ok) {
        expect(search.results.some((h) => h.path.includes('mount/AloraBP/ClaimGeneration.vb'))).toBe(
          true,
        );
      }
    } finally {
      if (prev === undefined) delete process.env.STARGATE_CODE_PROFILE;
      else process.env.STARGATE_CODE_PROFILE = prev;
    }
  });

  it('indexes mount text into the same parent text_fts (no separate text DB)', async () => {
    const parent = tempDir('sg-mount-text-parent-');
    const sat = tempDir('sg-mount-text-sat-');
    fs.writeFileSync(path.join(parent, 'parent-note.md'), 'parent alpha marker');
    fs.writeFileSync(path.join(sat, 'satellite-note.md'), 'satellite beta mountmarker');
    writeMounts(parent, [{ id: 'docs-sat', path: sat }]);

    const ctx = createTestContext({ workspaceRoot: parent, embeddingsEnabled: false });
    await ctx.index.execute(parent, {
      repos: [parent],
      specialistIds: ['text'],
      resumeEmbeddings: false,
      full: true,
    });

    const paths = textFtsPaths(parent);
    expect(paths).toContain('parent-note.md');
    expect(paths).toContain('mount/docs-sat/satellite-note.md');

    const search = await ctx.search.execute({
      workspaceRoot: parent,
      query: 'mountmarker',
      specialist: 'text',
      repo: parent,
      mode: 'lexical',
      limit: 10,
    });
    expect(search.ok).toBe(true);
    if (search.ok) {
      expect(search.results.some((h) => h.path === 'mount/docs-sat/satellite-note.md')).toBe(true);
    }
  });

  it('skips mount excludePathPrefixes (e.g. Deploy) during walk', async () => {
    const parent = tempDir('sg-mount-excl-parent-');
    const sat = tempDir('sg-mount-excl-sat-');
    fs.mkdirSync(path.join(sat, 'Deploy'), { recursive: true });
    fs.writeFileSync(path.join(sat, 'keep.md'), 'keep marker');
    fs.writeFileSync(path.join(sat, 'Deploy', 'skip.md'), 'deploy noise');
    writeMounts(parent, [{ id: 'classic', path: sat }], ['Deploy']);

    const ctx = createTestContext({ workspaceRoot: parent, embeddingsEnabled: false });
    await ctx.index.execute(parent, {
      repos: [parent],
      specialistIds: ['text'],
      resumeEmbeddings: false,
      full: true,
    });

    const paths = textFtsPaths(parent);
    expect(paths).toContain('mount/classic/keep.md');
    expect(paths).not.toContain('mount/classic/Deploy/skip.md');
  });

  it('discover lists mounts on parent and omits satellite as sibling unit', async () => {
    const parent = tempDir('sg-mount-disc-parent-');
    const sat = tempDir('sg-mount-disc-sat-');
    fs.writeFileSync(path.join(parent, 'a.md'), 'a');
    fs.writeFileSync(path.join(sat, 'b.md'), 'b');
    writeMounts(parent, [{ id: 'sat', path: sat }]);

    const ctx = createTestContext({ workspaceRoot: parent, embeddingsEnabled: false });
    const repos = ctx.discover.execute(parent, [sat]);
    expect(repos.some((r) => path.resolve(r.path) === path.resolve(parent))).toBe(true);
    expect(repos.some((r) => path.resolve(r.path) === path.resolve(sat))).toBe(false);
    const parentDesc = repos.find((r) => path.resolve(r.path) === path.resolve(parent));
    expect(parentDesc?.mounts?.some((m) => m.id === 'sat')).toBe(true);
  });

  it('skips indexing a satellite path that is mounted by the parent', async () => {
    const parent = tempDir('sg-mount-skip-parent-');
    const sat = tempDir('sg-mount-skip-sat-');
    fs.writeFileSync(path.join(sat, 'note.md'), 'sat only');
    writeMounts(parent, [{ id: 'sat', path: sat }]);

    const ctx = createTestContext({ workspaceRoot: parent, embeddingsEnabled: false });
    const results = await ctx.index.execute(parent, {
      repos: [sat],
      specialistIds: ['text'],
      resumeEmbeddings: false,
    });
    expect(results).toHaveLength(0);
    expect(fs.existsSync(indexDbPath(sat))).toBe(false);
  });
});
