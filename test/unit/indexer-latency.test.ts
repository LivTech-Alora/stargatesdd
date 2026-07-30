import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { loadConfig } from '../../src/domain/config.js';
import { indexDbPath } from '../../src/domain/config.js';
import {
  BINARY_FILE_SENTINEL,
  IndexOrchestrator,
} from '../../src/infrastructure/indexing/index-orchestrator.js';
import { EmbeddingQueueProcessor } from '../../src/infrastructure/indexing/embedding-queue.js';
import { SqliteArtifactStore } from '../../src/infrastructure/sqlite/artifact-store.js';
import { InMemoryTelemetrySink } from '../../src/infrastructure/telemetry/telemetry-sink.js';
import { CodeSpecialist } from '../../src/specialists/code/code-specialist.js';
import { TextSpecialist } from '../../src/specialists/text/text-specialist.js';
import { MockEmbeddingProvider, tempDir } from '../helpers.js';

function writeRepoFile(root: string, rel: string, body: string): string {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, body, 'utf8');
  return abs;
}

function makeOrchestrator(repo: string, sink: InMemoryTelemetrySink): {
  orchestrator: IndexOrchestrator;
  store: SqliteArtifactStore;
} {
  const config = loadConfig({
    workspaceRoot: repo,
    embeddings: {
      enabled: false,
      provider: 'ollama',
      model: 'n/a',
      ollamaBaseUrl: 'http://127.0.0.1:11434',
      messiaBaseUrl: 'http://127.0.0.1:3000',
      concurrency: 1,
      maxAttempts: 1,
      batchSize: 8,
    },
    telemetry: { enabled: false, retentionDays: 90, flushIntervalMs: 5000, flushBatchSize: 50 },
  });
  const store = new SqliteArtifactStore();
  const specialists = [
    new CodeSpecialist({
      ignoreDirs: config.indexing.ignoreDirs,
      profile: config.code.profile,
      languages: config.code.languages,
      enrichers: config.code.enrichers,
    }),
    new TextSpecialist(config.indexing.ignoreDirs, config.indexing.maxFileSize),
  ];
  const embeddingQueue = new EmbeddingQueueProcessor(
    store,
    new MockEmbeddingProvider(),
    config,
    sink,
  );
  const orchestrator = new IndexOrchestrator(
    store,
    specialists,
    embeddingQueue,
    config,
    sink,
  );
  return { orchestrator, store };
}

function lastIndexPayload(sink: InMemoryTelemetrySink): Record<string, unknown> {
  const ev = [...sink.events].reverse().find((e) => e.type === 'index_run');
  expect(ev).toBeTruthy();
  return (ev!.payload ?? {}) as Record<string, unknown>;
}

