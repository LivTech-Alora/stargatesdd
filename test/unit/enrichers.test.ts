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

describe('Alora SQL precision helpers', () => {
  it('marks PRC_/FN_ strong and rejects FK_/noise on the weak body path', () => {
    expect(sqlCandidateConfidence('PRC_ORD_Save')).toEqual({
      confidence: 'strong',
      section: 'ORD',
    });
    expect(sqlCandidateConfidence('FN_PAY_ComputeBalance')).toEqual({
      confidence: 'strong',
      section: null,
    });
    expect(sqlCandidateConfidence('FK_Payer_Address').confidence).toBe('weak');
    expect(sqlCandidateConfidence('Payer_Delete').confidence).toBe('weak');

    const names = sqlCandidatesWithConfidence(`
      // comment-only: PRC_LEGACY_DoNotIndex FN_LEGACY_SkipMe
      var ok = "PRC_BILL_GenerateReport";
      var fn = "FN_PAY_ComputeBalance";
      var fk = "FK_Payer_Address";
      var rpt = "RPT_Payer_Summary";
      var id = "IDENTITY_INSERT";
    `).map((c) => c.name);

    expect(names).toEqual(
      expect.arrayContaining(['PRC_BILL_GenerateReport', 'FN_PAY_ComputeBalance']),
    );
    expect(names).not.toContain('PRC_LEGACY_DoNotIndex');
    expect(names).not.toContain('FN_LEGACY_SkipMe');
    expect(names).not.toContain('FK_Payer_Address');
    expect(names).not.toContain('RPT_Payer_Summary');
    expect(names).not.toContain('IDENTITY_INSERT');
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
