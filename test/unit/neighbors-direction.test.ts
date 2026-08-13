import { describe, it, expect } from 'vitest';
import Database from 'better-sqlite3';
import {
  SqliteArtifactStore,
  resolveUnambiguousArtifactId,
} from '../../src/infrastructure/sqlite/artifact-store.js';
import { SqliteRetrievalEngine } from '../../src/infrastructure/retrieval/sqlite-retrieval.js';
import { loadConfig, indexDbPath } from '../../src/domain/config.js';
import type { ArtifactRecord, EdgeRecord } from '../../src/domain/types.js';
import { MockEmbeddingProvider, tempDir } from '../helpers.js';

describe('resolveUnambiguousArtifactId', () => {
  it('returns sole candidate', () => {
    expect(resolveUnambiguousArtifactId([{ id: 7, type: 'method' }])).toBe(7);
  });

  it('prefers unique class/interface among collisions', () => {
    expect(
      resolveUnambiguousArtifactId([
        { id: 1, type: 'method' },
        { id: 2, type: 'interface' },
        { id: 3, type: 'method' },
      ]),
    ).toBe(2);
  });

  it('returns null when preferred types collide', () => {
    expect(
      resolveUnambiguousArtifactId([
        { id: 1, type: 'class' },
        { id: 2, type: 'interface' },
      ]),
    ).toBeNull();
  });
});

