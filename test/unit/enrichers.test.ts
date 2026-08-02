import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CodeSpecialist } from '../../src/specialists/code/code-specialist.js';
import { createAloraEnricher } from '../../src/specialists/code/enrichers/alora/index.js';
import { ALORA_RELATIONS } from '../../src/specialists/code/enrichers/alora/relations.js';
import {
  sqlCandidateConfidence,
  sqlCandidatesWithConfidence,
} from '../../src/specialists/code/enrichers/alora/sql-candidates.js';
import { parseSource } from '../../src/specialists/code/parsers/index.js';
import { tempDir } from '../helpers.js';

describe('Alora passes', () => {
  it('preserves C# MVC, SQL, dependency, and Ninject relations', async () => {
    const content = `
public class OrdersController : Controller
{
    public OrdersController(IOrderService service) {}

    [HttpPost]
    [Route("orders/save")]
    public void Save()
    {
        CommandSolver(connection, "PRC_ORD_Save");
    }
}

public class Bootstrapper
{
    public void Configure()
    {
        kernel.Bind<IOrderService>().To<OrderService>();
    }
}
`;
    const result = await parseSource(content, 'src/Bootstrapper.cs', {
      enrichers: [createAloraEnricher()],
    });
    const aloraRelations = result.edges
      .filter((edge) =>
        (Object.values(ALORA_RELATIONS) as string[]).includes(edge.relation),
      )
      .map((edge) => `${edge.relation}:${edge.sourceName}->${edge.targetName}`)
      .sort();

    expect(aloraRelations).toEqual([
      'calls-sql-strong:Save->PRC_ORD_Save',
      'depends-on:OrdersController->IOrderService',
      'exposes-endpoint:Save->/orders/save',
      'interface-binding:IOrderService->OrderService',
    ]);
    expect(result.symbols.some((symbol) => symbol.name === '/orders/save')).toBe(true);
    expect(result.symbols).toContainEqual(
      expect.objectContaining({
        name: 'IOrderService',
        type: 'binding',
        body: 'IOrderService -> OrderService',
      }),
    );
  });

  it('preserves JavaScript action and weak-reference relations', async () => {
    const content = `
export function loadOrder() {
  const action = $.url("Orders", "Load");
  return "/Orders/Details";
}
`;
    const result = await parseSource(content, 'src/orders.js', {
      enrichers: [createAloraEnricher()],
    });

    expect(
      result.edges.map((edge) => `${edge.relation}:${edge.sourceName}->${edge.targetName}`),
    ).toEqual(
      expect.arrayContaining([
        'calls-action:loadOrder->Orders.Load',
        'references-weak:loadOrder->/Orders/Details',
      ]),
    );
  });
});

describe('ADR-0036 EF entity graph', () => {
  it('emits Table, ForeignKey, convention nav, and DbSet edges', async () => {
    const content = `
using System.ComponentModel.DataAnnotations.Schema;

[Table("AideConnect")]
public class AideConnect : BaseEntityNewSchema
{
    [Key]
    public int AideConnectNum { get; set; }
    public virtual Visit Visit { get; set; }
    public int? VisitNum { get; set; }
    public virtual PatAdm PatAdm { get; set; }
    public int? AdmNum { get; set; }
    public virtual Caregiver Caregiver { get; set; }
    public int? CGNum { get; set; }
    [ForeignKey("HHANoteByVisitNum")]
    public virtual HHANoteByVisit HhaNoteByVisit { get; set; }
    public int? HHANoteByVisitNum { get; set; }
    [NotMapped]
    public virtual Visit SkippedVisit { get; set; }
}

public class AloraModelContext : DbContext
{
    public DbSet<AideConnect> AideConnects { get; set; }
    public DbSet<Visit> Visits { get; set; }
}
`;
    const result = await parseSource(content, 'Domain/Entities/AideConnect.cs', {
      enrichers: [createAloraEnricher()],
    });
    const edges = result.edges
      .filter((edge) =>
        [
          ALORA_RELATIONS.mapsToTable,
          ALORA_RELATIONS.referencesEntity,
          ALORA_RELATIONS.exposedByContext,
        ].includes(edge.relation as (typeof ALORA_RELATIONS)[keyof typeof ALORA_RELATIONS]),
      )
      .map((edge) => `${edge.relation}:${edge.sourceName}->${edge.targetName}`)
      .sort();

    expect(edges).toEqual(
      expect.arrayContaining([
        'maps-to-table:AideConnect->AideConnect',
        'references-entity:AideConnect->Visit',
        'references-entity:AideConnect->PatAdm',
        'references-entity:AideConnect->Caregiver',
        'references-entity:AideConnect->HHANoteByVisit',
        'exposed-by-context:AloraModelContext->AideConnect',
        'exposed-by-context:AloraModelContext->Visit',
      ]),
    );
    expect(edges).not.toContain('references-entity:AideConnect->SkippedVisit');
  });

  it('resolves maps-to-table to companion db table via neighbors', async () => {
    const fs = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const Database = (await import('better-sqlite3')).default;
    const { SqliteArtifactStore } = await import('../../src/infrastructure/sqlite/artifact-store.js');
    const { SqliteRetrievalEngine } = await import(
      '../../src/infrastructure/retrieval/sqlite-retrieval.js'
    );
    const { loadConfig } = await import('../../src/domain/config.js');
    const { indexDbPath } = await import('../../src/domain/config.js');
    const { MockEmbeddingProvider } = await import('../helpers.js');

    const store = new SqliteArtifactStore();
    const codeRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'stargate-ef-code-'));
    const dbRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'stargate-ef-db-'));
    store.open(codeRepo);
    store.open(dbRepo);

    store.writeBatch(codeRepo, {
      artifacts: [
        {
          name: 'AideConnect',
          type: 'class',
          source: 'code',
          path: 'Domain/Entities/AideConnect.cs',
          body: 'class AideConnect',
          contentHash: 'h-ent',
        },
      ],
      edges: [
        {
          sourcePath: 'Domain/Entities/AideConnect.cs',
          sourceName: 'AideConnect',
          targetName: 'AideConnect',
          relation: ALORA_RELATIONS.mapsToTable,
        },
      ],
    });
    store.writeBatch(dbRepo, {
      artifacts: [
        {
          name: 'AideConnect',
          type: 'table',
          source: 'db',
          path: 'dbo/Tables/AideConnect.sql',
          body: 'CREATE TABLE',
          contentHash: 'h-tbl',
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
    const entity = codeDb
      .prepare(`SELECT id FROM artifacts WHERE name = 'AideConnect'`)
      .get() as { id: number };
    codeDb.close();

    const neighbors = await retrieval.neighbors(codeRepo, String(entity.id), {
      companionRepos: [dbRepo],
      relation: ALORA_RELATIONS.mapsToTable,
    });

    store.close(codeRepo);
    store.close(dbRepo);
    fs.rmSync(codeRepo, { recursive: true, force: true });
    fs.rmSync(dbRepo, { recursive: true, force: true });

    expect(neighbors).toHaveLength(1);
    expect(neighbors[0]!.path).toContain('AideConnect.sql');
    expect(neighbors[0]!.targetId).toMatch(/^xref:/);
  });
});

