import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { DbSpecialist } from '../../src/specialists/db/db-specialist.js';
import {
  parseForeignKeys,
  parseSqlScript,
  resolveSqlObjectType,
  shouldIndexSqlArtifact,
  stripSqlBrackets,
  typeHintFromPath,
} from '../../src/specialists/db/sql-object-parse.js';
import { DB_RELATIONS } from '../../src/specialists/db/relations.js';
import { scoreDbSpecialist } from '../../src/infrastructure/discovery/repo-discovery.js';
import { defaultIndexSpecialistIds } from '../../src/infrastructure/discovery/repo-discovery.js';
import type { RepoDescriptor } from '../../src/domain/types.js';
import { SqliteArtifactStore } from '../../src/infrastructure/sqlite/artifact-store.js';
import { indexDbPath } from '../../src/domain/config.js';
import {
  applyDbLexicalRanking,
  DB_LEXICAL_RANKING,
} from '../../src/domain/db-lexical-ranking.js';

describe('sql-object-parse (ADR-0035 Phase 1)', () => {
  it('strips dbo brackets', () => {
    expect(stripSqlBrackets('[dbo].[AbilityTransmissions]')).toBe('AbilityTransmissions');
    expect(stripSqlBrackets('dbo.ClaimFile')).toBe('ClaimFile');
    expect(stripSqlBrackets('[AdjReason]')).toBe('AdjReason');
  });

  it('parses CREATE TABLE', () => {
    const sql = `CREATE TABLE [dbo].[AbilityTransmissions]
(
	[Id] INT NOT NULL,
	CONSTRAINT [PK] PRIMARY KEY ([Id])
)`;
    const parsed = parseSqlScript(sql, 'AbilityTransmissions.sql');
    expect(parsed.type).toBe('table');
    expect(parsed.name).toBe('AbilityTransmissions');
  });

  it('parses CREATE PROCEDURE', () => {
    const sql = 'CREATE PROCEDURE [dbo].[PRC_GET_OASIS]\nAS\nBEGIN\n  SELECT 1;\nEND';
    const parsed = parseSqlScript(sql, 'PRC_GET_OASIS.sql');
    expect(parsed.type).toBe('procedure');
    expect(parsed.name).toBe('PRC_GET_OASIS');
  });

  it('falls back to sql-script then folder hint', () => {
    const parsed = parseSqlScript('-- comment only', 'Foo.sql');
    expect(parsed.type).toBe('sql-script');
    expect(resolveSqlObjectType(parsed, 'mount/SatelliteSql/Tables/Foo.sql')).toBe('table');
    expect(typeHintFromPath('dbo/Stored Procedures/Bar.sql')).toBe('procedure');
  });

  it('parses inline FOREIGN KEY REFERENCES', () => {
    const sql = `CREATE TABLE [dbo].[AbilityTransmissions]
(
	[Id] INT NOT NULL,
	[ECFNum] INT NOT NULL,
	CONSTRAINT [FK_AbilityTransmissions_ClaimFile] FOREIGN KEY ([ECFNum]) REFERENCES [dbo].[ClaimFile] ([ECFNum]),
)`;
    const fks = parseForeignKeys(sql, 'AbilityTransmissions');
    expect(fks).toEqual([
      {
        fromTable: 'AbilityTransmissions',
        fromColumn: 'ECFNum',
        toTable: 'ClaimFile',
        toColumn: 'ECFNum',
      },
    ]);
  });

  it('parses ALTER TABLE FOREIGN KEY', () => {
    const sql = `
ALTER TABLE [dbo].[PhysicalTherapyNote] ADD CONSTRAINT [FK_x] FOREIGN KEY([CGNum])
REFERENCES [dbo].[Caregiver] ([CGNum])
ALTER TABLE [dbo].[PhysicalTherapyNote] ADD CONSTRAINT [FK_y] FOREIGN KEY([AdmNum])
REFERENCES [dbo].[PatAdm] ([AdmNum])
`;
    const fks = parseForeignKeys(sql, 'PhysicalTherapyNote');
    expect(fks).toHaveLength(2);
    expect(fks.map((f) => f.toTable).sort()).toEqual(['Caregiver', 'PatAdm']);
  });
});

describe('scoreDbSpecialist', () => {
  it('scores sql extensions and sqlproj', () => {
    const { score, reasons } = scoreDbSpecialist({
      repoPath: '/tmp',
      files: ['/tmp/dbo/Tables/A.sql'],
      extensions: new Map([['.sql', 12]]),
      markers: ['Alora.sqlproj'],
    });
    expect(score).toBeGreaterThanOrEqual(10);
    expect(reasons.some((r) => r.includes('sql'))).toBe(true);
  });
});

