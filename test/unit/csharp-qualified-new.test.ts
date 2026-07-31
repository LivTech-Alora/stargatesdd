import { describe, expect, it } from 'vitest';
import { parseSource } from '../../src/specialists/code/parsers/index.js';
import { buildExtMap } from '../../src/specialists/code/parsers/languages.js';

describe('C# qualified object creation (ADR-0033)', () => {
  it('emits calls edge for new Namespace.Type(...)', async () => {
    const content = `
namespace AloraWebApp.Services.DataServices
{
  public class AloraClassicService
  {
    public GenerateClaimResult GenerateClaimForDS()
    {
      var generateClaim = new AloraBP.GenerateClaim_AloraPlus("a", "b");
      return generateClaim.GenerateClaimForDS();
    }
  }
}
`;
    const result = await parseSource(content, 'AloraClassicService.cs', {
      extMap: buildExtMap(['csharp']),
    });
    const edges = result.edges.map(
      (e) => `${e.relation}:${e.sourceName}->${e.targetName}`,
    );
    expect(edges).toEqual(
      expect.arrayContaining([
        'calls:GenerateClaimForDS->GenerateClaim_AloraPlus',
        'calls:GenerateClaimForDS->GenerateClaimForDS',
      ]),
    );
  });
});