describe('Alora SQL precision helpers', () => {
  it('marks PRC_/FN_/RPT_ strong; API-first and weak-body SP_ policy', () => {
    expect(sqlCandidateConfidence('PRC_ORD_Save')).toEqual({
      confidence: 'strong',
      section: 'ORD',
    });
    expect(sqlCandidateConfidence('FN_PAY_ComputeBalance')).toEqual({
      confidence: 'strong',
      section: null,
    });
    expect(sqlCandidateConfidence('RPT_PRIOR_AUTHORIZATION_UTILIZATION')).toEqual({
      confidence: 'strong',
      section: null,
    });
    expect(sqlCandidateConfidence('SP_Custom_ReportHelper').confidence).toBe('weak');
    expect(sqlCandidateConfidence('FK_Payer_Address').confidence).toBe('weak');
    expect(sqlCandidateConfidence('Payer_Delete').confidence).toBe('weak');

    const names = sqlCandidatesWithConfidence(`
      // comment-only: PRC_LEGACY_DoNotIndex FN_LEGACY_SkipMe
      var ok = "PRC_BILL_GenerateReport";
      var fn = "FN_PAY_ComputeBalance";
      var fk = "FK_Payer_Address";
      var rpt = "RPT_Payer_Summary";
      var sp = "SP_DoNotWeakIndex";
      var id = "IDENTITY_INSERT";
    `).map((c) => c.name);

    expect(names).toEqual(
      expect.arrayContaining([
        'PRC_BILL_GenerateReport',
        'FN_PAY_ComputeBalance',
        'RPT_Payer_Summary',
      ]),
    );
    expect(names).not.toContain('PRC_LEGACY_DoNotIndex');
    expect(names).not.toContain('FN_LEGACY_SkipMe');
    expect(names).not.toContain('FK_Payer_Address');
    expect(names).not.toContain('SP_DoNotWeakIndex');
    expect(names).not.toContain('IDENTITY_INSERT');
  });

  it('extractSqlApiSitesFromText promotes VB SqlCommand literals (ADR-0038)', async () => {
    const { extractSqlApiSitesFromText } = await import(
      '../../src/specialists/code/enrichers/alora/sql-candidates.js'
    );
    const sites = extractSqlApiSitesFromText(`
      ' comment: PRC_LEGACY_DoNotIndex
      Dim Com As New SqlCommand("DBO.PRC_GET_ANSI837", Con)
      Dim Sp As New SqlCommand("DBO.SP_Custom_ReportHelper", Con)
    `);
    expect(sites.map((s) => s.name)).toEqual(
      expect.arrayContaining(['PRC_GET_ANSI837', 'SP_Custom_ReportHelper']),
    );
    expect(sites.every((s) => s.confidence === 'strong')).toBe(true);
    expect(sites.some((s) => s.name === 'PRC_LEGACY_DoNotIndex')).toBe(false);
  });
});

describe('in-repo enricher registry', () => {
  it('attaches the C# attribute example through CodeSpecialist', async () => {
    const repo = tempDir('stargate-csharp-enricher-');
    fs.writeFileSync(
      path.join(repo, 'LegacyService.cs'),
      '[Obsolete("Use CurrentService")]\npublic class LegacyService {}\n',
    );
    const specialist = new CodeSpecialist({
      ignoreDirs: [],
      languages: ['csharp'],
      enrichers: ['csharp-attributes'],
    });

    const result = await specialist.collect(repo);

    expect(result.artifacts.some((artifact) => artifact.name === 'LegacyService')).toBe(true);
    expect(result.edges).toContainEqual({
      sourcePath: 'LegacyService.cs',
      sourceName: 'LegacyService',
      targetName: 'System.ObsoleteAttribute',
      relation: 'annotated-with',
    });
  });
});
