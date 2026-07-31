import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { DbSpecialist } from '../../src/specialists/db/db-specialist.js';
import {
  parseForeignKeys,
  parseSqlScript,
  resolveSqlObjectType,
  stripSqlBrackets,
  typeHintFromPath,
} from '../../src/specialists/db/sql-object-parse.js';
import { DB_RELATIONS } from '../../src/specialists/db/relations.js';
import { scoreDbSpecialist } from '../../src/infrastructure/discovery/repo-discovery.js';
import { defaultIndexSpecialistIds } from '../../src/infrastructure/discovery/repo-discovery.js';
import type { RepoDescriptor } from '../../src/domain/types.js';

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
    expect(resolveSqlObjectType(parsed, 'mount/AloraDatabases/Tables/Foo.sql')).toBe('table');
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
    expect(defaultIndexSpecialistIds(repo)).toEqual(['code', 'text']);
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
