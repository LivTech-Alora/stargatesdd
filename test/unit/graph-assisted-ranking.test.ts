import { describe, it, expect } from 'vitest';
import Database from 'better-sqlite3';
import { SqliteArtifactStore } from '../../src/infrastructure/sqlite/artifact-store.js';
import { SqliteRetrievalEngine } from '../../src/infrastructure/retrieval/sqlite-retrieval.js';
import { loadConfig, indexDbPath } from '../../src/domain/config.js';
import type { ArtifactRecord, EdgeRecord } from '../../src/domain/types.js';
import { MockEmbeddingProvider, tempDir } from '../helpers.js';

describe('graph-assisted lexical ranking (ADR-0052)', () => {
  function art(
    name: string,
    pathRel: string,
    type: string,
    contentHash: string,
    body: string,
  ): ArtifactRecord {
    return {
      name,
      type,
      source: 'code',
      path: pathRel,
      body,
      contentHash,
    };
  }

  function edge(
    sourcePath: string,
    sourceName: string,
    targetName: string,
    relation: string,
  ): EdgeRecord {
    return { sourcePath, sourceName, targetName, relation };
  }

  function makeRetrieval(store: SqliteArtifactStore): SqliteRetrievalEngine {
    const cfg = loadConfig({ embeddingsEnabled: false });
    return new SqliteRetrievalEngine(store, new MockEmbeddingProvider(), cfg.retrieval);
  }

  function seedGraphRepo(): { store: SqliteArtifactStore; repo: string } {
    const store = new SqliteArtifactStore();
    const repo = tempDir('stargate-graph-rank-');
    store.open(repo);
    store.writeBatch(repo, {
      artifacts: [
        art(
          'IDocService',
          'Services/Abstract/IDocService.cs',
          'interface',
          'h-iface',
          'interface IDocService',
        ),
        art(
          'DocService',
          'Services/Data/DocService.cs',
          'class',
          'h-impl',
          'class DocService : IDocService',
        ),
        art(
          'ReportController',
          'WebUI/Controllers/ReportController.cs',
          'class',
          'h-ctrl',
          'IDocService ctor',
        ),
        art(
          'UnrelatedNotes',
          'Docs/UnrelatedNotes.cs',
          'class',
          'h-noise',
          [
            'leftover comment noise leftover comment noise leftover comment noise',
            'IDocService IDocService IDocService IDocService',
          ].join(' '),
        ),
      ],
      edges: [
        edge('Services/Data/DocService.cs', 'DocService', 'IDocService', 'implements'),
        edge(
          'WebUI/Controllers/ReportController.cs',
          'ReportController',
          'IDocService',
          'depends-on',
        ),
      ],
    });
    return { store, repo };
  }

  it('promotes a depends-on neighbor above a weak lexical coincidence', () => {
    const { store, repo } = seedGraphRepo();
    const retrieval = makeRetrieval(store);
    const hits = retrieval.lexicalSearch(repo, 'IDocService', 10, 'code');
    const names = hits.map((h) => h.name);
    expect(names[0]).toBe('IDocService');
    const neighborIdx = names.indexOf('ReportController');
    const noiseIdx = names.indexOf('UnrelatedNotes');
    expect(neighborIdx).toBeGreaterThanOrEqual(0);
    expect(noiseIdx).toBeGreaterThanOrEqual(0);
    expect(neighborIdx).toBeLessThan(noiseIdx);
    const neighbor = hits[neighborIdx]!;
    expect(neighbor.metadata?.graphBoost).toBe('depends-on');
    store.close(repo);
  });

  it('does not apply graph boost on a prose query', () => {
    const { store, repo } = seedGraphRepo();
    const retrieval = makeRetrieval(store);
    const hits = retrieval.lexicalSearch(repo, 'leftover comment noise', 10, 'code');
    const names = hits.map((h) => h.name);
    expect(names[0]).toBe('UnrelatedNotes');
    const neighbor = hits.find((h) => h.name === 'ReportController');
    expect(neighbor?.metadata?.graphBoost).toBeUndefined();
    store.close(repo);
  });

  it('does not crash when the graph is empty', () => {
    const store = new SqliteArtifactStore();
    const repo = tempDir('stargate-graph-empty-');
    store.open(repo);
    store.writeBatch(repo, {
      artifacts: [
        art('SoloType', 'Lib/SoloType.cs', 'class', 'h-solo', 'class SoloType unique token'),
      ],
      edges: [],
    });
    const retrieval = makeRetrieval(store);
    const hits = retrieval.lexicalSearch(repo, 'SoloType', 5, 'code');
    expect(hits[0]?.name).toBe('SoloType');
    expect(hits.every((h) => h.metadata?.graphBoost == null)).toBe(true);
    store.close(repo);
  });

  it('expands a class-seed hop-1 DI caller missing from FTS', () => {
    const store = new SqliteArtifactStore();
    const repo = tempDir('stargate-graph-expand-');
    store.open(repo);
    store.writeBatch(repo, {
      artifacts: [
        art(
          'IReportRepo',
          'Data/Abstract/IReportRepo.cs',
          'interface',
          'h-irepo',
          'interface IReportRepo',
        ),
        art(
          'ReportRepo',
          'Data/ReportRepo.cs',
          'class',
          'h-repo',
          'class ReportRepo implements IReportRepo',
        ),
        art('BillingSvc', 'Services/BillingSvc.cs', 'class', 'h-svc', 'injects IReportRepo only'),
      ],
      edges: [
        edge('Data/ReportRepo.cs', 'ReportRepo', 'IReportRepo', 'implements'),
        edge('Services/BillingSvc.cs', 'BillingSvc', 'IReportRepo', 'depends-on'),
      ],
    });
    const retrieval = makeRetrieval(store);
    const hits = retrieval.lexicalSearch(repo, 'ReportRepo', 10, 'code');
    expect(hits[0]?.name).toBe('ReportRepo');
    const svc = hits.find((h) => h.name === 'BillingSvc');
    expect(svc).toBeDefined();
    expect(svc?.matchedBy).toBe('graph-neighbor');
    expect(svc?.metadata?.graphBoost).toBe('depends-on');

    const db = new Database(indexDbPath(repo), { readonly: true });
    const impl = db.prepare(`SELECT id FROM artifacts WHERE name = 'ReportRepo'`).get() as {
      id: number;
    };
    db.close();
    store.close(repo);
    expect(impl.id).toBeGreaterThan(0);
  });
});
