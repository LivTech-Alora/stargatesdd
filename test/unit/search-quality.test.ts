import { describe, it, expect } from 'vitest';
import { detectLanguage } from '../../src/infrastructure/query/language-detect.js';
import { DefaultQueryNormalizer } from '../../src/infrastructure/query/query-normalizer.js';
import { MockTranslateProvider } from '../../src/infrastructure/providers/ollama-translate.js';
import { buildEmbeddingText } from '../../src/infrastructure/indexing/embedding-text.js';
import { createTestContext, fixturePath, indexFixture, tempDir } from '../helpers.js';
import fs from 'node:fs';
import path from 'node:path';

describe('Vertical search contract', () => {
  const repo = fixturePath('sample-repo');

  it('requires specialist and searches a single repo', async () => {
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
      expect(res.specialist).toBe('code');
      expect(res.results.some((r) => r.name.includes('helloWorld') || r.path.includes('math'))).toBe(
        true,
      );
    }
  });

  it('retrieval telemetry payload includes topHits (ADR-0021)', async () => {
    const { InMemoryTelemetrySink } = await import(
      '../../src/infrastructure/telemetry/telemetry-sink.js'
    );
    const { SearchUseCase } = await import('../../src/application/search.js');
    const ctx = createTestContext({ workspaceRoot: repo, embeddingsEnabled: false });
    await indexFixture(ctx, repo);
    const sink = new InMemoryTelemetrySink();
    const search = new SearchUseCase(
      ctx.specialists,
      ctx.discovery,
      ctx.normalizer,
      sink,
      'lexical',
      5,
    );
    const res = await search.execute({
      workspaceRoot: repo,
      query: 'helloWorld',
      specialist: 'code',
      mode: 'lexical',
      limit: 5,
      runLabel: 'before',
      goldenId: 'C1',
    });
    expect(res.ok).toBe(true);
    expect(sink.events).toHaveLength(1);
    const payload = sink.events[0]!.payload!;
    expect(Array.isArray(payload.topHits)).toBe(true);
    expect((payload.topHits as unknown[]).length).toBeGreaterThan(0);
    expect(payload.rankChannelCounts).toBeDefined();
    expect(payload.runLabel).toBe('before');
    expect(payload.goldenId).toBe('C1');
  });

  it('multi-repo without repo returns repo_required (no fan-out)', async () => {
    const ws = tempDir('stargate-multi-');
    const repoA = path.join(ws, 'repo-a');
    const repoB = path.join(ws, 'repo-b');
    for (const r of [repoA, repoB]) {
      fs.mkdirSync(path.join(r, '.git'), { recursive: true });
      fs.mkdirSync(path.join(r, 'src'), { recursive: true });
      fs.writeFileSync(path.join(r, 'package.json'), '{"name":"x"}');
      fs.writeFileSync(path.join(r, 'src', 'main.ts'), 'export function marker() { return 1; }\n');
    }

    const ctx = createTestContext({ workspaceRoot: ws, embeddingsEnabled: false });
    await ctx.index.execute(ws, { repos: [repoA, repoB], resumeEmbeddings: false });

    const discovered = ctx.discover.execute(ws);
    expect(discovered.length).toBeGreaterThan(1);

    const res = await ctx.search.execute({
      workspaceRoot: ws,
      query: 'marker',
      specialist: 'code',
      mode: 'lexical',
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toBe('repo_required');
      expect(res.repos.length).toBeGreaterThan(1);
    }
  });

  it('multi-repo with explicit repo searches that repo only', async () => {
    const ws = tempDir('stargate-multi2-');
    const repoA = path.join(ws, 'repo-a');
    const repoB = path.join(ws, 'repo-b');
    for (const r of [repoA, repoB]) {
      fs.mkdirSync(path.join(r, '.git'), { recursive: true });
      fs.mkdirSync(path.join(r, 'src'), { recursive: true });
      fs.writeFileSync(path.join(r, 'package.json'), '{"name":"x"}');
    }
    fs.writeFileSync(path.join(repoA, 'src', 'main.ts'), 'export function onlyInA() { return 1; }\n');
    fs.writeFileSync(path.join(repoB, 'src', 'main.ts'), 'export function onlyInB() { return 1; }\n');

    const ctx = createTestContext({ workspaceRoot: ws, embeddingsEnabled: false });
    await ctx.index.execute(ws, { repos: [repoA, repoB], resumeEmbeddings: false });

    const res = await ctx.search.execute({
      workspaceRoot: ws,
      query: 'onlyInA',
      specialist: 'code',
      repo: repoA,
      mode: 'lexical',
      limit: 5,
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.repo.replace(/\\/g, '/')).toContain('repo-a');
      expect(res.results.some((r) => r.name === 'onlyInA')).toBe(true);
    }
  });

  it('opt-in fuse merges code+text via RRF (ADR-0039)', async () => {
    const ctx = createTestContext({ workspaceRoot: repo, embeddingsEnabled: false });
    await indexFixture(ctx, repo);
    const res = await ctx.search.execute({
      workspaceRoot: repo,
      query: 'helloWorld',
      fuse: true,
      mode: 'lexical',
      limit: 10,
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.fused).toBe(true);
      expect(res.fuseSpecialists).toEqual(['code', 'text']);
      expect(res.specialist).toBeUndefined();
      expect(res.results.length).toBeGreaterThan(0);
      expect(res.results.every((r) => r.rankChannel === 'fused')).toBe(true);
    }
  });

  it('fuse without repo still returns repo_required on multi-repo (ADR-0039)', async () => {
    const ws = tempDir('stargate-fuse-multi-');
    const repoA = path.join(ws, 'repo-a');
    const repoB = path.join(ws, 'repo-b');
    for (const r of [repoA, repoB]) {
      fs.mkdirSync(path.join(r, '.git'), { recursive: true });
      fs.mkdirSync(path.join(r, 'src'), { recursive: true });
      fs.writeFileSync(path.join(r, 'package.json'), '{"name":"x"}');
      fs.writeFileSync(path.join(r, 'src', 'main.ts'), 'export function marker() { return 1; }\n');
    }

    const ctx = createTestContext({ workspaceRoot: ws, embeddingsEnabled: false });
    await ctx.index.execute(ws, { repos: [repoA, repoB], resumeEmbeddings: false });

    const res = await ctx.search.execute({
      workspaceRoot: ws,
      query: 'marker',
      fuse: true,
      mode: 'lexical',
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toBe('repo_required');
    }
  });

  it('multi-repo with unknown nested repo path returns repo_unknown', async () => {
    const ws = tempDir('stargate-multi-unknown-');
    const repoA = path.join(ws, 'repo-a');
    const repoB = path.join(ws, 'repo-b');
    for (const r of [repoA, repoB]) {
      fs.mkdirSync(path.join(r, '.git'), { recursive: true });
      fs.mkdirSync(path.join(r, 'src'), { recursive: true });
      fs.writeFileSync(path.join(r, 'package.json'), '{"name":"x"}');
      fs.writeFileSync(path.join(r, 'src', 'main.ts'), 'export function marker() { return 1; }\n');
    }

    const ctx = createTestContext({ workspaceRoot: ws, embeddingsEnabled: false });
    await ctx.index.execute(ws, { repos: [repoA, repoB], resumeEmbeddings: false });

    const res = await ctx.search.execute({
      workspaceRoot: ws,
      query: 'marker',
      specialist: 'code',
      mode: 'lexical',
      repo: path.join(repoA, 'repo-b'),
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toBe('repo_unknown');
      expect(res.repos.length).toBeGreaterThanOrEqual(2);
      expect(res.message).toMatch(/Unknown repo/i);
      expect(res.repos.some((r) => path.resolve(r.path) === path.resolve(path.join(repoA, 'repo-b')))).toBe(
        false,
      );
    }
  });

  it('accepts absolute --repo outside discover when indexed', async () => {
    const ws = tempDir('stargate-search-ws-only-');
    const companion = tempDir('stargate-search-companion-');
    fs.mkdirSync(path.join(ws, '.git'), { recursive: true });
    fs.mkdirSync(path.join(companion, '.git'), { recursive: true });
    fs.mkdirSync(path.join(companion, 'src'), { recursive: true });
    fs.writeFileSync(path.join(companion, 'package.json'), '{"name":"companion"}');
    fs.writeFileSync(
      path.join(companion, 'src', 'main.ts'),
      'export function companionOnly() { return 1; }\n',
    );

    const ctx = createTestContext({ workspaceRoot: ws, embeddingsEnabled: false });
    await ctx.index.execute(companion, { repos: [companion], resumeEmbeddings: false });

    const res = await ctx.search.execute({
      workspaceRoot: ws,
      // No extraRoots — companion is not discovered
      query: 'companionOnly',
      specialist: 'code',
      repo: companion,
      mode: 'lexical',
      limit: 5,
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.results.some((r) => r.name === 'companionOnly')).toBe(true);
    }
  });

  it('returns index_not_found for absolute --repo without index (not repo_unknown)', async () => {
    const ws = tempDir('stargate-search-noidx-ws-');
    const companion = tempDir('stargate-search-noidx-companion-');
    fs.mkdirSync(path.join(ws, '.git'), { recursive: true });
    fs.mkdirSync(path.join(companion, 'src'), { recursive: true });

    const ctx = createTestContext({ workspaceRoot: ws, embeddingsEnabled: false });
    const res = await ctx.search.execute({
      workspaceRoot: ws,
      query: 'anything',
      specialist: 'code',
      repo: companion,
      mode: 'lexical',
      limit: 5,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toBe('index_not_found');
      expect(res.message).toMatch(/No index found/i);
      expect(res.message).toMatch(/index /i);
    }
  });
});

describe('QueryNormalizer + TranslateGemma', () => {
  it('detects Spanish heuristically', () => {
    expect(detectLanguage('cómo encontrar la función de usuario')).toBe('spanish');
    expect(detectLanguage('find the user function')).toBe('english');
  });

  it('ES query produces EN variant and cache hit', async () => {
    const translator = new MockTranslateProvider();
    translator.seed('buscar función de autenticación', 'find authentication function');
    const normalizer = new DefaultQueryNormalizer(
      {
        enabled: true,
        model: 'translategemma',
        ollamaBaseUrl: 'http://127.0.0.1:11434',
        applyTo: ['search'],
        skipGrep: true,
        sourceLanguages: ['spanish'],
      },
      translator,
    );

    const first = await normalizer.normalize('buscar función de autenticación');
    expect(first.translated).toBe(true);
    expect(first.translatedText).toBe('find authentication function');
    expect(first.lexicalQueries).toContain('find authentication function');
    expect(first.embedText).toBe('find authentication function');
    expect(translator.calls).toBe(1);

    const second = await normalizer.normalize('buscar función de autenticación');
    expect(second.translated).toBe(true);
    expect(translator.calls).toBe(1); // cache hit
  });

  it('grep does not translate', async () => {
    const translator = new MockTranslateProvider();
    translator.seed('stargate-fixture-alpha', 'SHOULD_NOT_APPEAR');
    const ctx = createTestContext({
      workspaceRoot: fixturePath('sample-repo'),
      embeddingsEnabled: false,
      translator,
      translateEnabled: true,
    });
    await indexFixture(ctx, fixturePath('sample-repo'));
    const before = translator.calls;
    const res = await ctx.grep.execute([fixturePath('sample-repo')], 'stargate-fixture-alpha', {
      limit: 5,
    });
    expect(res.results.length).toBeGreaterThan(0);
    expect(translator.calls).toBe(before);
  });
});

describe('Incremental indexing + chunks', () => {
  it('skips unchanged files on second index', async () => {
    const isolated = tempDir('stargate-incr-');
    fs.cpSync(fixturePath('sample-repo', 'src'), path.join(isolated, 'src'), { recursive: true });
    fs.writeFileSync(
      path.join(isolated, 'package.json'),
      fs.readFileSync(fixturePath('sample-repo', 'package.json')),
    );
    fs.writeFileSync(path.join(isolated, 'README.md'), '# fixture\nstargate-fixture-alpha\n');

    const ctx = createTestContext({ workspaceRoot: isolated, embeddingsEnabled: false });
    const first = await ctx.index.execute(isolated, { repos: [isolated], resumeEmbeddings: false });
    expect(first[0]!.artifactsWritten).toBeGreaterThan(0);

    const second = await ctx.index.execute(isolated, { repos: [isolated], resumeEmbeddings: false });
    expect(second[0]!.artifactsWritten).toBe(0);
  });

  it('embedding text includes repo | path | type | symbol header', () => {
    const text = buildEmbeddingText({
      repoName: 'sample-repo',
      path: 'src/math.ts',
      type: 'function',
      name: 'helloWorld',
      description: 'function at line 1',
      body: 'export function helloWorld() { return 1; }',
    });
    expect(text.startsWith('sample-repo | src/math.ts | function | helloWorld')).toBe(true);
    expect(text).toContain('function at line 1');
    expect(text).toContain('helloWorld');
  });

  it('indexed code artifacts include chunk header in body', async () => {
    const repo = fixturePath('sample-repo');
    const ctx = createTestContext({ workspaceRoot: repo, embeddingsEnabled: false });
    await indexFixture(ctx, repo);
    const res = await ctx.search.execute({
      workspaceRoot: repo,
      query: 'helloWorld',
      specialist: 'code',
      mode: 'lexical',
      limit: 10,
    });
    expect(res.ok).toBe(true);
    const Database = (await import('better-sqlite3')).default;
    const { indexDbPath } = await import('../../src/domain/config.js');
    const db = new Database(indexDbPath(repo), { readonly: true });
    const row = db
      .prepare(`SELECT body FROM artifacts WHERE name = 'helloWorld' LIMIT 1`)
      .get() as { body: string } | undefined;
    db.close();
    expect(row?.body).toBeDefined();
    expect(row!.body).toMatch(/\|.*\| function \| helloWorld/);
  });

  it('removes artifacts for deleted files on incremental reindex', async () => {
    const isolated = tempDir('stargate-del-');
    fs.mkdirSync(path.join(isolated, 'src'), { recursive: true });
    fs.writeFileSync(path.join(isolated, 'package.json'), '{"name":"del-fixture"}');
    fs.writeFileSync(
      path.join(isolated, 'src', 'keep.ts'),
      'export function keepMe() { return 1; }\n',
    );
    fs.writeFileSync(
      path.join(isolated, 'src', 'gone.ts'),
      'export function goneSymbol() { return 2; }\n',
    );

    const ctx = createTestContext({ workspaceRoot: isolated, embeddingsEnabled: false });
    await ctx.index.execute(isolated, { repos: [isolated], resumeEmbeddings: false });

    const before = await ctx.search.execute({
      workspaceRoot: isolated,
      query: 'goneSymbol',
      specialist: 'code',
      mode: 'lexical',
      limit: 5,
    });
    expect(before.ok).toBe(true);
    if (before.ok) {
      expect(before.results.some((r) => r.name === 'goneSymbol')).toBe(true);
    }

    fs.unlinkSync(path.join(isolated, 'src', 'gone.ts'));
    const second = await ctx.index.execute(isolated, { repos: [isolated], resumeEmbeddings: false });
    expect(second[0]!.filesDeleted).toBeGreaterThan(0);

    const after = await ctx.search.execute({
      workspaceRoot: isolated,
      query: 'goneSymbol',
      specialist: 'code',
      mode: 'lexical',
      limit: 5,
    });
    expect(after.ok).toBe(true);
    if (after.ok) {
      expect(after.results.some((r) => r.name === 'goneSymbol')).toBe(false);
    }
  });
});

describe('Answer vertical contract', () => {
  it('answer requires specialist and returns repo_required for multi-repo', async () => {
    const { MockGenerationProvider } = await import('../helpers.js');
    const ws = tempDir('stargate-ans-');
    const repoA = path.join(ws, 'repo-a');
    const repoB = path.join(ws, 'repo-b');
    for (const r of [repoA, repoB]) {
      fs.mkdirSync(path.join(r, '.git'), { recursive: true });
      fs.mkdirSync(path.join(r, 'src'), { recursive: true });
      fs.writeFileSync(path.join(r, 'package.json'), '{"name":"x"}');
      fs.writeFileSync(path.join(r, 'src', 'main.ts'), 'export function marker() { return 1; }\n');
    }
    const gen = new MockGenerationProvider();
    const ctx = createTestContext({
      workspaceRoot: ws,
      embeddingsEnabled: false,
      generator: gen,
    });
    await ctx.index.execute(ws, { repos: [repoA, repoB], resumeEmbeddings: false });

    const missing = await ctx.answer.execute({
      workspaceRoot: ws,
      query: 'marker',
      specialist: 'code',
      mode: 'lexical',
    });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error).toBe('repo_required');

    const ok = await ctx.answer.execute({
      workspaceRoot: ws,
      query: 'marker',
      specialist: 'code',
      repo: repoA,
      mode: 'lexical',
      limit: 5,
    });
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.specialist).toBe('code');
      expect(ok.repo.replace(/\\/g, '/')).toContain('repo-a');
      expect(ok.answer.startsWith('mock-answer:')).toBe(true);
      expect(gen.lastRequest?.context).toBeTruthy();
    }
  });
});

