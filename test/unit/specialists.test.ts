import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import { parseSource } from '../../src/specialists/code/parsers/index.js';
import { scoreCodeSpecialist, scoreTextSpecialist } from '../../src/infrastructure/discovery/repo-discovery.js';
import { fuseRankings } from '../../src/infrastructure/retrieval/fusion.js';
import type { SearchHit } from '../../src/domain/types.js';

const fixtureDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/parser');

function readFixture(name: string): string {
  return fs.readFileSync(path.join(fixtureDir, name), 'utf8');
}

describe('tree-sitter code parser', () => {
  it('extracts JS defs and innermost call edges', async () => {
    const filePath = path.join(fixtureDir, 'sample.js');
    const { symbols, edges } = await parseSource(readFixture('sample.js'), filePath);

    const byName = Object.fromEntries(symbols.map((s) => [s.name, s]));
    expect(byName.greet?.type).toBe('function');
    expect(byName.shout?.type).toBe('function');
    expect(byName.Greeter?.type).toBe('class');
    expect(byName.say?.type).toBe('method');
    expect(symbols.every((s) => s.type !== 'file')).toBe(true);

    expect(edges.some((e) => e.sourceName === 'greet' && e.targetName === 'shout' && e.relation === 'calls')).toBe(
      true,
    );
    expect(edges.some((e) => e.sourceName === 'say' && e.targetName === 'greet' && e.relation === 'calls')).toBe(
      true,
    );
  });

  it('extracts TS defs (function/class/interface) and call edges', async () => {
    const filePath = path.join(fixtureDir, 'sample.ts');
    const { symbols, edges } = await parseSource(readFixture('sample.ts'), filePath);

    const names = symbols.map((s) => s.name);
    expect(names).toContain('helloWorld');
    expect(names).toContain('helper');
    expect(names).toContain('Counter');
    expect(names).toContain('bump');
    expect(names).toContain('Named');
    expect(symbols.find((s) => s.name === 'Named')?.type).toBe('interface');

    expect(
      edges.some((e) => e.sourceName === 'helloWorld' && e.targetName === 'helper' && e.relation === 'calls'),
    ).toBe(true);
    expect(
      edges.some((e) => e.sourceName === 'bump' && e.targetName === 'helloWorld' && e.relation === 'calls'),
    ).toBe(true);
  });

  it('falls back to a single file artifact when no named defs', async () => {
    const filePath = path.join(fixtureDir, 'no-defs.js');
    const { symbols, edges } = await parseSource(readFixture('no-defs.js'), filePath);

    expect(symbols).toHaveLength(1);
    expect(symbols[0]!.type).toBe('file');
    expect(symbols[0]!.name).toBe('no-defs.js');
    expect(edges).toHaveLength(0);
  });

  it('extracts C# class/method defs and heritage/call edges', async () => {
    const filePath = path.join(fixtureDir, 'sample.cs');
    const { symbols, edges } = await parseSource(readFixture('sample.cs'), filePath);

    expect(symbols.map((s) => s.name)).toEqual(
      expect.arrayContaining(['FooController', 'Index', 'PatientService', 'Load', 'IPatientService']),
    );
    expect(
      edges.some((e) => e.sourceName === 'FooController' && e.targetName === 'BaseController' && e.relation === 'extends'),
    ).toBe(true);
    expect(
      edges.some((e) => e.sourceName === 'PatientService' && e.targetName === 'IPatientService' && e.relation === 'implements'),
    ).toBe(true);
    expect(edges.some((e) => e.relation === 'calls' && e.targetName === 'Load')).toBe(true);
  });

  it('keeps C# class artifact when a constructor shares the type name (dogfood G2)', async () => {
    const filePath = path.join(fixtureDir, 'ctor-class.cs');
    const { symbols, edges } = await parseSource(readFixture('ctor-class.cs'), filePath);

    const named = symbols.filter((s) => s.name === 'OAExportE');
    expect(named).toHaveLength(1);
    expect(named[0]?.type).toBe('class');
    expect(
      edges.some(
        (e) =>
          e.sourceName === 'OAExportE' &&
          e.targetName === 'IOasisExporter' &&
          e.relation === 'implements',
      ),
    ).toBe(true);
    // Refs inside the ctor body still attach to the class (enclosing def).
    expect(
      edges.some(
        (e) => e.sourceName === 'OAExportE' && e.targetName === 'SetDefaults' && e.relation === 'calls',
      ),
    ).toBe(true);
  });

  it('parses Razor views with render-graph edges', async () => {
    const filePath = path.join(fixtureDir, 'sample.cshtml');
    const { symbols, edges } = await parseSource(readFixture('sample.cshtml'), filePath);
    expect(symbols[0]?.type).toBe('view');
    expect(edges.some((e) => e.relation === 'uses-model')).toBe(true);
    expect(edges.some((e) => e.relation === 'renders-partial' && e.targetName === '_PatientChart')).toBe(true);
    expect(edges.some((e) => e.relation === 'calls-action' && e.targetName === 'OasisE.Edit')).toBe(true);
  });

  it('parses csproj package and project references', async () => {
    const filePath = path.join(fixtureDir, 'sample.csproj');
    const { symbols, edges } = await parseSource(readFixture('sample.csproj'), filePath);
    expect(symbols[0]?.type).toBe('project');
    expect(edges.some((e) => e.relation === 'depends-on-package' && e.targetName === 'Newtonsoft.Json')).toBe(true);
    expect(edges.some((e) => e.relation === 'references-project' && e.targetName === 'AloraWebApp.Domain')).toBe(true);
  });
});

