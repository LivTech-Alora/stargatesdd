import { describe, it, expect } from 'vitest';
import Database from 'better-sqlite3';
import { clampNeighborsHops, NEIGHBORS_HOPS_DEFAULT, NEIGHBORS_HOPS_MAX } from '../../src/domain/neighbors-hops.js';
import { SqliteArtifactStore } from '../../src/infrastructure/sqlite/artifact-store.js';
import { SqliteRetrievalEngine } from '../../src/infrastructure/retrieval/sqlite-retrieval.js';
import { loadConfig, indexDbPath } from '../../src/domain/config.js';
import type { ArtifactRecord, EdgeRecord } from '../../src/domain/types.js';
import { MockEmbeddingProvider, tempDir } from '../helpers.js';

describe('clampNeighborsHops (ADR-0028)', () => {
  it('defaults and clamps', () => {
    expect(clampNeighborsHops(undefined)).toBe(NEIGHBORS_HOPS_DEFAULT);
    expect(clampNeighborsHops(1)).toBe(1);
    expect(clampNeighborsHops(2)).toBe(2);
    expect(clampNeighborsHops(3)).toBe(NEIGHBORS_HOPS_MAX);
    expect(clampNeighborsHops(99)).toBe(NEIGHBORS_HOPS_MAX);
    expect(clampNeighborsHops(0)).toBe(1);
    expect(clampNeighborsHops(-1)).toBe(1);
    expect(clampNeighborsHops(2.9)).toBe(2);
  });
});

describe('neighbors multi-hop (ADR-0028)', () => {
  function art(
    name: string,
    pathRel: string,
    type: string,
    contentHash: string,
  ): ArtifactRecord {
    return {
      name,
      type,
      source: 'code',
      path: pathRel,
      body: `body:${name}`,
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
    const cfg = loadConfig();
    return new SqliteRetrievalEngine(store, new MockEmbeddingProvider(), cfg.retrieval);
  }

  it('hops=1 omits hop field; hops=2 walks A→B→C outbound', async () => {
    const store = new SqliteArtifactStore();
    const repo = tempDir('stargate-neighbors-hops-');
    store.open(repo);

    // A --calls--> B --calls--> C
    store.writeBatch(repo, {
      artifacts: [
        art('A', 'a.cs', 'class', 'h-a'),
        art('B', 'b.cs', 'class', 'h-b'),
        art('C', 'c.cs', 'class', 'h-c'),
      ],
      edges: [
        edge('a.cs', 'A', 'B', 'calls'),
        edge('b.cs', 'B', 'C', 'calls'),
      ],
    });

    const retrieval = makeRetrieval(store);
    const db = new Database(indexDbPath(repo), { readonly: true });
    const a = db.prepare(`SELECT id FROM artifacts WHERE name = 'A'`).get() as { id: number };
    const b = db.prepare(`SELECT id FROM artifacts WHERE name = 'B'`).get() as { id: number };
    const c = db.prepare(`SELECT id FROM artifacts WHERE name = 'C'`).get() as { id: number };
    db.close();

    const one = await retrieval.neighbors(repo, String(a.id), { direction: 'out', hops: 1 });
    expect(one).toHaveLength(1);
    expect(one[0]!.targetId).toBe(String(b.id));
    expect(one[0]!.hop).toBeUndefined();
    // ADR-0055 Phase 3: hop-1 omits pathString, same as it omits hop.
    expect(one[0]!.pathString).toBeUndefined();

    const two = await retrieval.neighbors(repo, String(a.id), {
      direction: 'out',
      hops: 2,
      limit: 10,
    });
    expect(two.map((n) => n.targetName)).toEqual(['B', 'C']);
    expect(two.map((n) => n.hop)).toEqual([1, 2]);
    expect(two[1]!.targetId).toBe(String(c.id));
    // Hop-1 entry still omits pathString; hop-2 carries the locked grammar.
    expect(two[0]!.pathString).toBeUndefined();
    expect(two[1]!.pathString).toBe('B -calls-> C');

    // Inbound from C: C ← B ← A
    const inTwo = await retrieval.neighbors(repo, String(c.id), {
      direction: 'in',
      hops: 2,
      limit: 10,
    });
    expect(inTwo.map((n) => n.targetName)).toEqual(['B', 'A']);
    expect(inTwo.map((n) => n.hop)).toEqual([1, 2]);
    expect(inTwo[0]!.pathString).toBeUndefined();
    expect(inTwo[1]!.pathString).toBe('A -calls-> B');

    store.close(repo);
  });

  it('does not expand dangling outbound edges beyond hop 1', async () => {
    const store = new SqliteArtifactStore();
    const repo = tempDir('stargate-neighbors-dangling-hop-');
    store.open(repo);

    store.writeBatch(repo, {
      artifacts: [art('A', 'a.cs', 'class', 'h-a')],
      edges: [edge('a.cs', 'A', 'MissingType', 'calls')],
    });

    const retrieval = makeRetrieval(store);
    const db = new Database(indexDbPath(repo), { readonly: true });
    const a = db.prepare(`SELECT id FROM artifacts WHERE name = 'A'`).get() as { id: number };
    const dangling = db.prepare(`SELECT target_id FROM edges`).get() as { target_id: number | null };
    db.close();
    expect(dangling.target_id).toBeNull();

    const two = await retrieval.neighbors(repo, String(a.id), { direction: 'out', hops: 2 });
    expect(two).toHaveLength(1);
    expect(two[0]!.hop).toBe(1);
    expect(two[0]!.targetId).toBeUndefined();
    expect(two[0]!.targetName).toBe('MissingType');

    store.close(repo);
  });
});