describe('Persistent translation cache', () => {
  it('survives translator memory clear via SQLite', async () => {
    const ws = tempDir('stargate-tcache-');
    const { SqliteTranslateCache } = await import(
      '../../src/infrastructure/sqlite/translate-cache.js'
    );
    const cache = new SqliteTranslateCache(ws);
    const translator = new MockTranslateProvider(cache);
    translator.seed('buscar función de autenticación', 'find authentication function');

    const normalizer = new DefaultQueryNormalizer(
      {
        enabled: true,
        model: 'translategemma',
        ollamaBaseUrl: 'http://127.0.0.1:11434',
        applyTo: ['search'],
        skipGrep: true,
        sourceLanguages: ['spanish'],
      },
      translator,
    );

    const first = await normalizer.normalize('buscar función de autenticación');
    expect(first.translated).toBe(true);
    expect(translator.calls).toBe(1);

    translator.clearMemory();
    const second = await normalizer.normalize('buscar función de autenticación');
    expect(second.translated).toBe(true);
    expect(second.translatedText).toBe('find authentication function');
    expect(translator.calls).toBe(1); // disk cache hit, no new provider call
    cache.close();
  });
});

describe('Hybrid coverage signal (ADR-0013 Phase 3)', () => {
  it('returns lexical results with semanticSkipped when embeddings are empty', async () => {
    const isolated = tempDir('stargate-hybrid-');
    fs.cpSync(fixturePath('sample-repo', 'src'), path.join(isolated, 'src'), { recursive: true });
    fs.writeFileSync(
      path.join(isolated, 'package.json'),
      fs.readFileSync(fixturePath('sample-repo', 'package.json')),
    );
    fs.writeFileSync(
      path.join(isolated, 'README.md'),
      fs.readFileSync(fixturePath('sample-repo', 'README.md')),
    );

    const ctx = createTestContext({ workspaceRoot: isolated, embeddingsEnabled: false });
    await ctx.index.execute(isolated, { repos: [isolated], resumeEmbeddings: false });

    const res = await ctx.search.execute({
      workspaceRoot: isolated,
      query: 'helloWorld',
      specialist: 'code',
      mode: 'hybrid',
      limit: 5,
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.semanticSkipped).toBe(true);
      expect(res.embeddingsCoverage).toBe(0);
      expect(res.results.length).toBeGreaterThan(0);
      expect(res.results.every((r) => r.rankChannel === 'lexical')).toBe(true);
      expect(res.results.some((r) => r.name.includes('helloWorld') || r.path.includes('math'))).toBe(
        true,
      );
    }
  });
});

