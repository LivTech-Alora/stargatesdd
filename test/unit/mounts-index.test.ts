import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { indexDbPath, indexDirForRepo } from '../../src/domain/config.js';
import { createTestContext, tempDir } from '../helpers.js';

function writeLeftoverMounts(parent: string, satellite: string): void {
  const dir = indexDirForRepo(parent);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'mounts.json'),
    JSON.stringify({ walkRoots: [{ id: 'AloraBP', path: satellite }] }),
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

describe('leftover mounts.json is ignored (ADR-0061)', () => {
  it('does not walk a satellite folder listed in mounts.json into the parent index', async () => {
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
    writeLeftoverMounts(parent, sat);

    const indexed = createTestContext({ workspaceRoot: parent, embeddingsEnabled: false, codeProfile: 'alora' });
    await indexed.index.execute(parent, {
      repos: [parent],
      specialistIds: ['code', 'text'],
      resumeEmbeddings: false,
      full: true,
    });

    const paths = artifactPaths(parent);
    expect(paths.some((p) => p.includes('InTree.cs'))).toBe(true);
    expect(paths.some((p) => p.startsWith('mount/'))).toBe(false);
    expect(paths.some((p) => p.includes('ClaimGeneration'))).toBe(false);
    expect(fs.existsSync(path.join(indexDirForRepo(parent), 'mounts.json'))).toBe(true);
  });

  it('indexes a satellite folder on its own when that folder is the requested repo', async () => {
    const parent = tempDir('sg-mount-skip-parent-');
    const sat = tempDir('sg-mount-skip-sat-');
    fs.writeFileSync(
      path.join(sat, 'ClaimGeneration.vb'),
      'Public Class GenerateClaim_AloraPlus\n  Public Sub GenerateClaimForDS()\n  End Sub\nEnd Class\n',
    );
    writeLeftoverMounts(parent, sat);

    const ctx = createTestContext({ workspaceRoot: parent, embeddingsEnabled: false, codeProfile: 'alora' });
    const results = await ctx.index.execute(parent, {
      repos: [sat],
      extraRoots: [sat],
      specialistIds: ['code'],
      resumeEmbeddings: false,
      full: true,
    });
    expect(results).toHaveLength(1);
    expect(results[0]?.status).not.toBe('failed');
    const paths = artifactPaths(sat);
    expect(paths.some((p) => p.includes('ClaimGeneration'))).toBe(true);
    expect(paths.some((p) => p.startsWith('mount/'))).toBe(false);
  });

  it('discover keeps a companion root even when mounts.json names that path', () => {
    const parent = tempDir('sg-mount-disc-parent-');
    const sat = tempDir('sg-mount-disc-sat-');
    fs.writeFileSync(path.join(parent, 'a.md'), 'a');
    fs.writeFileSync(path.join(sat, 'b.md'), 'b');
    writeLeftoverMounts(parent, sat);

    const ctx = createTestContext({ workspaceRoot: parent, embeddingsEnabled: false, codeProfile: 'alora' });
    const repos = ctx.discover.execute(parent, [sat]);
    expect(repos.some((r) => path.resolve(r.path) === path.resolve(parent))).toBe(true);
    expect(repos.some((r) => path.resolve(r.path) === path.resolve(sat))).toBe(true);
    for (const repo of repos) {
      expect(repo).not.toHaveProperty('mounts');
    }
  });
});
