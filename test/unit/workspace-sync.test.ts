import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { createTestContext, tempDir } from '../helpers.js';
import { workspaceConfigPath } from '../../src/domain/auto-index-policy.js';
import { WorkspaceSyncNeedsConfirmError } from '../../src/application/workspace-sync.js';

function makeWorkspaceFixture(policy: 'off' | 'ask' | 'missing-text' | 'missing-code'): {
  root: string;
  wsFile: string;
  repoA: string;
  repoB: string;
} {
  const root = tempDir('ws-sync-');
  const repoA = path.join(root, 'repo-a');
  const repoB = path.join(root, 'repo-b');
  fs.mkdirSync(repoA, { recursive: true });
  fs.mkdirSync(repoB, { recursive: true });
  fs.writeFileSync(path.join(repoA, 'package.json'), JSON.stringify({ name: 'a' }), 'utf8');
  fs.writeFileSync(path.join(repoB, 'package.json'), JSON.stringify({ name: 'b' }), 'utf8');
  fs.writeFileSync(path.join(repoA, 'README.md'), '# A\n', 'utf8');
  fs.writeFileSync(path.join(repoB, 'README.md'), '# B\n', 'utf8');

  const wsFile = path.join(root, 'demo.code-workspace');
  fs.writeFileSync(
    wsFile,
    `{
  // sync fixture
  "folders": [
    { "path": "repo-a" },
    { "path": "repo-b" }
  ]
}
`,
    'utf8',
  );
  fs.writeFileSync(workspaceConfigPath(root), JSON.stringify({ autoIndex: policy }), 'utf8');
  return { root, wsFile, repoA, repoB };
}

describe('workspace sync (ADR-0019 Phase 4)', () => {
  it('off performs no indexing', async () => {
    const { root, wsFile, repoA } = makeWorkspaceFixture('off');
    const ctx = createTestContext({ workspaceRoot: root, embeddingsEnabled: false });
    const result = await ctx.workspaceSync.execute(wsFile);

    expect(result.policy.policy).toBe('off');
    expect(result.confirmed).toBe(false);
    expect(result.units.every((u) => u.action === 'skipped')).toBe(true);
    expect(result.units.every((u) => u.reason === 'policy=off')).toBe(true);
    expect(fs.existsSync(path.join(repoA, '.StarGate-SDD', 'index.sqlite'))).toBe(false);
  });

  it('ask without --yes refuses to index', async () => {
    const { root, wsFile, repoA } = makeWorkspaceFixture('ask');
    const ctx = createTestContext({ workspaceRoot: root, embeddingsEnabled: false });

    await expect(ctx.workspaceSync.execute(wsFile)).rejects.toBeInstanceOf(
      WorkspaceSyncNeedsConfirmError,
    );
    expect(fs.existsSync(path.join(repoA, '.StarGate-SDD', 'index.sqlite'))).toBe(false);
  });

  it('ask with --yes indexes missing text only', async () => {
    const { root, wsFile, repoA, repoB } = makeWorkspaceFixture('ask');
    const ctx = createTestContext({ workspaceRoot: root, embeddingsEnabled: false });
    const result = await ctx.workspaceSync.execute(wsFile, { yes: true });

    expect(result.confirmed).toBe(true);
    expect(result.units).toHaveLength(2);
    expect(result.units.every((u) => u.action === 'indexed')).toBe(true);
    expect(fs.existsSync(path.join(repoA, '.StarGate-SDD', 'index.sqlite'))).toBe(true);
    expect(fs.existsSync(path.join(repoB, '.StarGate-SDD', 'index.sqlite'))).toBe(true);

    // Second sync: already indexed → no re-index action
    const again = await ctx.workspaceSync.execute(wsFile, { yes: true });
    expect(again.units.every((u) => u.action === 'already-indexed')).toBe(true);
  });

  it('missing-text indexes only units lacking text index', async () => {
    const { root, wsFile, repoA, repoB } = makeWorkspaceFixture('missing-text');
    const ctx = createTestContext({ workspaceRoot: root, embeddingsEnabled: false });

    // Pre-index repo-a only
    await ctx.index.execute(repoA, { repos: [repoA], specialistIds: ['text'] });
    expect(fs.existsSync(path.join(repoA, '.StarGate-SDD', 'index.sqlite'))).toBe(true);
    expect(fs.existsSync(path.join(repoB, '.StarGate-SDD', 'index.sqlite'))).toBe(false);

    const result = await ctx.workspaceSync.execute(wsFile);
    expect(result.confirmed).toBe(false);
    expect(result.policy.policy).toBe('missing-text');

    const byName = Object.fromEntries(result.units.map((u) => [u.name, u]));
    expect(byName['repo-a']?.action).toBe('already-indexed');
    expect(byName['repo-b']?.action).toBe('indexed');
    expect(fs.existsSync(path.join(repoB, '.StarGate-SDD', 'index.sqlite'))).toBe(true);
  });

  it('missing-code indexes text + code graph for missing indexes', async () => {
    const { root, wsFile, repoA, repoB } = makeWorkspaceFixture('missing-code');
    const ctx = createTestContext({ workspaceRoot: root, embeddingsEnabled: false });

    const result = await ctx.workspaceSync.execute(wsFile);
    expect(result.confirmed).toBe(false);
    expect(result.policy.policy).toBe('missing-code');
    expect(result.units).toHaveLength(2);
    expect(result.units.every((u) => u.action === 'indexed')).toBe(true);
    expect(fs.existsSync(path.join(repoA, '.StarGate-SDD', 'index.sqlite'))).toBe(true);
    expect(fs.existsSync(path.join(repoB, '.StarGate-SDD', 'index.sqlite'))).toBe(true);
  });
});
