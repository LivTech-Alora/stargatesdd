import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { buildBase } from '../../src/infrastructure/basecache/base-cache-store.js';
import { seedTicketIndex } from '../../src/infrastructure/basecache/seed-init.js';
import { INDEX_VERSION } from '../../src/infrastructure/sqlite/artifact-store.js';
import { TEXT_DECODER_VERSION } from '../../src/infrastructure/utils.js';
import { createTestContext, tempDir } from '../helpers.js';

function git(dir: string, args: string[]): string {
  const r = spawnSync('git', args, { cwd: dir, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr || r.stdout}`);
  return r.stdout.trim();
}

function commitAll(dir: string, message: string): string {
  git(dir, ['init', '-q']);
  git(dir, ['add', '-A']);
  git(dir, ['-c', 'user.email=test@example.com', '-c', 'user.name=Test', 'commit', '-q', '-m', message]);
  return git(dir, ['rev-parse', 'HEAD']);
}

function writeFixtureFiles(dir: string): void {
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src', 'foo.ts'), 'export function foo(): number {\n  return 1;\n}\n');
  fs.writeFileSync(path.join(dir, 'src', 'bar.ts'), 'export function bar(): number {\n  return 2;\n}\n');
  fs.writeFileSync(path.join(dir, 'src', 'baz.ts'), 'export function baz(): number {\n  return 3;\n}\n');
  fs.writeFileSync(path.join(dir, 'package.json'), '{"name":"seed-fixture"}', 'utf8');
}

/** Copy a tree, skipping `.StarGate-SDD` (the index dir must never come along). */
function copyTreeWithoutIndex(src: string, dest: string): void {
  fs.cpSync(src, dest, {
    recursive: true,
    filter: (p) => {
      const rel = path.relative(src, p);
      return rel === '' || !rel.split(path.sep).includes('.StarGate-SDD');
    },
  });
}

function dumpCodeArtifacts(dbPath: string): Array<{ name: string; type: string; path: string; body: string }> {
  const db = new Database(dbPath, { readonly: true });
  try {
    return db
      .prepare(
        `SELECT name, type, path, body FROM artifacts WHERE source = 'code' ORDER BY path, name, type`,
      )
      .all() as Array<{ name: string; type: string; path: string; body: string }>;
  } finally {
    db.close();
  }
}

function dumpFileState(dbPath: string): Array<{ path: string; content_hash: string; size: number | null }> {
  const db = new Database(dbPath, { readonly: true });
  try {
    return db
      .prepare(`SELECT path, content_hash, size FROM file_state ORDER BY path`)
      .all() as Array<{ path: string; content_hash: string; size: number | null }>;
  } finally {
    db.close();
  }
}

// ADR-0063 Phase 3: seed a ticket clone's index from a cached release base,
// rewrite the repo-folder-name label, then run incremental — same rows as a
// full index of the same tree, with far less reparsing.
describe('ADR-0063 Phase 3: seeded init', () => {
  it('equals a full index after an edit, a rename, and a delete, with less reparsing than cold', async () => {
    // 1. Release clone "release-base" at commit A, fully indexed, then cached as a base.
    const baseParent = tempDir('sg-seed-base-parent-');
    const baseDir = path.join(baseParent, 'release-base');
    fs.mkdirSync(baseDir, { recursive: true });
    writeFixtureFiles(baseDir);
    const shaA = commitAll(baseDir, 'base');

    const baseCtx = createTestContext({ workspaceRoot: baseDir, embeddingsEnabled: false });
    await baseCtx.index.execute(baseDir, { repos: [baseDir], resumeEmbeddings: false, full: true });

    const home = tempDir('sg-seed-home-');
    buildBase(
      {
        repoPath: baseDir,
        sha: shaA,
        repoName: 'seed-fixture',
        store: baseCtx.store,
        specialistIds: baseCtx.specialists.map((s) => s.id),
      },
      { homedir: () => home },
    );
    baseCtx.store.close(baseDir);

    // 2. Ticket clone "same-name" (different folder name from the base) at the
    // same commit A, with an edit, a rename, and a delete, uncommitted.
    const ticketParent = tempDir('sg-seed-ticket-parent-');
    const ticketDir = path.join(ticketParent, 'same-name');
    copyTreeWithoutIndex(baseDir, ticketDir);
    fs.writeFileSync(path.join(ticketDir, 'src', 'foo.ts'), 'export function foo(): number {\n  return 100;\n}\n');
    fs.renameSync(path.join(ticketDir, 'src', 'bar.ts'), path.join(ticketDir, 'src', 'bar-renamed.ts'));
    fs.rmSync(path.join(ticketDir, 'src', 'baz.ts'));

    const ticketCtx = createTestContext({ workspaceRoot: ticketDir, embeddingsEnabled: false });
    const currentFingerprint = {
      indexVersion: INDEX_VERSION,
      textDecoder: TEXT_DECODER_VERSION,
      fingerprints: Object.fromEntries(
        ticketCtx.specialists
          .map((s) => [s.id, s.parseFingerprint?.(ticketDir)] as const)
          .filter((entry): entry is [string, string] => entry[1] !== undefined),
      ),
    };

    const seedResult = seedTicketIndex(
      { repoPath: ticketDir, repoName: 'seed-fixture', store: ticketCtx.store, current: currentFingerprint },
      { homedir: () => home },
    );
    expect(seedResult.seeded).toBe(true);
    expect(seedResult.baseSha).toBe(shaA);
    expect(seedResult.rewrittenArtifacts).toBeGreaterThan(0);

    const seededStart = Date.now();
    const [seededProgress] = await ticketCtx.index.execute(ticketDir, {
      repos: [ticketDir],
      resumeEmbeddings: false,
    });
    const seededMs = Date.now() - seededStart;
    ticketCtx.store.close(ticketDir);

    // 3. A completely cold full index of the identical final tree, same folder
    // name as the ticket clone, in its own directory — the comparison baseline.
    const coldParent = tempDir('sg-seed-cold-parent-');
    const coldDir = path.join(coldParent, 'same-name');
    fs.cpSync(ticketDir, coldDir, {
      recursive: true,
      filter: (p) => {
        const rel = path.relative(ticketDir, p);
        if (rel === '') return true;
        const parts = rel.split(path.sep);
        return !parts.includes('.StarGate-SDD') && !parts.includes('.git');
      },
    });

    const coldCtx = createTestContext({ workspaceRoot: coldDir, embeddingsEnabled: false });
    const coldStart = Date.now();
    const [coldProgress] = await coldCtx.index.execute(coldDir, {
      repos: [coldDir],
      resumeEmbeddings: false,
      full: true,
    });
    const coldMs = Date.now() - coldStart;
    coldCtx.store.close(coldDir);

    // Required proof: fewer files reparsed by the seeded run than by the cold
    // run (structural, not wall-clock — avoids flaking on a tiny fixture).
    expect(seededProgress).toBeDefined();
    expect(coldProgress).toBeDefined();
    expect(seededProgress!.filesParsed).toBeLessThan(coldProgress!.filesParsed);
    // Timing comparison (ADR Phase 3 proof), recorded rather than asserted —
    // fixed overhead dominates at this fixture's tiny scale (ADR Phase 0 notes
    // the same for alora-plus-scale runs; see docs/adr/0063 for that benchmark).
    console.log(`[ADR-0063 Phase 3] seeded ${seededMs}ms (filesParsed=${seededProgress!.filesParsed}) vs cold ${coldMs}ms (filesParsed=${coldProgress!.filesParsed})`);

    // Required proof: the seeded index equals a full index of the same final
    // tree — same code artifacts (with no normalization beyond the label
    // rewrite already applied) and the same file_state.
    const seededIndexPath = path.join(ticketDir, '.StarGate-SDD', 'index.sqlite');
    const coldIndexPath = path.join(coldDir, '.StarGate-SDD', 'index.sqlite');
    expect(dumpCodeArtifacts(seededIndexPath)).toEqual(dumpCodeArtifacts(coldIndexPath));
    expect(dumpFileState(seededIndexPath)).toEqual(dumpFileState(coldIndexPath));

    // The rename and delete took effect, and the label now reads this clone's name.
    const seededArtifacts = dumpCodeArtifacts(seededIndexPath);
    expect(seededArtifacts.some((a) => a.path === 'src/baz.ts')).toBe(false);
    expect(seededArtifacts.some((a) => a.path === 'src/bar-renamed.ts')).toBe(true);
    expect(seededArtifacts.every((a) => !a.body.startsWith('release-base | '))).toBe(true);
    expect(seededArtifacts.some((a) => a.body.startsWith('same-name | '))).toBe(true);
  });

  it('does not seed when the running build text decoder differs from the base (ADR-0064)', async () => {
    const baseParent = tempDir('sg-seed-stale-base-parent-');
    const baseDir = path.join(baseParent, 'release-base');
    fs.mkdirSync(baseDir, { recursive: true });
    writeFixtureFiles(baseDir);
    const shaA = commitAll(baseDir, 'base');

    const baseCtx = createTestContext({ workspaceRoot: baseDir, embeddingsEnabled: false });
    await baseCtx.index.execute(baseDir, { repos: [baseDir], resumeEmbeddings: false, full: true });
    const home = tempDir('sg-seed-stale-home-');
    buildBase(
      {
        repoPath: baseDir,
        sha: shaA,
        repoName: 'seed-fixture-stale',
        store: baseCtx.store,
        specialistIds: baseCtx.specialists.map((s) => s.id),
      },
      { homedir: () => home },
    );
    baseCtx.store.close(baseDir);

    const ticketParent = tempDir('sg-seed-stale-ticket-parent-');
    const ticketDir = path.join(ticketParent, 'same-name');
    copyTreeWithoutIndex(baseDir, ticketDir);

    const ticketCtx = createTestContext({ workspaceRoot: ticketDir, embeddingsEnabled: false });
    const seedResult = seedTicketIndex(
      {
        repoPath: ticketDir,
        repoName: 'seed-fixture-stale',
        store: ticketCtx.store,
        current: { indexVersion: INDEX_VERSION, textDecoder: 'some-other-decoder-version', fingerprints: {} },
      },
      { homedir: () => home },
    );

    expect(seedResult.seeded).toBe(false);
    expect(seedResult.reason).toMatch(/no usable cached base/);
    expect(fs.existsSync(path.join(ticketDir, '.StarGate-SDD', 'index.sqlite'))).toBe(false);
  });
});