describe('ADR-0030 indexer latency', () => {
  it('migrates file_state.size and batches stamps with FS mtime/size', () => {
    const repo = tempDir('stargate-fs-size-');
    writeRepoFile(repo, 'src/a.ts', 'export const a = 1;\n');
    const store = new SqliteArtifactStore();
    store.open(repo);

    // Simulate pre-ADR-0030 row (size column present after migrate, value null until stamp).
    const db = new Database(indexDbPath(repo));
    db.prepare(
      `INSERT INTO file_state(path, content_hash, mtime, specialist) VALUES (?, ?, ?, ?)`,
    ).run('src/a.ts', 'deadbeef', 1, 'index');
    db.close();

    store.close(repo);
    store.open(repo);
    const before = store.getFileStates(repo);
    expect(before.get('src/a.ts')?.size).toBeNull();

    const mtime = 1_700_000_000_000;
    store.setFileStatesBatch(repo, [
      {
        path: 'src/a.ts',
        contentHash: 'abc12345',
        specialist: 'index',
        mtime,
        size: 42,
      },
      {
        path: 'src/b.ts',
        contentHash: 'bbb22222',
        specialist: 'index',
        mtime: mtime + 1,
        size: 7,
      },
    ]);
    const after = store.getFileStates(repo);
    expect(after.get('src/a.ts')).toEqual({
      contentHash: 'abc12345',
      specialist: 'index',
      mtime,
      size: 42,
    });
    expect(after.get('src/b.ts')?.size).toBe(7);
    store.close(repo);
  });

  it('warm noop short-circuits content hash and skips backfill', async () => {
    const repo = tempDir('stargate-warm-noop-');
    writeRepoFile(repo, 'package.json', '{"name":"warm-noop"}\n');
    writeRepoFile(repo, 'src/math.ts', 'export function add(a: number, b: number) { return a + b; }\n');
    writeRepoFile(repo, 'README.md', 'warm noop fixture\n');

    const sink = new InMemoryTelemetrySink();
    const { orchestrator, store } = makeOrchestrator(repo, sink);

    await orchestrator.indexRepo(repo, {
      specialistIds: ['code', 'text'],
      resumeEmbeddings: false,
    });
    const first = lastIndexPayload(sink);
    expect(first.hashedCount).toBeGreaterThan(0);
    expect(first.backfillRan).toBe(true); // code wrote on first pass
    // Upgrade/meta stamp must persist size so the next walk can short-circuit.
    const stamped = store.getFileStates(repo);
    expect([...stamped.values()].every((s) => s.size != null)).toBe(true);

    const spy = vi.spyOn(store, 'backfillUnambiguousTargets');
    await orchestrator.indexRepo(repo, {
      specialistIds: ['code', 'text'],
      resumeEmbeddings: false,
    });
    const warm = lastIndexPayload(sink);
    expect(warm.dirtyFiles).toBe(0);
    expect(warm.hashedCount).toBe(0);
    expect(warm.backfillRan).toBe(false);
    expect(warm.backfillMs).toBe(0);
    expect(spy).not.toHaveBeenCalled();
    expect(typeof warm.walkMs).toBe('number');
    expect(typeof warm.hashMs).toBe('number');
    expect(typeof warm.parseMs).toBe('number');
    expect(typeof warm.writeMs).toBe('number');

    spy.mockRestore();
    store.close(repo);
  });

  it('stamps mtime/size after rehash even when content hash unchanged', async () => {
    const repo = tempDir('stargate-meta-stamp-');
    writeRepoFile(repo, 'package.json', '{"name":"meta-stamp"}\n');
    writeRepoFile(repo, 'src/a.ts', 'export const a = 1;\n');

    const sink = new InMemoryTelemetrySink();
    const { orchestrator, store } = makeOrchestrator(repo, sink);
    store.open(repo);
    // Pre-size row: forces rehash, but content will match once hashed.
    store.setFileStatesBatch(repo, [
      {
        path: 'package.json',
        contentHash: '00000000',
        specialist: 'index',
        mtime: 1,
        size: null,
      },
      {
        path: 'src/a.ts',
        contentHash: '00000000',
        specialist: 'index',
        mtime: 1,
        size: null,
      },
    ]);
    // First pass: wrong hashes → dirty + stamp real meta.
    await orchestrator.indexRepo(repo, {
      specialistIds: ['code', 'text'],
      resumeEmbeddings: false,
    });
    const mid = store.getFileStates(repo);
    expect(mid.get('src/a.ts')?.size).not.toBeNull();

    // Simulate upgrade leftover: wipe size but keep correct content hash.
    const correct = mid.get('src/a.ts')!;
    store.setFileStatesBatch(repo, [
      {
        path: 'src/a.ts',
        contentHash: correct.contentHash,
        specialist: 'index',
        mtime: 1,
        size: null,
      },
      {
        path: 'package.json',
        contentHash: mid.get('package.json')!.contentHash,
        specialist: 'index',
        mtime: 1,
        size: null,
      },
    ]);

    await orchestrator.indexRepo(repo, {
      specialistIds: ['code', 'text'],
      resumeEmbeddings: false,
    });
    const payload = lastIndexPayload(sink);
    // Content unchanged → not dirty for parse, but meta stamped after rehash.
    expect(payload.dirtyFiles).toBe(0);
    expect(store.getFileStates(repo).get('src/a.ts')?.size).not.toBeNull();
    expect(store.getFileStates(repo).get('src/a.ts')?.mtime).not.toBe(1);

    // Next warm: true short-circuit.
    await orchestrator.indexRepo(repo, {
      specialistIds: ['code', 'text'],
      resumeEmbeddings: false,
    });
    const warm = lastIndexPayload(sink);
    expect(warm.hashedCount).toBe(0);
    expect(warm.backfillRan).toBe(false);
    store.close(repo);
  });

  it('rehashes when mtime/size change; repairTargets forces backfill', async () => {
    const repo = tempDir('stargate-dirty-meta-');
    writeRepoFile(repo, 'package.json', '{"name":"dirty-meta"}\n');
    const fileRel = 'src/math.ts';
    const abs = writeRepoFile(repo, fileRel, 'export const v = 1;\n');
    writeRepoFile(repo, 'README.md', 'readme\n');

    const sink = new InMemoryTelemetrySink();
    const { orchestrator, store } = makeOrchestrator(repo, sink);
    await orchestrator.indexRepo(repo, {
      specialistIds: ['code', 'text'],
      resumeEmbeddings: false,
    });

    // Same content, bump mtime → must rehash, but dirtyFiles may be 0 if hash matches.
    const st = fs.statSync(abs);
    const newer = new Date(st.mtimeMs + 5000);
    fs.utimesSync(abs, newer, newer);

    const sink2 = new InMemoryTelemetrySink();
    const { orchestrator: orch2, store: store2 } = makeOrchestrator(repo, sink2);
    await orch2.indexRepo(repo, {
      specialistIds: ['code', 'text'],
      resumeEmbeddings: false,
    });
    const afterTouch = lastIndexPayload(sink2);
    expect(afterTouch.hashedCount).toBeGreaterThanOrEqual(1);
    expect(afterTouch.dirtyFiles).toBe(0);
    expect(afterTouch.backfillRan).toBe(false);

    // Content change → dirty + code write → backfill
    fs.writeFileSync(abs, 'export const v = 2;\n', 'utf8');
    const sink3 = new InMemoryTelemetrySink();
    const { orchestrator: orch3, store: store3 } = makeOrchestrator(repo, sink3);
    await orch3.indexRepo(repo, {
      specialistIds: ['code', 'text'],
      resumeEmbeddings: false,
    });
    const afterEdit = lastIndexPayload(sink3);
    expect(afterEdit.dirtyFiles).toBeGreaterThanOrEqual(1);
    expect(afterEdit.backfillRan).toBe(true);

    // Warm + repairTargets → backfill without dirty code write
    const sink4 = new InMemoryTelemetrySink();
    const { orchestrator: orch4, store: store4 } = makeOrchestrator(repo, sink4);
    const spy = vi.spyOn(store4, 'backfillUnambiguousTargets');
    await orch4.indexRepo(repo, {
      specialistIds: ['code', 'text'],
      resumeEmbeddings: false,
      repairTargets: true,
    });
    const repaired = lastIndexPayload(sink4);
    expect(repaired.dirtyFiles).toBe(0);
    expect(repaired.backfillRan).toBe(true);
    expect(spy).toHaveBeenCalledOnce();

    store.close(repo);
    store2.close(repo);
    store3.close(repo);
    store4.close(repo);
  });

  it('skips oversize and NUL-byte binaries during walk', async () => {
    const repo = tempDir('stargate-skip-bin-');
    writeRepoFile(repo, 'package.json', '{"name":"skip-bin"}\n');
    writeRepoFile(repo, 'src/ok.ts', 'export const ok = true;\n');
    const big = path.join(repo, 'big.bin');
    fs.writeFileSync(big, Buffer.alloc(3 * 1024 * 1024, 0x61));
    const nul = path.join(repo, 'nul.bin');
    fs.writeFileSync(nul, Buffer.from([0x00, 0x01, 0x02, 0x03]));

    const sink = new InMemoryTelemetrySink();
    const { orchestrator, store } = makeOrchestrator(repo, sink);
    // Lower max via config on a fresh orchestrator
    const config = loadConfig({
      workspaceRoot: repo,
      embeddings: {
        enabled: false,
        provider: 'ollama',
        model: 'n/a',
        ollamaBaseUrl: 'http://127.0.0.1:11434',
        messiaBaseUrl: 'http://127.0.0.1:3000',
        concurrency: 1,
        maxAttempts: 1,
        batchSize: 8,
      },
      indexing: { maxFileSize: 1024 * 1024 },
      telemetry: { enabled: false, retentionDays: 90, flushIntervalMs: 5000, flushBatchSize: 50 },
    });
    const localStore = new SqliteArtifactStore();
    const specialists = [
      new CodeSpecialist({
        ignoreDirs: config.indexing.ignoreDirs,
        profile: config.code.profile,
        languages: config.code.languages,
        enrichers: config.code.enrichers,
      }),
      new TextSpecialist(config.indexing.ignoreDirs, config.indexing.maxFileSize),
    ];
    const embQ = new EmbeddingQueueProcessor(localStore, new MockEmbeddingProvider(), config, sink);
    const orch = new IndexOrchestrator(localStore, specialists, embQ, config, sink);
    await orch.indexRepo(repo, { specialistIds: ['code', 'text'], resumeEmbeddings: false });
    const payload = lastIndexPayload(sink);
    expect(payload.skippedOversize).toBeGreaterThanOrEqual(1);
    expect(payload.skippedBinary).toBeGreaterThanOrEqual(1);
    const states = localStore.getFileStates(repo);
    expect(states.has('big.bin')).toBe(false); // oversize: not stamped
    expect(states.get('nul.bin')?.contentHash).toBe(BINARY_FILE_SENTINEL);
    expect(states.has('src/ok.ts')).toBe(true);

    // Warm: binary sentinel short-circuits — no re-read of NUL file.
    await orch.indexRepo(repo, { specialistIds: ['code', 'text'], resumeEmbeddings: false });
    const warm = lastIndexPayload(sink);
    expect(warm.hashedCount).toBe(0);
    expect(warm.skippedBinary).toBe(0);

    store.close(repo);
    localStore.close(repo);
  });

  it('sets busy_timeout and synchronous PRAGMAs on open', () => {
    const repo = tempDir('stargate-pragma-');
    const store = new SqliteArtifactStore();
    store.open(repo);
    // PRAGMAs are connection-local — inspect the store's open handle.
    const root = path.resolve(repo);
    const db = (
      store as unknown as { dbs: Map<string, Database.Database> }
    ).dbs.get(root);
    expect(db).toBeTruthy();
    const busy = db!.pragma('busy_timeout', { simple: true });
    const sync = Number(db!.pragma('synchronous', { simple: true }));
    expect(Number(busy)).toBe(10000);
    expect(sync).toBe(1); // NORMAL
    store.close(repo);
  });
});