describe('defaultIndexSpecialistIds opt-in db', () => {
  it('never includes db in defaults even when detect score is high', () => {
    const repo: RepoDescriptor = {
      path: '/r',
      name: 'r',
      hasIndex: false,
      specialists: [
        { id: 'code', score: 50, reasons: [] },
        { id: 'text', score: 20, reasons: [] },
        { id: 'db', score: 99, reasons: ['sql'] },
      ],
    };
    expect(defaultIndexSpecialistIds(repo)).toEqual(['text', 'code']);
  });
});

describe('DbSpecialist.collect', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stargate-db-'));
    const tables = path.join(tmp, 'dbo', 'Tables');
    fs.mkdirSync(tables, { recursive: true });
    fs.writeFileSync(
      path.join(tables, 'AbilityTransmissions.sql'),
      `CREATE TABLE [dbo].[AbilityTransmissions] (
  [Id] INT NOT NULL,
  [ECFNum] INT NOT NULL,
  CONSTRAINT [FK_AbilityTransmissions_ClaimFile] FOREIGN KEY ([ECFNum]) REFERENCES [dbo].[ClaimFile] ([ECFNum])
);`,
      'utf8',
    );
  });

  afterEach(() => {
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it('collects table artifacts with source db', async () => {
    const specialist = new DbSpecialist(['node_modules', '.git']);
    const { artifacts, edges } = await specialist.collect(tmp, { full: true });
    expect(artifacts).toHaveLength(1);
    expect(artifacts[0]!.source).toBe('db');
    expect(artifacts[0]!.type).toBe('table');
    expect(artifacts[0]!.name).toBe('AbilityTransmissions');
    expect(artifacts[0]!.path.replace(/\\/g, '/')).toContain('dbo/Tables/AbilityTransmissions.sql');
    expect(edges).toEqual([
      {
        sourcePath: expect.stringContaining('AbilityTransmissions.sql'),
        sourceName: 'AbilityTransmissions',
        targetName: 'ClaimFile',
        relation: DB_RELATIONS.referencesTable,
      },
    ]);
  });
});