describe('neighbors direction out/in/both (ADR-0026)', () => {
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
    targetPath?: string,
  ): EdgeRecord {
    return {
      sourcePath,
      sourceName,
      targetName,
      relation,
      ...(targetPath ? { targetPath } : {}),
    };
  }

  function makeRetrieval(store: SqliteArtifactStore): SqliteRetrievalEngine {
    const cfg = loadConfig({ embeddingsEnabled: false });
    return new SqliteRetrievalEngine(store, new MockEmbeddingProvider(), cfg.retrieval);
  }

  it('returns outbound callees and inbound callers; both concatenates', async () => {
    const store = new SqliteArtifactStore();
    const repo = tempDir('stargate-neighbors-dir-');
    store.open(repo);

    store.writeBatch(repo, {
      artifacts: [
        art('IDocService', 'Services/Abstract/IDocService.cs', 'interface', 'h-iface'),
        art('DocService', 'Services/Data/DocService.cs', 'class', 'h-impl'),
        art('ReportController', 'WebUI/Controllers/ReportController.cs', 'class', 'h-ctrl'),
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

    const retrieval = makeRetrieval(store);
    const db = new Database(indexDbPath(repo), { readonly: true });
    const iface = db
      .prepare(`SELECT id FROM artifacts WHERE name = 'IDocService'`)
      .get() as { id: number };
    db.close();

    const out = await retrieval.neighbors(repo, String(iface.id), { direction: 'out' });
    expect(out).toHaveLength(0);

    const inbound = await retrieval.neighbors(repo, String(iface.id), { direction: 'in' });
    expect(inbound.length).toBe(2);
    expect(inbound.every((n) => n.direction === 'in')).toBe(true);
    const names = inbound.map((n) => n.targetName).sort();
    expect(names).toEqual(['DocService', 'ReportController']);

    const both = await retrieval.neighbors(repo, String(iface.id), {
      direction: 'both',
      limit: 10,
    });
    expect(both.some((n) => n.direction === 'in')).toBe(true);

    const defaultOut = await retrieval.neighbors(repo, String(iface.id), {});
    expect(defaultOut).toHaveLength(0);

    const db2 = new Database(indexDbPath(repo), { readonly: true });
    const implRow = db2.prepare(`SELECT id FROM artifacts WHERE name = 'DocService'`).get() as {
      id: number;
    };
    const edgeRow = db2
      .prepare(`SELECT target_id FROM edges WHERE source_id = ?`)
      .get(implRow.id) as { target_id: number | null };
    db2.close();
    expect(edgeRow.target_id).toBe(iface.id);

    const implOut = await retrieval.neighbors(repo, String(implRow.id), { direction: 'out' });
    expect(implOut).toHaveLength(1);
    expect(implOut[0]!.targetName).toBe('IDocService');
    expect(implOut[0]!.targetId).toBe(String(iface.id));
    expect(implOut[0]!.direction).toBe('out');

    const implIn = await retrieval.neighbors(repo, String(implRow.id), { direction: 'in' });
    expect(implIn.map((n) => n.targetName)).toContain('ReportController');
    expect(implIn.every((n) => n.direction === 'in')).toBe(true);
    expect(implIn.every((n) => n.targetName !== 'DocService')).toBe(true);

    store.close(repo);
  });

  it('inbound on implementing class includes DI callers via implements expansion', async () => {
    const store = new SqliteArtifactStore();
    const repo = tempDir('stargate-neighbors-class-in-');
    store.open(repo);

    store.writeBatch(repo, {
      artifacts: [
        art('IRepo', 'Data/Abstract/IRepo.cs', 'interface', 'h-irepo'),
        art('Repo', 'Data/Repo.cs', 'class', 'h-repo'),
        art('Svc', 'Services/Svc.cs', 'class', 'h-svc'),
      ],
      edges: [
        edge('Data/Repo.cs', 'Repo', 'IRepo', 'implements'),
        edge('Services/Svc.cs', 'Svc', 'IRepo', 'depends-on'),
      ],
    });

    const retrieval = makeRetrieval(store);
    const db = new Database(indexDbPath(repo), { readonly: true });
    const iface = db.prepare(`SELECT id FROM artifacts WHERE name = 'IRepo'`).get() as {
      id: number;
    };
    const impl = db.prepare(`SELECT id FROM artifacts WHERE name = 'Repo'`).get() as {
      id: number;
    };
    const svc = db.prepare(`SELECT id FROM artifacts WHERE name = 'Svc'`).get() as { id: number };
    db.close();

    const ifaceIn = await retrieval.neighbors(repo, String(iface.id), { direction: 'in' });
    expect(ifaceIn.map((n) => n.targetName).sort()).toEqual(['Repo', 'Svc']);

    const classIn = await retrieval.neighbors(repo, String(impl.id), { direction: 'in' });
    expect(classIn.map((n) => n.targetName)).toContain('Svc');
    expect(classIn.map((n) => n.targetId)).toContain(String(svc.id));
    expect(classIn.every((n) => n.sourceId === String(impl.id))).toBe(true);
    expect(classIn.every((n) => n.targetName !== 'Repo')).toBe(true);

    const classInDepends = await retrieval.neighbors(repo, String(impl.id), {
      direction: 'in',
      relation: 'depends-on',
    });
    expect(classInDepends.map((n) => n.targetName)).toEqual(['Svc']);
    expect(classInDepends.every((n) => n.relation === 'depends-on')).toBe(true);

    const classInCalls = await retrieval.neighbors(repo, String(impl.id), {
      direction: 'in',
      relation: 'calls',
    });
    expect(classInCalls).toEqual([]);

    const classInHops2 = await retrieval.neighbors(repo, String(impl.id), {
      direction: 'in',
      hops: 2,
      limit: 10,
    });
    expect(classInHops2.map((n) => n.targetName)).toContain('Svc');
    const svcHop1 = classInHops2.find((n) => n.targetName === 'Svc');
    expect(svcHop1?.hop).toBe(1);

    store.close(repo);
  });

  it('inbound without implements edges stays direct (polyglot)', async () => {
    const store = new SqliteArtifactStore();
    const repo = tempDir('stargate-neighbors-no-impl-');
    store.open(repo);

    store.writeBatch(repo, {
      artifacts: [
        art('helper', 'lib/helper.js', 'function', 'h-fn'),
        art('caller', 'lib/caller.js', 'function', 'h-call'),
      ],
      edges: [edge('lib/caller.js', 'caller', 'helper', 'calls')],
    });

    const retrieval = makeRetrieval(store);
    const db = new Database(indexDbPath(repo), { readonly: true });
    const helper = db.prepare(`SELECT id FROM artifacts WHERE name = 'helper'`).get() as {
      id: number;
    };
    db.close();

    const inbound = await retrieval.neighbors(repo, String(helper.id), { direction: 'in' });
    expect(inbound.map((n) => n.targetName)).toEqual(['caller']);
    expect(inbound[0]!.relation).toBe('calls');

    store.close(repo);
  });

  it('backfills dangling edges when unique target appears later', () => {
    const store = new SqliteArtifactStore();
    const repo = tempDir('stargate-neighbors-backfill-');
    store.open(repo);

    store.writeBatch(repo, {
      artifacts: [art('Caller', 'a.cs', 'class', 'h-c')],
      edges: [edge('a.cs', 'Caller', 'ITarget', 'depends-on')],
    });

    let db = new Database(indexDbPath(repo), { readonly: true });
    let dangling = (
      db.prepare(`SELECT target_id FROM edges`).get() as { target_id: number | null }
    ).target_id;
    db.close();
    expect(dangling).toBeNull();

    store.writeBatch(repo, {
      artifacts: [art('ITarget', 'b.cs', 'interface', 'h-t')],
      edges: [],
    });

    db = new Database(indexDbPath(repo), { readonly: true });
    const target = db.prepare(`SELECT id FROM artifacts WHERE name = 'ITarget'`).get() as {
      id: number;
    };
    const linked = (db.prepare(`SELECT target_id FROM edges`).get() as { target_id: number | null })
      .target_id;
    db.close();
    expect(linked).toBe(target.id);

    store.close(repo);
  });

  it('backfillUnambiguousTargets repairs stale dangling edges without rewrite (ADR-0027)', () => {
    const store = new SqliteArtifactStore();
    const repo = tempDir('stargate-neighbors-stale-backfill-');
    store.open(repo);

    store.writeBatch(repo, {
      artifacts: [
        art('Caller', 'a.cs', 'class', 'h-c'),
        art('ITarget', 'b.cs', 'interface', 'h-t'),
      ],
      edges: [],
    });

    const dbPath = indexDbPath(repo);
    let db = new Database(dbPath);
    const caller = db.prepare(`SELECT id FROM artifacts WHERE name = 'Caller'`).get() as {
      id: number;
    };
    const target = db.prepare(`SELECT id FROM artifacts WHERE name = 'ITarget'`).get() as {
      id: number;
    };
    db.prepare(
      `INSERT INTO edges(source_id, target_id, target_name, relation, source) VALUES (?, NULL, ?, ?, 'explicit')`,
    ).run(caller.id, 'ITarget', 'depends-on');
    db.close();

    const { resolved } = store.backfillUnambiguousTargets(repo);
    expect(resolved).toBeGreaterThanOrEqual(1);

    db = new Database(dbPath, { readonly: true });
    const linked = (db.prepare(`SELECT target_id FROM edges`).get() as { target_id: number | null })
      .target_id;
    db.close();
    expect(linked).toBe(target.id);

    store.close(repo);
  });
});
