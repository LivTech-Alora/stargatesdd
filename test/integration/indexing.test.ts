import { describe, it, expect } from 'vitest';
import Database from 'better-sqlite3';
import { EmbeddingSpaceMismatchError } from '../../src/domain/errors.js';
import { SqliteArtifactStore } from '../../src/infrastructure/sqlite/artifact-store.js';
import { MockEmbeddingProvider, createTestContext, fixturePath, indexFixture, tempDir } from '../helpers.js';
import fs from 'node:fs';
import path from 'node:path';
import { indexDbPath } from '../../src/domain/config.js';
import type { ArtifactRecord, EdgeRecord } from '../../src/domain/types.js';

describe('Indexing integration', () => {
  const repo = fixturePath('sample-repo');

  it('creates per-repo index at .StarGate-SDD/index.sqlite', async () => {
    const ctx = createTestContext({ workspaceRoot: repo, embeddingsEnabled: false });
    await indexFixture(ctx, repo);
    expect(fs.existsSync(indexDbPath(repo))).toBe(true);
    const stats = ctx.store.getRepoStats(repo);
    expect(stats.artifactCount).toBeGreaterThan(0);
  });

  it('supports lexical search without embeddings', async () => {
    const ctx = createTestContext({ workspaceRoot: repo, embeddingsEnabled: false });
    await indexFixture(ctx, repo);
    const res = await ctx.search.execute({
      workspaceRoot: repo,
      query: 'helloWorld',
      specialist: 'code',
      mode: 'lexical',
      limit: 5,
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.results.some((r) => r.name.includes('helloWorld') || r.path.includes('math'))).toBe(true);
    }
  });

  it('grep finds text fixture content', async () => {
    const ctx = createTestContext({ workspaceRoot: repo, embeddingsEnabled: false });
    await indexFixture(ctx, repo);
    const res = await ctx.grep.execute([repo], 'stargate-fixture-alpha', { limit: 5 });
    expect(res.results.length).toBeGreaterThan(0);
  });
});

describe('Embedding queue resilience', () => {
  const repo = fixturePath('sample-repo');

  it('marks embeddings done with mock provider', async () => {
    const mock = new MockEmbeddingProvider();
    const isolated = tempDir('stargate-done-');
    fs.cpSync(fixturePath('sample-repo', 'src'), path.join(isolated, 'src'), { recursive: true });
    fs.writeFileSync(path.join(isolated, 'package.json'), fs.readFileSync(fixturePath('sample-repo', 'package.json')));
    const ctx = createTestContext({ workspaceRoot: isolated, embedder: mock });
    await ctx.index.execute(isolated, { repos: [isolated], resumeEmbeddings: true });
    const q = ctx.store.getQueueStats(isolated);
    expect(q.done).toBeGreaterThan(0);
    expect(q.pending).toBe(0);
  });

  it('keeps pending when provider is down', async () => {
    const mock = new MockEmbeddingProvider();
    mock.failNext = true;
    const isolated = tempDir('stargate-pending-');
    fs.cpSync(fixturePath('sample-repo', 'src'), path.join(isolated, 'src'), { recursive: true });
    fs.cpSync(fixturePath('sample-repo', 'README.md'), path.join(isolated, 'README.md'));
    fs.writeFileSync(path.join(isolated, 'package.json'), fs.readFileSync(fixturePath('sample-repo', 'package.json')));
    const ctx = createTestContext({ workspaceRoot: isolated, embedder: mock });
    await ctx.index.execute(isolated, { repos: [isolated], resumeEmbeddings: true });
    const q = ctx.store.getQueueStats(isolated);
    expect(q.pending).toBeGreaterThan(0);
  });

  it('detects embedding space mismatch', () => {
    const store = new SqliteArtifactStore();
    const isolated = tempDir('stargate-emb-');
    store.open(isolated);
    store.assertEmbeddingSpace(isolated, 'mock', 'm1', 8);
    expect(() => store.assertEmbeddingSpace(isolated, 'mock', 'm2', 16)).toThrow(EmbeddingSpaceMismatchError);
    store.close(isolated);
  });

  it('search degrades to FTS when embedder fails', async () => {
    const mock = new MockEmbeddingProvider();
    mock.failNext = true;
    const ctx = createTestContext({ workspaceRoot: repo, embedder: mock });
    await ctx.index.execute(repo, { repos: [repo], resumeEmbeddings: false });
    const res = await ctx.search.execute({
      workspaceRoot: repo,
      query: 'helloWorld',
      specialist: 'code',
      mode: 'semantic',
      limit: 5,
    });
    expect(res.ok).toBe(true);
  });
});