describe('ADR-0035 Phase 3 name-join (calls-sql → db)', () => {
  it('writeBatch backfills calls-sql-strong to db procedure (NOCASE)', () => {
    const store = new SqliteArtifactStore();
    const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'stargate-db-join-'));
    store.open(repo);

    store.writeBatch(repo, {
      artifacts: [
        {
          name: 'OasisRepository',
          type: 'class',
          source: 'code',
          path: 'OasisRepository.cs',
          body: 'class OasisRepository',
          contentHash: 'h-code',
        },
      ],
      edges: [
        {
          sourcePath: 'OasisRepository.cs',
          sourceName: 'OasisRepository',
          targetName: 'PRC_GET_OASIS',
          relation: 'calls-sql-strong',
        },
      ],
    });

    // Dangling until db artifact lands; writeBatch name-backfill uses COLLATE NOCASE.
    store.writeBatch(repo, {
      artifacts: [
        {
          name: 'prc_get_oasis',
          type: 'procedure',
          source: 'db',
          path: 'dbo/Stored Procedures/PRC_GET_OASIS.sql',
          body: 'CREATE PROCEDURE [dbo].[prc_get_oasis]',
          contentHash: 'h-db',
        },
      ],
      edges: [],
    });

    const dbPath = indexDbPath(repo);
    const db = new Database(dbPath, { readonly: true });
    const edge = db
      .prepare(
        `SELECT target_id, target_name FROM edges WHERE relation = 'calls-sql-strong'`,
      )
      .get() as { target_id: number | null; target_name: string };
    const proc = db
      .prepare(`SELECT id FROM artifacts WHERE source = 'db' AND type = 'procedure'`)
      .get() as { id: number };
    db.close();
    store.close(repo);
    fs.rmSync(repo, { recursive: true, force: true });

    expect(edge.target_name).toBe('PRC_GET_OASIS');
    expect(edge.target_id).toBe(proc.id);
  });

  it('backfillUnambiguousTargets repairs stale calls-sql to db artifact', () => {
    const store = new SqliteArtifactStore();
    const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'stargate-db-backfill-'));
    store.open(repo);

    store.writeBatch(repo, {
      artifacts: [
        {
          name: 'Caller',
          type: 'class',
          source: 'code',
          path: 'Caller.cs',
          body: 'class Caller',
          contentHash: 'h-c',
        },
        {
          name: 'PRC_ORD_Save',
          type: 'procedure',
          source: 'db',
          path: 'dbo/Stored Procedures/PRC_ORD_Save.sql',
          body: 'CREATE PROCEDURE',
          contentHash: 'h-p',
        },
      ],
      edges: [],
    });

    const dbPath = indexDbPath(repo);
    let db = new Database(dbPath);
    const caller = db.prepare(`SELECT id FROM artifacts WHERE name = 'Caller'`).get() as {
      id: number;
    };
    const proc = db.prepare(`SELECT id FROM artifacts WHERE name = 'PRC_ORD_Save'`).get() as {
      id: number;
    };
    db.prepare(
      `INSERT INTO edges(source_id, target_id, target_name, relation, source) VALUES (?, NULL, ?, ?, 'explicit')`,
    ).run(caller.id, 'prc_ord_save', 'calls-sql-strong');
    db.close();

    const { resolved } = store.backfillUnambiguousTargets(repo);
    expect(resolved).toBeGreaterThanOrEqual(1);

    db = new Database(dbPath, { readonly: true });
    const linked = (
      db.prepare(`SELECT target_id FROM edges WHERE relation = 'calls-sql-strong'`).get() as {
        target_id: number | null;
      }
    ).target_id;
    db.close();
    store.close(repo);
    fs.rmSync(repo, { recursive: true, force: true });

    expect(linked).toBe(proc.id);
  });

  it('writeBatch resolves references-table to db table in same batch', () => {
    const store = new SqliteArtifactStore();
    const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'stargate-db-fk-'));
    store.open(repo);

    store.writeBatch(repo, {
      artifacts: [
        {
          name: 'AbilityTransmissions',
          type: 'table',
          source: 'db',
          path: 'dbo/Tables/AbilityTransmissions.sql',
          body: 'CREATE TABLE',
          contentHash: 'h-a',
        },
        {
          name: 'ClaimFile',
          type: 'table',
          source: 'db',
          path: 'dbo/Tables/ClaimFile.sql',
          body: 'CREATE TABLE',
          contentHash: 'h-c',
        },
      ],
      edges: [
        {
          sourcePath: 'dbo/Tables/AbilityTransmissions.sql',
          sourceName: 'AbilityTransmissions',
          targetName: 'ClaimFile',
          relation: DB_RELATIONS.referencesTable,
        },
      ],
    });

    const dbPath = indexDbPath(repo);
    const db = new Database(dbPath, { readonly: true });
    const edge = db
      .prepare(`SELECT target_id FROM edges WHERE relation = ?`)
      .get(DB_RELATIONS.referencesTable) as { target_id: number | null };
    const claim = db
      .prepare(`SELECT id FROM artifacts WHERE name = 'ClaimFile'`)
      .get() as { id: number };
    db.close();
    store.close(repo);
    fs.rmSync(repo, { recursive: true, force: true });

    expect(edge.target_id).toBe(claim.id);
  });
});

describe('ADR-0035 Phase 4 db lexical ranking', () => {
  it('exact object-name boost beats low BM25', () => {
    const boosted = applyDbLexicalRanking('ClaimFile', 2, {
      name: 'ClaimFile',
      type: 'table',
    });
    expect(boosted).toBeGreaterThan(2);
    expect(boosted).toBe(2 * DB_LEXICAL_RANKING.exactObjectTypeBoostMultiplier);
    expect(DB_LEXICAL_RANKING.exactNameBaseScore).toBeGreaterThanOrEqual(20);
  });
});