describe('code profiles', () => {
  it('resolves alora profile to languages + enricher', async () => {
    const { resolveCodeOptions } = await import('../../src/specialists/code/profiles.js');
    const resolved = resolveCodeOptions({ profile: 'alora' });
    expect(resolved.languages).toContain('csharp');
    expect(resolved.languages).toContain('razor');
    expect(resolved.enrichers).toEqual(['alora']);
  });
});

describe('Alora SQL call-site extraction', () => {
  it('normalizes bracketed dbo names and extracts CommandSolver literals', async () => {
    const { normalizeSqlObjectName, extractSqlNamesFromLiteral } = await import(
      '../../src/specialists/code/enrichers/alora/sql-candidates.js'
    );
    expect(normalizeSqlObjectName('[dbo].[Payer_Delete]')).toBe('Payer_Delete');
    expect(extractSqlNamesFromLiteral('"exec [dbo].[PRC_PAY_SettleBatch]"')).toContain(
      'PRC_PAY_SettleBatch',
    );

    const { createAloraEnricher } = await import('../../src/specialists/code/enrichers/alora/index.js');
    const filePath = path.join(fixtureDir, 'alora-sql.cs');
    const { symbols, edges } = await parseSource(readFixture('alora-sql.cs'), filePath, {
      enrichers: [createAloraEnricher()],
    });

    expect(symbols.some((s) => s.name === 'Delete')).toBe(true);
    expect(
      edges.some(
        (e) =>
          e.sourceName === 'Delete' &&
          e.targetName === 'Payer_Delete' &&
          e.relation === 'calls-sql-strong',
      ),
    ).toBe(true);
    expect(
      edges.some(
        (e) =>
          e.sourceName === 'RunReport' &&
          e.targetName === 'PRC_BILL_GenerateReport' &&
          e.relation === 'calls-sql-strong',
      ),
    ).toBe(true);
    expect(
      edges.some(
        (e) =>
          e.sourceName === 'ExecLiteral' &&
          e.targetName === 'PRC_PAY_SettleBatch' &&
          e.relation === 'calls-sql-strong',
      ),
    ).toBe(true);
    expect(
      edges.some(
        (e) =>
          e.sourceName === 'UseFunction' &&
          e.targetName === 'FN_PAY_ComputeBalance' &&
          e.relation === 'calls-sql-strong',
      ),
    ).toBe(true);
    expect(
      edges.some(
        (e) =>
          e.sourceName === 'RptUtilization' &&
          e.targetName === 'RPT_PRIOR_AUTHORIZATION_UTILIZATION' &&
          e.relation === 'calls-sql-strong',
      ),
    ).toBe(true);
    expect(
      edges.some(
        (e) =>
          e.sourceName === 'SpAtApi' &&
          e.targetName === 'SP_Custom_ReportHelper' &&
          e.relation === 'calls-sql-strong',
      ),
    ).toBe(true);
    expect(
      edges.some(
        (e) =>
          e.sourceName === 'BodyOnlyStrong' &&
          e.targetName === 'PRC_ORD_CleanupDraft' &&
          e.relation === 'calls-sql-strong',
      ),
    ).toBe(true);
    expect(
      edges.some(
        (e) =>
          e.sourceName === 'BodyOnlyRpt' &&
          e.targetName === 'RPT_Payer_Summary' &&
          e.relation === 'calls-sql-strong',
      ),
    ).toBe(true);
    expect(edges.some((e) => e.targetName === 'FK_Payer_Address')).toBe(false);
    expect(edges.some((e) => e.targetName === 'PK_Payer')).toBe(false);
    expect(edges.some((e) => e.targetName === 'SP_DoNotWeakIndex')).toBe(false);
    expect(edges.some((e) => e.targetName === 'IDENTITY_INSERT')).toBe(false);
    expect(edges.some((e) => e.targetName === 'PRC_LEGACY_DoNotIndex')).toBe(false);
    expect(edges.some((e) => e.targetName === 'FN_LEGACY_SkipMe')).toBe(false);
  });

  it('emits VB SqlCommand API-first and weak-body PRC_/RPT_ edges (ADR-0038)', async () => {
    const { createAloraEnricher } = await import('../../src/specialists/code/enrichers/alora/index.js');
    const filePath = path.join(fixtureDir, 'alora-sql.vb');
    const { symbols, edges } = await parseSource(readFixture('alora-sql.vb'), filePath, {
      enrichers: [createAloraEnricher()],
    });

    expect(symbols.some((s) => s.name === 'GenEcfBatch')).toBe(true);
    expect(
      edges.some(
        (e) =>
          e.sourceName === 'GenEcfBatch' &&
          e.targetName === 'PRC_GET_ANSI837' &&
          e.relation === 'calls-sql-strong',
      ),
    ).toBe(true);
    expect(
      edges.some(
        (e) =>
          e.sourceName === 'RunReport' &&
          e.targetName === 'RPT_Payer_Summary' &&
          e.relation === 'calls-sql-strong',
      ),
    ).toBe(true);
    expect(
      edges.some(
        (e) =>
          e.sourceName === 'SpAtApi' &&
          e.targetName === 'SP_Custom_ReportHelper' &&
          e.relation === 'calls-sql-strong',
      ),
    ).toBe(true);
    expect(
      edges.some(
        (e) =>
          e.sourceName === 'BodyOnlyStrong' &&
          e.targetName === 'PRC_ORD_CleanupDraft' &&
          e.relation === 'calls-sql-strong',
      ),
    ).toBe(true);
    expect(edges.some((e) => e.targetName === 'FK_Payer_Address')).toBe(false);
    expect(edges.some((e) => e.targetName === 'SP_DoNotWeakIndex')).toBe(false);
    expect(edges.some((e) => e.targetName === 'PRC_LEGACY_DoNotIndex')).toBe(false);
    expect(edges.some((e) => e.targetName === 'FN_LEGACY_SkipMe')).toBe(false);
  });
});

describe('Specialist detection', () => {
  it('scores code specialist for ts files', () => {
    const score = scoreCodeSpecialist({
      repoPath: '/x',
      files: [],
      extensions: new Map([['.ts', 5]]),
      markers: ['package.json'],
    });
    expect(score.score).toBeGreaterThan(0);
    expect(score.reasons.length).toBeGreaterThan(0);
  });

  it('scores text specialist for markdown', () => {
    const score = scoreTextSpecialist({
      repoPath: '/x',
      files: ['a.md'],
      extensions: new Map([['.md', 2]]),
      markers: [],
    });
    expect(score.score).toBeGreaterThan(0);
  });
});

describe('RRF fusion', () => {
  it('merges lexical and semantic rankings', () => {
    const hit = (id: string, score: number): SearchHit => ({
      id,
      repoPath: '/r',
      specialist: 'code',
      name: id,
      type: 'function',
      path: 'a.ts',
      score,
    });
    const fused = fuseRankings([
      { name: 'lexical', results: [hit('1', 1), hit('2', 0.5)] },
      { name: 'semantic', results: [hit('2', 0.9), hit('3', 0.8)] },
    ]);
    expect(fused.length).toBe(3);
    expect(fused[0]!.id).toBeDefined();
  });
});