describe('Multi-repo discovery', () => {
  it('discovers independent indexes', async () => {
    const ws = fixturePath('multi-repo');
    const ctx = createTestContext({ workspaceRoot: ws, embeddingsEnabled: false });
    const repoA = fixturePath('multi-repo', 'repo-a');
    const repoB = fixturePath('multi-repo', 'repo-b');
    await ctx.index.execute(ws, { repos: [repoA, repoB], resumeEmbeddings: false });

    expect(fs.existsSync(indexDbPath(repoA))).toBe(true);
    expect(fs.existsSync(indexDbPath(repoB))).toBe(true);

    const resA = await ctx.grep.execute([repoA], 'repo-a-marker', { limit: 5 });
    const resB = await ctx.grep.execute([repoB], 'repo-b-marker', { limit: 5 });
    expect(resA.results.length).toBeGreaterThan(0);
    expect(resB.results.length).toBeGreaterThan(0);
  });
});

describe('Telemetry sink', () => {
  it('does not throw on record failure path', async () => {
    const { InMemoryTelemetrySink } = await import('../../src/infrastructure/telemetry/telemetry-sink.js');
    const sink = new InMemoryTelemetrySink();
    expect(() =>
      sink.record({ type: 'mcp_tool', ts: new Date().toISOString(), tool: 'test' }),
    ).not.toThrow();
    expect(sink.events.length).toBe(1);
  });
});

describe('writeBatch edge replace and artifact reconcile (ADR-0013 Phase 1)', () => {
  function art(
    name: string,
    pathRel: string,
    contentHash: string,
  ): ArtifactRecord {
    return {
      name,
      type: 'method',
      source: 'code',
      path: pathRel,
      body: `body:${name}`,
      contentHash,
    };
  }

  function edge(sourceName: string, targetName: string, pathRel = 'src/a.ts'): EdgeRecord {
    return {
      sourcePath: pathRel,
      sourceName,
      targetPath: pathRel,
      targetName,
      relation: 'calls',
    };
  }

  function openReadonlyCounts(repo: string): { edges: number; names: string[] } {
    const db = new Database(indexDbPath(repo), { readonly: true });
    try {
      const edges = (db.prepare('SELECT COUNT(*) as n FROM edges').get() as { n: number }).n;
      const names = (
        db.prepare('SELECT name FROM artifacts WHERE path = ? ORDER BY name').all('src/a.ts') as Array<{
          name: string;
        }>
      ).map((r) => r.name);
      return { edges, names };
    } finally {
      db.close();
    }
  }

  it('keeps edge count stable when reindexing the same file twice', () => {
    const store = new SqliteArtifactStore();
    const isolated = tempDir('stargate-edges-');
    store.open(isolated);

    const batch = {
      artifacts: [art('Foo', 'src/a.ts', 'h-foo'), art('Bar', 'src/a.ts', 'h-bar')],
      edges: [edge('Foo', 'Bar')],
    };
    store.writeBatch(isolated, batch);
    store.close(isolated);

    const afterFirst = openReadonlyCounts(isolated);
    expect(afterFirst.edges).toBe(1);

    store.open(isolated);
    store.writeBatch(isolated, batch);
    store.close(isolated);

    const afterSecond = openReadonlyCounts(isolated);
    expect(afterSecond.edges).toBe(1);
    expect(afterSecond.names).toEqual(['Bar', 'Foo']);
  });

  it('removes orphan artifacts when a method disappears from a dirty path', () => {
    const store = new SqliteArtifactStore();
    const isolated = tempDir('stargate-orphan-');
    store.open(isolated);

    store.writeBatch(isolated, {
      artifacts: [art('Foo', 'src/a.ts', 'h-foo'), art('Bar', 'src/a.ts', 'h-bar')],
      edges: [edge('Foo', 'Bar')],
    });

    store.writeBatch(isolated, {
      artifacts: [art('Foo', 'src/a.ts', 'h-foo')],
      edges: [],
    });
    store.close(isolated);

    const after = openReadonlyCounts(isolated);
    expect(after.names).toEqual(['Foo']);
    expect(after.edges).toBe(0);

    const db = new Database(indexDbPath(isolated), { readonly: true });
    try {
      const embQ = (db.prepare('SELECT COUNT(*) as n FROM embedding_queue').get() as { n: number }).n;
      const emb = (db.prepare('SELECT COUNT(*) as n FROM embeddings').get() as { n: number }).n;
      expect(embQ).toBe(1);
      expect(emb).toBe(0);
    } finally {
      db.close();
    }
  });

  it('skips embedding_queue when enqueueEmbeddings is false', () => {
    const store = new SqliteArtifactStore();
    const isolated = tempDir('stargate-no-embq-');
    store.open(isolated);

    store.writeBatch(
      isolated,
      {
        artifacts: [art('Foo', 'src/a.ts', 'h-foo')],
        edges: [],
      },
      { enqueueEmbeddings: false },
    );
    store.close(isolated);

    const db = new Database(indexDbPath(isolated), { readonly: true });
    try {
      const embQ = (db.prepare('SELECT COUNT(*) as n FROM embedding_queue').get() as { n: number }).n;
      expect(embQ).toBe(0);
    } finally {
      db.close();
    }
  });
});