describe('ADR-0035 Phase 3 cross-repo neighbors (no dbo mount)', () => {
  it('fills dangling calls-sql-strong from companion db index', async () => {
    const { SqliteRetrievalEngine } = await import(
      '../../src/infrastructure/retrieval/sqlite-retrieval.js'
    );
    const { loadConfig } = await import('../../src/domain/config.js');
    const { MockEmbeddingProvider } = await import('../helpers.js');

    const store = new SqliteArtifactStore();
    const codeRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'stargate-plus-'));
    const dbRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'stargate-dbo-'));
    store.open(codeRepo);
    store.open(dbRepo);

    store.writeBatch(codeRepo, {
      artifacts: [
        {
          name: 'OasisRepository',
          type: 'class',
          source: 'code',
          path: 'OasisRepository.cs',
          body: 'class OasisRepository',
          contentHash: 'h-code',
        },
      ],
      edges: [
        {
          sourcePath: 'OasisRepository.cs',
          sourceName: 'OasisRepository',
          targetName: 'PRC_GET_OASIS',
          relation: 'calls-sql-strong',
        },
      ],
    });
    store.writeBatch(dbRepo, {
      artifacts: [
        {
          name: 'PRC_GET_OASIS',
          type: 'procedure',
          source: 'db',
          path: 'Alora Databases/dbo/Stored Procedures/PRC_GET_OASIS.sql',
          body: 'CREATE PROCEDURE',
          contentHash: 'h-db',
        },
      ],
      edges: [],
    });

    const retrieval = new SqliteRetrievalEngine(
      store,
      new MockEmbeddingProvider(),
      loadConfig().retrieval,
    );
    const codeDb = new Database(indexDbPath(codeRepo), { readonly: true });
    const caller = codeDb
      .prepare(`SELECT id FROM artifacts WHERE name = 'OasisRepository'`)
      .get() as { id: number };
    const edge = codeDb
      .prepare(`SELECT target_id FROM edges WHERE relation = 'calls-sql-strong'`)
      .get() as { target_id: number | null };
    codeDb.close();

    const neighbors = await retrieval.neighbors(codeRepo, String(caller.id), {
      companionRepos: [dbRepo],
      relation: 'calls-sql-strong',
    });

    store.close(codeRepo);
    store.close(dbRepo);
    fs.rmSync(codeRepo, { recursive: true, force: true });
    fs.rmSync(dbRepo, { recursive: true, force: true });

    // Same-repo edge target_id stays null (one DB per repo — ADR-0001).
    expect(edge.target_id).toBeNull();
    expect(neighbors).toHaveLength(1);
    expect(neighbors[0]!.targetName).toBe('PRC_GET_OASIS');
    expect(neighbors[0]!.path).toContain('PRC_GET_OASIS.sql');
    expect(neighbors[0]!.repoPath?.replace(/\\/g, '/')).toContain('stargate-dbo-');
    expect(neighbors[0]!.targetId).toMatch(/^xref:/);
  });
});

describe('ADR-0035 Types policy', () => {
  it('parses CREATE TYPE and skips script-only Types folder files', () => {
    const typed = parseSqlScript(
      'CREATE TYPE [dbo].[TempPatient] AS TABLE ([Id] INT NULL)',
      'TempPatient.sql',
    );
    expect(typed.type).toBe('type');
    expect(typed.name).toBe('TempPatient');
    expect(shouldIndexSqlArtifact('type', 'Alora Databases/dbo/Types/TempPatient.sql')).toBe(true);
    expect(shouldIndexSqlArtifact('sql-script', 'Alora Databases/dbo/Types/noise.sql')).toBe(false);
    expect(typeHintFromPath('dbo/Types/TempPatient.sql')).toBe('type');
  });
});
describe('ADR-0035 Phase 6 catalog ingest', () => {
  it('loads db-catalog.json into references-table edges', async () => {
    const { catalogToCollectResult, loadDbCatalog, dbCatalogPath } = await import(
      '../../src/specialists/db/db-catalog-ingest.js'
    );
    const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'stargate-catalog-'));
    const dir = path.join(repo, '.StarGate-SDD');
    fs.mkdirSync(dir, { recursive: true });
    const fixture = fs.readFileSync(
      path.join(process.cwd(), 'tools/db-catalog/fixtures/ability-claim-fk.json'),
      'utf8',
    );
    fs.writeFileSync(dbCatalogPath(repo), fixture);

    const catalog = loadDbCatalog(repo);
    expect(catalog).not.toBeNull();
    const { artifacts, edges } = catalogToCollectResult(catalog!);
    expect(artifacts.map((a) => a.name).sort()).toEqual(['AbilityTransmissions', 'ClaimFile']);
    expect(edges).toEqual([
      expect.objectContaining({
        sourceName: 'AbilityTransmissions',
        targetName: 'ClaimFile',
        relation: DB_RELATIONS.referencesTable,
      }),
    ]);

    const specialist = new DbSpecialist(['node_modules', '.git']);
    const collected = await specialist.collect(repo);
    expect(
      collected.edges.some(
        (e) =>
          e.relation === DB_RELATIONS.referencesTable &&
          e.sourceName === 'AbilityTransmissions' &&
          e.targetName === 'ClaimFile',
      ),
    ).toBe(true);

    fs.rmSync(repo, { recursive: true, force: true });
  });
});
