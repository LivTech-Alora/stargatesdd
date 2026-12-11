import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { indexDbPath, indexDirForRepo } from '../../src/domain/config.js';
import { createTestContext, tempDir } from '../helpers.js';

// ADR-0063 Phase 1: STARGATE_INDEX_DIR moves a unit's index out of the repo
// folder (e.g. a read-only clone). Default stays <repo>/.StarGate-SDD.
describe('ADR-0063 Phase 1: STARGATE_INDEX_DIR', () => {
  afterEach(() => {
    delete process.env.STARGATE_INDEX_DIR;
  });

  it('defaults to <repo>/.StarGate-SDD when unset', () => {
    const repo = tempDir('sg-index-loc-default-');
    expect(indexDirForRepo(repo)).toBe(`${repo.replace(/\\/g, '/')}/.StarGate-SDD`);
    expect(indexDbPath(repo)).toBe(`${repo.replace(/\\/g, '/')}/.StarGate-SDD/index.sqlite`);
  });

  it('discover reports the index path under the override, and hasIndex only once it exists there', () => {
    const repo = tempDir('sg-index-loc-discover-');
    const outDir = tempDir('sg-index-loc-discover-out-');
    fs.writeFileSync(path.join(repo, 'a.md'), 'a');
    process.env.STARGATE_INDEX_DIR = outDir;

    const ctx = createTestContext({ workspaceRoot: repo, embeddingsEnabled: false });
    const before = ctx.discover.execute(repo, []);
    const repoBefore = before.find((r) => path.resolve(r.path) === path.resolve(repo));
    expect(repoBefore?.hasIndex).toBe(false);
    expect(repoBefore?.indexPath).toBeUndefined();

    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, 'index.sqlite'), '');
    const after = ctx.discover.execute(repo, []);
    const repoAfter = after.find((r) => path.resolve(r.path) === path.resolve(repo));
    expect(repoAfter?.hasIndex).toBe(true);
    expect(path.resolve(repoAfter?.indexPath ?? '')).toBe(path.resolve(outDir, 'index.sqlite'));
  });

  it('index writes the sqlite db under the override, not inside the repo folder', async () => {
    const repo = tempDir('sg-index-loc-index-');
    const outDir = tempDir('sg-index-loc-index-out-');
    fs.mkdirSync(path.join(repo, 'src'), { recursive: true });
    fs.writeFileSync(path.join(repo, 'src', 'Foo.cs'), 'public class Foo { public void Run() {} }\n');
    fs.writeFileSync(path.join(repo, 'package.json'), '{"name":"index-loc-fixture"}', 'utf-8');
    process.env.STARGATE_INDEX_DIR = outDir;

    const ctx = createTestContext({ workspaceRoot: repo, embeddingsEnabled: false });
    await ctx.index.execute(repo, { repos: [repo], resumeEmbeddings: false, full: true });

    expect(fs.existsSync(path.join(outDir, 'index.sqlite'))).toBe(true);
    expect(fs.existsSync(path.join(repo, '.StarGate-SDD'))).toBe(false);
  });

  it('search finds results in an index stored outside the repo folder', async () => {
    const repo = tempDir('sg-index-loc-search-');
    const outDir = tempDir('sg-index-loc-search-out-');
    fs.mkdirSync(path.join(repo, 'src'), { recursive: true });
    fs.writeFileSync(
      path.join(repo, 'src', 'claim-validator.ts'),
      'export class ClaimValidator {\n  validate(): void {}\n}\n',
    );
    fs.writeFileSync(path.join(repo, 'package.json'), '{"name":"index-loc-search-fixture"}', 'utf-8');
    process.env.STARGATE_INDEX_DIR = outDir;

    const ctx = createTestContext({ workspaceRoot: repo, embeddingsEnabled: false });
    await ctx.index.execute(repo, { repos: [repo], resumeEmbeddings: false, full: true });

    const res = await ctx.search.execute({
      workspaceRoot: repo,
      query: 'ClaimValidator',
      specialist: 'code',
      mode: 'lexical',
      limit: 5,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.results.some((r) => r.name === 'ClaimValidator')).toBe(true);
  });
});
